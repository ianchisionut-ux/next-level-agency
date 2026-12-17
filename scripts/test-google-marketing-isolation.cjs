const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const crypto = require("node:crypto");
const ts = require("typescript");
function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return result;
}
const savedEnv = Object.fromEntries(["ENCRYPTION_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI", "GOOGLE_MARKETING_REDIRECT_URI"].map(key => [key, process.env[key]]));
process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.GOOGLE_REDIRECT_URI = "https://example.test/api/accounts/connect/google/callback";
delete process.env.GOOGLE_MARKETING_REDIRECT_URI;
const encryption = load("lib/crypto.ts", { crypto });
const oauth = load("lib/google-marketing-oauth.ts", { "node:crypto": crypto, "@/lib/crypto": encryption });
const rows = new Map();
let activeWorkspace = "daily", role = "OWNER";
let refreshGate = null;
let reportGate = null, ga4Disabled = false, searchError = null;
const fetches = [];
const matches = (row, where) => row && Object.entries(where).every(([key, value]) => {
  if (value && typeof value === "object" && "gt" in value) return row[key] > value.gt;
  if (value && typeof value === "object" && "not" in value) return row[key] !== value.not;
  return row[key] === value;
});
function update(row, data) {
  for (const [key, value] of Object.entries(data)) row[key] = value && typeof value === "object" && "increment" in value ? row[key] + value.increment : value;
}
const db = {
  findUnique: async ({ where }) => { const row = rows.get(where.workspaceId); return row ? { ...row } : null; },
  findFirst: async ({ where }) => { const row = rows.get(where.workspaceId); return matches(row, where) ? { ...row } : null; },
  updateMany: async ({ where, data }) => { const row = rows.get(where.workspaceId); if (!matches(row, where)) return { count: 0 }; update(row, data); return { count: 1 }; },
  upsert: async ({ where, create, update: patch }) => { const row = rows.get(where.workspaceId); if (row) update(row, patch); else rows.set(where.workspaceId, { revision: 0, ...create }); },
};
const prisma = { workspaceGoogleMarketingConnection: db, workspaceMember: { findUnique: async () => ({ role }) }, $transaction: async fn => fn(prisma) };
const lib = load("lib/google-marketing.ts", {
  "@/lib/prisma": { prisma }, "@/lib/crypto": encryption, "@/lib/google-marketing-oauth": oauth,
  "@/lib/session": { getCurrentUser: async () => ({ userId: "operator" }), getActiveWorkspaceMember: async (userId, expected) => expected === activeWorkspace ? { workspaceId: activeWorkspace, role } : null },
});
const NextResponse = {
  json: (body, options) => { const response = Response.json(body, options); response.cookies = { delete() {}, set() {} }; return response; },
  redirect: target => {
    const response = new Response(null, { status: 307, headers: { location: String(target) } });
    response.cookies = { delete() {}, set() {} }; return response;
  },
};
const shared = load("app/api/integrations/google-marketing/_shared.ts", { "next/server": { NextResponse }, "@/lib/google-marketing-oauth": oauth });
function route(name, extra = {}) {
  return load(`app/api/integrations/google-marketing/${name}/route.ts`, { "next/server": { NextResponse }, "@/lib/prisma": { prisma }, "@/lib/google-marketing": lib,
    "@/lib/google-marketing-oauth": oauth, "@/lib/crypto": encryption, "../_shared": shared, ...extra });
}
const reports = route("reports"), selection = route("selection"), disconnect = route("disconnect");
function req(workspaceId = "daily", body) {
  const url = new URL(`https://example.test/api/integrations/google-marketing?workspaceId=${workspaceId}`);
  return { nextUrl: url, url: String(url), json: async () => body };
}
function seed(workspaceId, property, site, token = workspaceId) {
  rows.set(workspaceId, { workspaceId, accessToken: encryption.encrypt(token), refreshToken: encryption.encrypt("refresh-" + token), tokenExpiresAt: new Date(Date.now() + 3600000), revision: 1,
    ga4PropertyId: property, ga4PropertyName: "Client " + workspaceId, searchConsoleSiteUrl: site, scopes: [...oauth.GOOGLE_MARKETING_SCOPES], connectedAt: new Date() });
}
const originalFetch = global.fetch;
global.fetch = async (target, options) => {
  const url = new URL(target); fetches.push({ url: String(url), authorization: options.headers.Authorization, body: options.body ? String(options.body) : "" });
  if (url.hostname === "oauth2.googleapis.com") { if (refreshGate) await refreshGate.promise; return Response.json({ access_token: "refreshed", expires_in: 3600 }); }
  if (url.hostname === "analyticsadmin.googleapis.com") return Response.json({ accountSummaries: [{ displayName: "User", propertySummaries: [{ property: "properties/111", displayName: "Daily" }, { property: "properties/222", displayName: "Agency" }] }] });
  if (url.hostname === "analyticsdata.googleapis.com") {
    if (ga4Disabled) return Response.json({ error: { message: "Never surface provider secrets", details: [{ reason: "SERVICE_DISABLED" }] } }, { status: 403 });
    if (reportGate) { reportGate.entered.resolve(); await reportGate.promise; }
    return Response.json({ rows: [{ dimensionValues: [{ value: "/client-page" }], metricValues: [{ value: "10" }, { value: "20" }, { value: "30" }, { value: "2" }] }], metadata: { timeZone: "Europe/Bucharest" } });
  }
  if (url.pathname === "/webmasters/v3/sites") return Response.json({ siteEntry: [{ siteUrl: "sc-domain:dailym.example", permissionLevel: "siteOwner" }, { siteUrl: "https://agency.example/", permissionLevel: "siteFullUser" }] });
  if (searchError) return Response.json({ error: { errors: [{ reason: searchError }] } }, { status: 403 });
  return Response.json({ rows: [{ keys: ["client query"], clicks: 4, impressions: 40, ctr: 0.1, position: 3 }] });
};
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

