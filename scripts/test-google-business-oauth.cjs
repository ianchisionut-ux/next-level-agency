const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const crypto = require("node:crypto");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
  const exports = {};
  new Function("exports", "require", outputText)(exports, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return exports;
}
const environment = Object.fromEntries(["TZ", "ENCRYPTION_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"].map(key => [key, process.env[key]]));
// Match Prisma's UTC DateTime transport; PGlite otherwise parses naive TIMESTAMP in the host's local zone.
process.env.TZ = "UTC";
process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.GOOGLE_REDIRECT_URI = "https://example.test/api/accounts/connect/google/callback";
const encryption = load("lib/crypto.ts", { crypto });
const oauth = load("lib/oauth/google.ts", { "node:crypto": crypto, "@/lib/crypto": encryption });
const db = new PGlite();
const originalFetch = global.fetch;
let activeWorkspace = "daily", userId = "operator", role = "OWNER", exchanges = 0, refreshGate = null;
const calls = [];

const sql = (parts, values) => parts.reduce((query, part, index) => query + part + (index < values.length ? `$${index + 1}` : ""), "");
function database(client) {
  const raw = async (parts, ...values) => client.query(sql(parts, values), values);
  return {
    $executeRaw: async (parts, ...values) => (await raw(parts, ...values)).affectedRows ?? 0,
    $queryRaw: async (parts, ...values) => (await raw(parts, ...values)).rows,
    $transaction: operation => db.transaction(transaction => operation(database(transaction))),
    workspaceMember: { findUnique: async () => ({ role }) },
    connectedAccount: {
      findFirst: async ({ where }) => (await client.query('SELECT "id", "externalId" FROM "ConnectedAccount" WHERE "workspaceId"=$1 AND "platform"=$2 AND "externalId"=$3 LIMIT 1', [where.workspaceId, where.platform, where.externalId])).rows[0] ?? null,
      create: async ({ data }) => client.query('INSERT INTO "ConnectedAccount" ("id","workspaceId","platform","externalId","accountName","accessToken","refreshToken","tokenExpiresAt","isActive") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [crypto.randomUUID(), data.workspaceId, data.platform, data.externalId, data.accountName, data.accessToken, data.refreshToken, data.tokenExpiresAt, data.isActive]),
      update: async ({ where, data }) => client.query('UPDATE "ConnectedAccount" SET "accountName"=$2,"accessToken"=$3,"refreshToken"=$4,"tokenExpiresAt"=$5,"isActive"=$6,"externalId"=$7 WHERE "id"=$1', [where.id, data.accountName, data.accessToken, data.refreshToken, data.tokenExpiresAt, data.isActive, data.externalId]),
      updateMany: async ({ where, data }) => {
        const result = await client.query('UPDATE "ConnectedAccount" SET "accessToken"=$5,"tokenExpiresAt"=$6 WHERE "id"=$1 AND "isActive"=$2 AND "accessToken"=$3 AND "refreshToken"=$4', [where.id, where.isActive, where.accessToken, where.refreshToken, data.accessToken, data.tokenExpiresAt]);
        return { count: result.affectedRows };
      },
    },
  };
}
const prisma = database(db);
const session = { getCurrentUser: async () => userId ? { userId } : null, getActiveWorkspaceMember: async (_user, expected) => expected === undefined || expected === activeWorkspace ? { workspaceId: activeWorkspace, role, workspace: { name: activeWorkspace } } : null };
const context = load("lib/google-business-oauth-state.ts", { "@/lib/prisma": { prisma }, "@/lib/session": session, "@/lib/crypto": encryption, "@/lib/oauth/google": oauth });
const cookiesForResponse = new WeakMap();
const NextResponse = { json: (body, options) => Response.json(body, options), redirect: (target, options) => {
  const response = new Response(null, { status: options?.status ?? 307, headers: { location: String(target) } });
  const cookies = new Map(); cookiesForResponse.set(response, cookies);
  response.cookies = { set: (name, value) => cookies.set(name, value), delete: name => cookies.set(name, null) };
  return response;
} };
const callback = load("app/api/accounts/connect/google/callback/route.ts", { "next/server": { NextResponse }, "@/lib/oauth/google": oauth, "@/lib/google-business-oauth-state": context });
const selection = load("app/api/accounts/connect/google/selection/route.ts", { "next/server": { NextResponse }, "@/lib/oauth/google": oauth, "@/lib/google-business-oauth-state": context });

global.fetch = async (target, options) => {
  const url = new URL(target); calls.push({ url: String(url), body: options?.body ? String(options.body) : "" });
  if (url.hostname === "oauth2.googleapis.com") {
    if (new URLSearchParams(options.body).get("grant_type") === "refresh_token") {
      if (refreshGate) { refreshGate.entered(); await refreshGate.promise; }
      return Response.json({ access_token: "refreshed", expires_in: 3600 });
    }
    exchanges++;
    return Response.json({ access_token: "google-access", refresh_token: "google-refresh", expires_in: 3600, scope: oauth.GOOGLE_BUSINESS_SCOPES.join(" ") });
  }
  if (url.hostname === "mybusinessaccountmanagement.googleapis.com") {
    return Response.json(url.searchParams.get("pageToken") ? { accounts: [{ name: "accounts/b" }] } : { accounts: [{ name: "accounts/a" }], nextPageToken: "second" });
  }
  if (url.pathname.includes("accounts/a/locations")) return Response.json({ locations: [{ name: "locations/1", title: "Daily Menu" }, { name: "locations/2", title: "Next Level" }] });
  if (url.pathname.includes("accounts/b/locations")) return Response.json({ locations: [{ name: "locations/3", title: "Third client" }] });
  throw new Error("Unexpected request " + target);
};
function request(state, value = oauth.encodeGoogleBusinessState(state)) {
  const url = new URL(`https://example.test/api/accounts/connect/google/callback?state=${state.nonce}&code=once`);
  return { nextUrl: url, url: String(url), cookies: { get: () => value === undefined ? undefined : ({ value }) } };
}
function formRequest(state, selected, nonce = state.nonce) {
  const form = new FormData(); form.set("state", nonce); for (const location of selected) form.append("locations", location);
  return { url: "https://example.test/api/accounts/connect/google/selection", cookies: { get: () => ({ value: oauth.encodeGoogleBusinessState(state) }) }, formData: async () => form };
}

(async () => {
  await db.exec('CREATE TABLE "User" ("id" TEXT PRIMARY KEY); CREATE TABLE "Workspace" ("id" TEXT PRIMARY KEY); INSERT INTO "User" VALUES (\'operator\'); INSERT INTO "Workspace" VALUES (\'daily\'),(\'agency\');');
  await db.exec('CREATE TABLE "ConnectedAccount" ("id" TEXT PRIMARY KEY,"workspaceId" TEXT,"platform" TEXT,"externalId" TEXT,"accountName" TEXT,"accessToken" TEXT,"refreshToken" TEXT,"tokenExpiresAt" TIMESTAMP,"isActive" BOOLEAN,"connectedAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP);');
  const migration = readFileSync("prisma/google-business-oauth.sql", "utf8"); await db.exec(migration); await db.exec(migration);
  const state = oauth.createGoogleBusinessState("operator", "daily");
  const encoded = oauth.encodeGoogleBusinessState(state);
  assert.ok(!encoded.includes("daily"));
  assert.equal(oauth.readGoogleBusinessState(encoded, state.nonce).workspaceId, "daily");
  assert.equal(oauth.readGoogleBusinessState(encoded, "wrong"), null);
  assert.equal(oauth.readGoogleBusinessState(encoded.slice(0, -4) + "0000", state.nonce), null);
  assert.equal(oauth.readGoogleBusinessState(oauth.encodeGoogleBusinessState({ ...state, expiresAt: Date.now() - 1 }), state.nonce), null);
  assert.equal(oauth.readGoogleBusinessState(Buffer.from(JSON.stringify({ workspaceId: "agency" })).toString("base64url"), state.nonce), null, "Legacy unsigned state cannot be used");
  const auth = new URL(oauth.getGoogleAuthUrl(state));
  assert.equal(auth.searchParams.get("state"), state.nonce);
  assert.ok(!auth.searchParams.get("state").includes("daily"));
  assert.equal(auth.searchParams.get("code_challenge"), crypto.createHash("sha256").update(state.verifier).digest("base64url"));
  assert.equal(auth.searchParams.get("include_granted_scopes"), "false");
  assert.match(auth.searchParams.get("prompt"), /select_account/);
  const calendar = load("lib/google-calendar.ts", { "@/lib/crypto": encryption, "@/lib/prisma": { prisma }, "@/lib/oauth/google": oauth });
  const calendarUrl = new URL(calendar.getGoogleCalendarAuthUrl("calendar-state"));
  assert.deepEqual(calendarUrl.searchParams.get("scope").split(" "), ["openid", "email", "https://www.googleapis.com/auth/calendar.app.created"], "Calendar only requests its dedicated-calendar permission");
  assert.equal(calendarUrl.searchParams.get("include_granted_scopes"), "false");
  await context.createGoogleBusinessAttempt(state);
  activeWorkspace = "agency";
  await callback.GET(request(state));
  assert.equal(exchanges, 0, "Switched client callback rejected before token exchange");
  activeWorkspace = "daily"; role = "VIEWER";
  await callback.GET(request(state)); assert.equal(exchanges, 0, "Viewer cannot connect accounts");
  role = "OWNER"; userId = "another-user";
  await callback.GET(request(state)); assert.equal(exchanges, 0, "Another signed-in identity cannot consume the state");
  userId = "operator";
  const responses = await Promise.all([callback.GET(request(state)), callback.GET(request(state))]);
  assert.equal(exchanges, 1, "Database nonce permits only one exchange");
  assert.equal(new URLSearchParams(calls.find(call => call.url.includes("oauth2.googleapis.com/token")).body).get("code_verifier"), state.verifier, "Token exchange uses the original PKCE verifier");
  const successful = responses.filter(response => response.headers.get("location").endsWith("/dashboard/accounts/google"));
  assert.equal(successful.length, 1, "Duplicate callbacks cannot delete the successful staged authorization");
  assert.equal((await db.query('SELECT * FROM "ConnectedAccount"')).rows.length, 0, "OAuth callback never imports locations");
  const staged = (await db.query('SELECT * FROM "GoogleBusinessOAuthAttempt"')).rows[0];
  assert.equal(staged.phase, "SELECTING"); assert.ok(!staged.accessToken.includes("google-access"));
  assert.equal(encryption.decrypt(staged.refreshToken), "google-refresh");
  const selectionCookie = cookiesForResponse.get(successful[0]).get(oauth.GOOGLE_BUSINESS_SELECTION_COOKIE);
  assert.ok(!selectionCookie.includes("google-access"));
  const selectedState = oauth.readGoogleBusinessSelectionState(selectionCookie);
  const options = await context.googleBusinessSelectionOptions(selectedState);
  assert.equal(options.locations.length, 3, "Pagination discovers all accessible accounts");
  assert.ok(!JSON.stringify(options).includes("google-access") && !JSON.stringify(options).includes("google-refresh"));
  await assert.rejects(context.connectSelectedGoogleBusinessLocations(selectedState, ["accounts/evil/locations/999"]));
  const rejected = await selection.POST(formRequest(selectedState, ["accounts/a/locations/1"], crypto.randomBytes(32).toString("base64url")));
  assert.ok(rejected.headers.get("location").includes("error="), "Forged selection CSRF nonce rejected");
  await db.query('INSERT INTO "ConnectedAccount" ("id","workspaceId","platform","externalId","accessToken","refreshToken","isActive") VALUES ($1,$2,$3,$4,$5,$6,true)', ["agency-history", "agency", "GOOGLE_BUSINESS", "accounts/a/locations/2", "agency-access", "agency-refresh"]);
  await db.query('INSERT INTO "ConnectedAccount" ("id","workspaceId","platform","externalId","accessToken","refreshToken","isActive") VALUES ($1,$2,$3,$4,$5,$6,false)', ["daily-history", "daily", "GOOGLE_BUSINESS", "locations/1", "old-access", "old-refresh"]);
  const saved = await selection.POST(formRequest(selectedState, ["accounts/a/locations/1"]));
  assert.equal(saved.status, 303); assert.match(saved.headers.get("location"), /connected=1/);
  const accounts = (await db.query('SELECT * FROM "ConnectedAccount" ORDER BY "id"')).rows;
  assert.equal(accounts.length, 2, "Only explicit selection is connected; legacy history row reused");
  assert.equal(accounts.find(row => row.workspaceId === "agency").accessToken, "agency-access", "Other client untouched");
  const daily = accounts.find(row => row.workspaceId === "daily");
  assert.equal(daily.id, "daily-history"); assert.equal(encryption.decrypt(daily.accessToken), "google-access");
  assert.equal(daily.externalId, "accounts/a/locations/1", "Legacy location ID gains its account prefix for publishing");
  await assert.rejects(context.connectSelectedGoogleBusinessLocations(selectedState, ["accounts/a/locations/1"]), /expirat/);
  assert.equal((await db.query('SELECT * FROM "GoogleBusinessOAuthAttempt"')).rows.length, 0, "Selection consumes and deletes staged credentials");
  const tokenRefresh = load("lib/token-refresh.ts", { "@/lib/prisma": { prisma }, "@/lib/crypto": encryption, "@/lib/oauth/google": oauth, "@/lib/oauth/meta": { getLongLivedToken: () => { throw new Error("unused"); } } });
  const disconnectDb = { ...prisma, connectedAccount: {
    findUnique: async ({ where }) => (await db.query('SELECT * FROM "ConnectedAccount" WHERE "id"=$1', [where.id])).rows[0] ?? null,
    update: async ({ where, data }) => db.query('UPDATE "ConnectedAccount" SET "isActive"=$2,"accessToken"=$3,"refreshToken"=$4,"tokenExpiresAt"=$5 WHERE "id"=$1', [where.id, data.isActive, data.accessToken, data.refreshToken, data.tokenExpiresAt]),
  } };
  const disconnect = load("app/api/accounts/[id]/route.ts", { "next/server": { NextResponse }, "@/lib/prisma": { prisma: disconnectDb }, "@/lib/session": { getCurrentUser: session.getCurrentUser, getActiveWorkspace: async () => ({ id: activeWorkspace }) } });
  const disconnectRequest = () => disconnect.DELETE({}, { params: Promise.resolve({ id: daily.id }) });
  role = "VIEWER";
  assert.equal((await disconnectRequest()).status, 403, "Viewers cannot disconnect Google accounts");
  role = "OWNER"; activeWorkspace = "agency";
  assert.equal((await disconnectRequest()).status, 403, "Stale client tabs cannot disconnect another client's account");
  activeWorkspace = "daily";
  let releaseRefresh, startRefresh;
  const entered = new Promise(resolve => { startRefresh = resolve; });
  refreshGate = { entered: startRefresh, promise: new Promise(resolve => { releaseRefresh = resolve; }) };
  const refreshing = tokenRefresh.ensureFreshToken({ ...daily, tokenExpiresAt: new Date(0) });
  await entered;
  assert.equal((await disconnectRequest()).status, 200);
  releaseRefresh();
  await assert.rejects(refreshing, /modificat/);
  assert.equal((await db.query('SELECT "accessToken" FROM "ConnectedAccount" WHERE "id"=$1', [daily.id])).rows[0].accessToken, "", "In-flight refresh cannot restore a disconnected credential");
  assert.equal((await db.query('SELECT "refreshToken" FROM "ConnectedAccount" WHERE "id"=$1', [daily.id])).rows[0].refreshToken, null, "Disconnect deletes the refresh credential");
  assert.equal((await db.query('SELECT count(*)::int AS count FROM "ConnectedAccount"')).rows[0].count, 2, "Disconnect retains account/history references");
  assert.equal((await db.query('SELECT "accessToken" FROM "ConnectedAccount" WHERE "id"=\'agency-history\'')).rows[0].accessToken, "agency-access", "Disconnect cannot change another workspace");
  console.log("Google Business OAuth: tamper/expiry protection, PKCE, owner and active-client binding, one-time concurrent callbacks, explicit selection, pagination, history preservation, isolated credentials and refresh/disconnect race passed.");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  global.fetch = originalFetch; delete global.__googleBusinessOAuthSchemaReady;
  for (const [key, value] of Object.entries(environment)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await db.close();
});
