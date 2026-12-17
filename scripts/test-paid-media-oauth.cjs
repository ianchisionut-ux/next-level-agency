// Real OAuth handlers with local credentials, mocked provider requests and in-memory state only.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { NextRequest, NextResponse } = require("next/server");
const ts = require("typescript");

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return result;
}

async function checkSchema() {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE "Workspace" ("id" TEXT PRIMARY KEY); INSERT INTO "Workspace" VALUES ('daily'),('agency');`);
    const sql = readFileSync("prisma/paid-media.sql", "utf8");
    const insert = 'INSERT INTO "WorkspacePaidMedia" ("workspaceId", provider) VALUES ';
    await db.exec(sql);
    await db.exec(insert + "('daily','google'), ('daily','adsense'), ('agency','google')");
    await db.exec(sql);
    assert.deepEqual((await db.query('SELECT revision, "accountId", "nonceHash", "accessToken" FROM "WorkspacePaidMedia"')).rows,
      Array(3).fill({ revision: 0, accountId: null, nonceHash: null, accessToken: null }));
    await assert.rejects(db.exec(insert + "('daily','google')"), /duplicate/);
    await assert.rejects(db.exec(insert + "('unknown','meta')"), /foreign key/);
    await db.exec(`DELETE FROM "Workspace" WHERE "id"='daily'`);
    assert.deepEqual((await db.query('SELECT "workspaceId", provider FROM "WorkspacePaidMedia"')).rows, [{ workspaceId: "agency", provider: "google" }]);
  } finally { await db.close(); }
}

const origin = "https://example.test";
const env = {
  NODE_ENV: "production", ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
  GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "private-google",
  GOOGLE_MARKETING_REDIRECT_URI: origin + "/api/integrations/google-marketing/callback",
  META_APP_ID: "meta-id", META_APP_SECRET: "private-meta", META_REDIRECT_URI: origin + "/api/accounts/connect/meta/callback",
  TIKTOK_ADS_APP_ID: "tiktok-id", TIKTOK_ADS_APP_SECRET: "private-tiktok", TIKTOK_ADS_REDIRECT_URI: origin + "/api/integrations/paid-media/callback",
};
const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
const originalFetch = global.fetch;
const scopes = { google: "https://www.googleapis.com/auth/adwords", adsense: "https://www.googleapis.com/auth/adsense.readonly", meta: "ads_read", tiktok: null };
const routes = { google: "google", adsense: "google", meta: "meta", tiktok: "tiktok" };
let active = "daily", userId = "owner", role = "OWNER";
const rows = new Map();
const key = ({ workspaceId, provider }) => workspaceId + "/" + provider;
function matched(where) {
  const row = rows.get(key(where));
  if (!row || row.nonceHash !== where.nonceHash || row.nonceUserId !== where.nonceUserId || !(row.nonceExpiry > where.nonceExpiry.gt)) return;
  const member = where.workspace?.members.some;
  if (member && (member.userId !== userId || member.role !== role)) return;
  return row;
}
const prisma = { workspacePaidMedia: {
  async upsert({ where, create, update }) {
    const id = key(where.workspaceId_provider);
    rows.set(id, rows.has(id) ? { ...rows.get(id), ...update } : { ...create, revision: 0 });
  },
  async findFirst({ where }) { return matched(where) ?? null; },
  async updateMany({ where, data }) {
    const row = matched(where);
    if (!row) return { count: 0 };
    Object.assign(row, data, { revision: row.revision + data.revision.increment });
    return { count: 1 };
  },
} };

async function checkOAuth() {
  Object.assign(process.env, env);
  const encryption = load("lib/crypto.ts", { crypto });
  const oauth = load("lib/paid-media/oauth.ts", {
    "server-only": {}, "node:crypto": crypto, "next/server": { NextResponse }, "@/lib/prisma": { prisma }, "@/lib/crypto": encryption,
    "@/lib/google-marketing-oauth": load("lib/google-marketing-oauth.ts", { "node:crypto": crypto, "@/lib/crypto": encryption }),
    "@/lib/oauth/meta": load("lib/oauth/meta.ts"), "./types": load("lib/paid-media/types.ts"), "./catalog": load("lib/paid-media/catalog.ts"),
    "@/lib/session": {
      getCurrentUser: async () => userId && { userId },
      getActiveWorkspaceMember: async (id, workspace) => workspace === active && id === userId ? { role } : null,
    },
  });
  let exchanges = 0, scope, verifier;
  const inspection = { is_valid: true, app_id: env.META_APP_ID, scopes: ["ads_read"] };
  global.fetch = async (target, options) => {
    exchanges++;
    const url = new URL(target);
    if (url.href === "https://oauth2.googleapis.com/token") {
      assert.equal(options.body.get("code_verifier"), verifier);
      assert.equal(options.body.get("code"), "private-code");
      return Response.json({ access_token: "private-google-access", refresh_token: "private-refresh", expires_in: 3600, scope });
    }
    if (url.host === "graph.facebook.com" && url.pathname.endsWith("/oauth/access_token")) {
      const long = url.searchParams.has("fb_exchange_token");
      assert.equal(url.searchParams.get(long ? "fb_exchange_token" : "code"), long ? "private-short" : "private-code");
      return Response.json({ access_token: long ? "private-meta-access" : "private-short", expires_in: 3600 });
    }
    if (url.host === "graph.facebook.com" && url.pathname.endsWith("/debug_token")) {
      assert.equal(url.searchParams.get("input_token"), "private-meta-access");
      assert.equal(options.cache, "no-store");
      assert.equal(options.redirect, "error");
      return Response.json({ data: inspection });
    }
    assert.equal(url.href, "https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/");
    assert.equal(JSON.parse(options.body).auth_code, "private-code");
    return Response.json({ code: 0, data: { access_token: "private-tiktok-access" } });
  };

  assert.equal(oauth.setupHint("google"), undefined);
  assert.equal(oauth.setupHint("adsense"), undefined);
  delete process.env.TIKTOK_ADS_APP_SECRET;
  await assert.rejects(oauth.beginConnection(active, userId, "tiktok"));
  process.env.TIKTOK_ADS_APP_SECRET = env.TIKTOK_ADS_APP_SECRET;
  for (const [provider, route] of Object.entries(routes)) {
    const id = "daily/" + provider;
    const previous = { workspaceId: "daily", provider, revision: 2, accessToken: encryption.encrypt("private-old"), accountId: "123", accountName: "Old client", currency: "RON" };
    rows.set(id, previous);
    const started = await oauth.beginConnection(active, userId, provider);
    const body = await started.json();
    assert.doesNotMatch(JSON.stringify(body), /private-|refreshToken|accessToken|verifier/);
    assert.equal(started.headers.get("cache-control"), "private, no-store");
    const auth = new URL(body.url);
    const nonce = auth.searchParams.get("state");
    const cookie = started.cookies.get("signal_paid_" + provider);
    assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === "lax");
    const state = JSON.parse(encryption.decrypt(cookie.value));
    const row = rows.get(id);
    assert.equal(state.nonce, nonce);
    assert.equal(row.nonceHash, crypto.createHash("sha256").update(nonce).digest("hex"));
    scope = scopes[provider];
    assert.equal(auth.searchParams.get("scope"), scope);
    if (route === "google") {
      verifier = state.verifier;
      assert.equal(auth.searchParams.get("include_granted_scopes"), "false");
      assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
      assert.equal(auth.searchParams.get("code_challenge"), crypto.createHash("sha256").update(verifier).digest("base64url"));
    }
    async function callback({ path = route, token = nonce, value = cookie.value, concurrent = false } = {}) {
      const target = new URL(auth.searchParams.get("redirect_uri"));
      target.searchParams.set(route === "tiktok" ? "auth_code" : "code", "private-code");
      target.searchParams.set("state", token);
      const req = new NextRequest(target, { headers: { cookie: cookie.name + "=" + encodeURIComponent(value) } });
      const result = await oauth.handlePaidCallback(req, path);
      const success = new URL(result.headers.get("location")).searchParams.get("paidSelect") === provider;
      if (!concurrent) assert.equal(success, false, "Invalid or replayed callback should be rejected");
      const destination = success ? "paidSelect=" + provider : "paidError=1";
      assert.equal(result.headers.get("location"), origin + "/dashboard/accounts?" + destination + "#publicitate");
      assert.equal(result.headers.get("cache-control"), "private, no-store");
      assert.equal(result.headers.get("referrer-policy"), "no-referrer");
      assert.doesNotMatch(JSON.stringify([...result.headers]) + await result.text(), /private-|refreshToken|accessToken/);
      return success;
    }
    const before = exchanges;
    active = "agency"; await callback(); active = "daily";
    userId = "another-owner"; await callback(); userId = "owner";
    role = "EDITOR"; await callback(); role = "OWNER";
    await callback({ path: route === "google" ? "meta" : "google" });
    await callback({ token: nonce + "changed" });
    await callback({ value: "invalid" });
    await callback({ value: encryption.encrypt(JSON.stringify({ ...state, expiresAt: 0 })) });
    await callback({ value: encryption.encrypt(JSON.stringify({ ...state, provider: "invalid" })) });
    const expiry = row.nonceExpiry;
    row.nonceExpiry = new Date(0); await callback(); row.nonceExpiry = expiry;
    assert.equal(exchanges, before, "Invalid callbacks never reach the provider");
    if (route === "google") {
      scope = provider === "google" ? scopes.adsense : scopes.google;
      await callback();
      scope = scopes[provider];
    }
    assert.equal(row.accountId, previous.accountId);
    assert.equal(row.accessToken, previous.accessToken);
    assert.equal(row.revision, 2);
    const callbacks = await Promise.all([callback({ concurrent: true }), callback({ concurrent: true })]);
    assert.equal(callbacks.filter(Boolean).length, 1, "Only one concurrent callback may save credentials");
    assert.equal(row.connectedBy, "owner");
    assert.equal(row.revision, 3);
    for (const field of ["accountId", "accountName", "currency", "nonceHash", "nonceExpiry", "nonceUserId"]) assert.equal(row[field], null);
    assert.equal(encryption.decrypt(row.accessToken), "private-" + route + "-access");
    if (route === "google") assert.equal(encryption.decrypt(row.refreshToken), "private-refresh");
    else assert.equal(row.refreshToken, null);
    const accepted = exchanges;
    await callback();
    assert.equal(exchanges, accepted, "Previously used nonce must be rejected before code exchange");
    assert.equal(row.revision, 3);
  }

  await checkMetaRedirects(oauth, encryption, inspection, () => exchanges);
}

async function checkMetaRedirects(oauth, encryption, inspection, exchanges) {
  const meta = load("lib/oauth/meta.ts");
  const { paidAuthorizationError } = load("lib/paid-media/catalog.ts");
  const context = load("lib/meta-oauth-context.ts", {
    "@/lib/crypto": encryption,
    "@/lib/session": {
      getCurrentUser: async () => ({ userId }),
      getActiveWorkspace: async () => ({ id: active }),
    },
    "@/lib/prisma": { prisma: { workspaceMember: { findUnique: async () => ({ role }) } } },
  });
  const dependencies = {
    "next/server": { NextResponse }, "node:crypto": crypto, "@/lib/oauth/meta": meta,
    "@/lib/paid-media/oauth": oauth, "@/lib/meta-oauth-context": context,
  };
  const start = load("app/api/accounts/connect/meta/route.ts", dependencies).GET;
  const callback = load("app/api/accounts/connect/meta/callback/route.ts", dependencies).GET;
  const organic = await start(new NextRequest(origin + "/api/accounts/connect/meta"));
  const login = new URL(organic.headers.get("location"));
  assert(!login.searchParams.get("scope").includes("ads_read"));
  const organicState = login.searchParams.get("state");
  const organicCookie = organic.cookies.get(context.META_OAUTH_STATE_COOKIE);
  const paid = await oauth.beginConnection(active, userId, "meta");
  const paidState = new URL((await paid.json()).url).searchParams.get("state");
  const paidCookie = paid.cookies.get("signal_paid_meta");
  const previous = structuredClone(rows.get("daily/meta"));
  const before = exchanges();
  const code = "private-code";
  const scopeError = "Invalid Scopes: ads_read. private-text must never reach the dashboard";
  async function visit(query, cookies = [paidCookie, organicCookie]) {
    const target = new URL(env.META_REDIRECT_URI);
    target.search = new URLSearchParams(query);
    const headers = { cookie: cookies.map(c => c.name + "=" + encodeURIComponent(c.value)).join("; ") };
    const response = await callback(new NextRequest(target, { headers }));
    const location = new URL(response.headers.get("location"));
    assert.equal(location.origin + location.pathname, origin + "/dashboard/accounts");
    assert.doesNotMatch(JSON.stringify([...response.headers]), /private-|refreshToken|accessToken/);
    return { location, cookies: response.cookies };
  }
  async function paidFailure(query, reason, cookies) {
    const result = await visit(query, cookies);
    assert.equal(result.location.search, "?paidError=" + reason);
    assert.equal(result.location.hash, "#publicitate");
    assert(!result.cookies.has(context.META_OAUTH_STATE_COOKIE));
    assert(!result.cookies.has(context.META_SELECTION_COOKIE));
    if (!query.state) assert(!result.cookies.has(paidCookie.name), "A callback without state cannot erase either attempt");
    assert.deepEqual(rows.get("daily/meta"), previous, "A failed login cannot replace existing credentials");
    assert.doesNotMatch(paidAuthorizationError(reason), /expirat|alt spațiu/i);
  }
  assert.match(paidAuthorizationError("meta-ads-read"), /ads_read/);
  assert.equal(paidAuthorizationError(scopeError), "", "Never reflect arbitrary provider text");
  await paidFailure({ error_description: scopeError }, "meta-ads-read", []);
  await paidFailure({ error_message: scopeError, code }, "meta-ads-read");
  await paidFailure({ error: "invalid_scope" }, "meta-ads-read", [paidCookie]);
  await paidFailure({ state: paidState, error_description: scopeError, code }, "meta-ads-read");
  await paidFailure({ state: paidState, error_reason: "user_denied", code }, "meta-denied");
  await paidFailure({ error: "access_denied" }, "meta-denied", [paidCookie]);
  await paidFailure({ code }, "meta-incomplete", [paidCookie]);
  await paidFailure({}, "meta-incomplete", [paidCookie]);
  const ambiguous = await visit({ error: "access_denied" });
  assert.match(ambiguous.location.searchParams.get("error"), /nu a fost finalizată/);
  assert(!ambiguous.cookies.has(organicCookie.name) && !ambiguous.cookies.has(paidCookie.name));
  for (const query of [
    { code }, { state: "wrong", code }, { state: organicState, error_reason: "user_denied", code },
  ]) {
    const result = await visit(query);
    assert(result.location.searchParams.has("error"));
    assert(!result.cookies.has(context.META_SELECTION_COOKIE) && !result.cookies.has(paidCookie.name));
  }
  assert.equal(exchanges(), before, "No code exchange on errors or missing/invalid state");
  inspection.scopes = ["pages_manage_posts"];
  await paidFailure({ state: paidState, code }, "meta-ads-read");
  inspection.scopes = ["ads_read"];
  inspection.app_id = "another-app";
  await paidFailure({ state: paidState, code }, "1");
  inspection.app_id = env.META_APP_ID;
  const ready = await visit({ state: organicState, code });
  assert.equal(ready.location.search, "?metaSelection=1");
  assert(ready.cookies.has(context.META_SELECTION_COOKIE) && !ready.cookies.has(paidCookie.name));
  assert.deepEqual(rows.get("daily/meta"), previous);
  const selected = await visit({ state: paidState, code });
  assert.equal(selected.location.search, "?paidSelect=meta");
  assert(!selected.cookies.has(context.META_SELECTION_COOKIE) && !selected.cookies.has(organicCookie.name));
}

(async () => {
  await checkSchema();
  await checkOAuth();
  console.log("Paid media SQL and OAuth passed for Google Ads, AdSense, Meta and TikTok with isolated providers, scopes, account reset and replay protection.");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  global.fetch = originalFetch;
  for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});