(async () => {
  const state = oauth.createGoogleMarketingState("operator", "daily");
  const encoded = oauth.encodeGoogleMarketingState(state);
  assert.ok(!encoded.includes("daily"));
  assert.equal(oauth.readGoogleMarketingState(encoded, state.nonce).workspaceId, "daily");
  assert.equal(oauth.readGoogleMarketingState(encoded, crypto.randomBytes(32).toString("base64url")), null);
  assert.equal(oauth.readGoogleMarketingState(oauth.encodeGoogleMarketingState({ ...state, expiresAt: Date.now() - 1 }), state.nonce), null);
  const authUrl = new URL(oauth.googleMarketingAuthUrl(state));
  assert.deepEqual(authUrl.searchParams.get("scope").split(" "), [...oauth.GOOGLE_MARKETING_SCOPES]);
  assert.equal(authUrl.searchParams.get("include_granted_scopes"), "false");
  assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
  assert.equal(lib.searchConsolePeriod(new Date("2026-12-17T01:00:00Z")).endDate, "2026-12-15", "Search Console end date follows Pacific yesterday");
  seed("daily", "properties/111", "sc-domain:dailym.example"); seed("agency", "properties/222", "https://agency.example/");
  const dailyReport = await reports.GET(req());
  const daily = await dailyReport.json();
  assert.equal(dailyReport.status, 200); assert.equal(dailyReport.headers.get("cache-control"), "private, no-store");
  assert.equal(daily.workspaceId, "daily"); assert.equal(daily.ga4.data.keyEvents, 2);
  assert.deepEqual(daily.searchConsole.data.topQueries, [{ key: "client query", clicks: 4, impressions: 40, ctr: 0.1, position: 3 }]);
  const searchRequests = fetches.filter(f => f.url.endsWith("/searchAnalytics/query")).map(f => JSON.parse(f.body));
  assert.equal(searchRequests.length, 3, "One request each for totals, keywords and pages");
  assert.deepEqual(searchRequests.filter(r => r.dimensions?.[0] === "query").map(r => r.rowLimit), [100]);
  assert.equal(searchRequests.find(r => r.dimensions?.[0] === "page").rowLimit, 10);
  assert.ok(searchRequests.every(r => r.dataState === "final" && r.type === "web"));
  assert.ok(fetches.filter(f => f.authorization).every(f => f.authorization === "Bearer daily"));
  assert.ok(fetches.every(f => !f.url.includes("properties/222") && !f.url.includes(encodeURIComponent("https://agency.example/"))));
  assert.ok(!JSON.stringify(daily).includes("refresh-"), "No credentials reach report JSON");
  fetches.length = 0;
  for (const days of [7, 28, 90]) {
    const request = req();
    request.nextUrl.searchParams.set("days", String(days));
    const report = await (await reports.GET(request)).json();
    const { startDate, endDate } = report.searchConsole.data;
    assert.equal((Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1, days);
    const analyticsRequest = fetches.find(f => f.url.endsWith(":runReport"));
    assert.equal(JSON.parse(analyticsRequest.body).dateRanges[0].startDate, days + "daysAgo");
    fetches.length = 0;
  }
  const invalid = req();
  invalid.nextUrl.searchParams.set("days", "999");
  assert.equal((await reports.GET(invalid)).status, 400);
  assert.equal(fetches.length, 0, "Invalid date ranges are not forwarded to Google");
  for (const [reason, code] of [["userRateLimitExceeded", "RATE_LIMITED"], ["forbidden", "ACCESS_DENIED"]]) {
    searchError = reason;
    const report = await (await reports.GET(req())).json();
    assert.equal(report.searchConsole.code, code);
    assert.equal(report.ga4.status, "ready");
  }
  searchError = null;
  rows.get("daily").searchConsoleSiteUrl = null;
  fetches.length = 0;
  const unselected = await (await reports.GET(req())).json();
  assert.equal(unselected.searchConsole.status, "not_selected");
  assert.ok(!fetches.some(f => f.url.endsWith("/searchAnalytics/query")));
  rows.get("daily").searchConsoleSiteUrl = "sc-domain:dailym.example";
  fetches.length = 0;
  activeWorkspace = "agency";
  assert.equal((await reports.GET(req("daily"))).status, 403, "Stale Daily tab cannot read after switching active workspace");
  assert.equal(fetches.length, 0);
  assert.equal((await reports.GET(req("agency"))).status, 200);
  assert.ok(fetches.filter(f => f.authorization).every(f => f.authorization === "Bearer agency"));
  assert.ok(fetches.every(f => !f.url.includes("properties/111")));
  activeWorkspace = "daily";
  role = "VIEWER";
  assert.equal((await reports.GET(req())).status, 200, "Workspace viewers may read their reports");
  assert.equal((await selection.POST(req("daily", { workspaceId: "daily", revision: 1, ga4PropertyId: "properties/111", searchConsoleSiteUrl: null }))).status, 403);
  role = "OWNER";
  assert.equal((await selection.POST(req("daily", { workspaceId: "daily", revision: 0, ga4PropertyId: "properties/111", searchConsoleSiteUrl: null }))).status, 409);
  assert.equal((await selection.POST(req("daily", { workspaceId: "daily", revision: 1, ga4PropertyId: "properties/999", searchConsoleSiteUrl: null }))).status, 422, "Cannot save an ungranted property");
  assert.equal(rows.get("daily").ga4PropertyId, "properties/111");
  const status = await selection.GET(req());
  const summary = await status.json();
  assert.ok(!("accessToken" in summary) && !("refreshToken" in summary));

  ga4Disabled = true;
  const partial = await (await reports.GET(req())).json();
  assert.equal(partial.ga4.code, "API_DISABLED");
  assert.equal(partial.ga4.actionUrl, "https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com");
  assert.equal(partial.searchConsole.status, "ready", "One disabled API does not hide the other service's report");
  assert.ok(!JSON.stringify(partial).includes("provider secrets"));
  ga4Disabled = false;
  reportGate = { ...deferred(), entered: deferred() };
  const reading = reports.GET(req());
  await reportGate.entered.promise;
  rows.get("daily").revision++;
  rows.get("daily").ga4PropertyId = "properties/222";
  reportGate.resolve();
  assert.equal((await reading).status, 409, "An in-flight report is discarded after selection changes");
  reportGate = null;
  seed("daily", "properties/111", "sc-domain:dailym.example");

  // A refresh started before disconnect cannot restore the removed credentials.
  const expired = rows.get("daily"); expired.tokenExpiresAt = new Date(0);
  refreshGate = deferred();
  const refreshing = lib.googleMarketingAccessToken({ ...expired });
  await Promise.resolve();
  assert.equal((await disconnect.POST(req("daily", { workspaceId: "daily", revision: 1 }))).status, 200);
  refreshGate.resolve();
  await assert.rejects(refreshing, error => error.code === "STALE_SELECTION");
  refreshGate = null;
  assert.equal(rows.get("daily").accessToken, null);
  assert.ok(rows.get("agency").accessToken, "Disconnect only removes the active client's token");

  // Two callbacks carrying the same encrypted state can consume the DB nonce only once.
  const callbackState = oauth.createGoogleMarketingState("operator", "daily");
  Object.assign(rows.get("daily"), { oauthNonceHash: oauth.googleMarketingNonceHash(callbackState.nonce), oauthUserId: "operator", oauthExpiresAt: new Date(callbackState.expiresAt) });
  let exchanges = 0;
  const callback = route("callback", { "@/lib/google-marketing-oauth": { ...oauth, exchangeGoogleMarketingCode: async () => { exchanges++; return { access_token: "new-daily", refresh_token: "new-refresh-daily", expires_in: 3600, scope: oauth.GOOGLE_MARKETING_SCOPES.join(" ") }; } } });
  const callbackReq = { nextUrl: new URL(`https://example.test/callback?state=${callbackState.nonce}&code=once`), url: "https://example.test/callback", cookies: { get: () => ({ value: oauth.encodeGoogleMarketingState(callbackState) }) } };
  const responses = await Promise.all([callback.GET(callbackReq), callback.GET(callbackReq)]);
  assert.equal(responses.filter(response => response.headers.get("location").includes("googleMarketing=select")).length, 1);
  assert.equal(rows.get("daily").ga4PropertyId, null, "A new Google identity does not inherit previous property selection");
  assert.equal(encryption.decrypt(rows.get("daily").accessToken), "new-daily");
  assert.equal(rows.get("daily").oauthNonceHash, null);
  activeWorkspace = "agency";
  const before = exchanges;
  const crossCallback = await callback.GET(callbackReq);
  assert.ok(crossCallback.headers.get("location").includes("googleMarketingError=ACCESS_DENIED"));
  assert.equal(exchanges, before, "Cross-workspace callback rejected before exchanging credentials");
  console.log("Google marketing: workspace reads, explicit selections, viewer permissions, partial API errors, stale reports, one-time OAuth callbacks and refresh/disconnect concurrency passed.");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  global.fetch = originalFetch;
  for (const [key, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});
