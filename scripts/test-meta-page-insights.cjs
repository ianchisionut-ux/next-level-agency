"use strict";
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return result;
}

const provider = load("lib/publishers/meta.ts");
const oauth = load("lib/oauth/meta.ts");
const originalFetch = global.fetch;
const requests = [];
let scenario = "normal";
global.fetch = async (target, options) => {
  const url = new URL(target); requests.push(url);
  assert.match(url.pathname, /^\/v25\.0\//);
  if (!url.pathname.endsWith("/insights")) return Response.json({ followers_count: 2 });
  assert.equal(url.searchParams.has("access_token"), false, "Do not include credentials in metric URLs");
  assert.equal(options.headers.Authorization, url.pathname.includes("/ig/") ? "Bearer user-token" : "Bearer page-token");
  const since = Number(url.searchParams.get("since")), until = Number(url.searchParams.get("until"));
  assert.equal(until - since, 28 * 86400);
  assert.equal(until % 86400, 0, "Current incomplete day is excluded");
  const metric = url.searchParams.get("metric");
  if (scenario === "permission") return Response.json({ error: { code: 10, message: "(#10) Application does not have permission for this action" } }, { status: 400 });
  if (scenario === "empty") return Response.json({ data: [] });
  if (scenario === "bad") return Response.json({ data: [{ values: [{ value: "0" }] }] });
  if (url.pathname.includes("/ig/")) {
    assert.equal(url.searchParams.get("period"), "day");
    assert.equal(url.searchParams.get("metric_type"), "total_value");
    assert.notEqual(metric, "follower_count", "Do not use the restricted small-account Insights follower metric");
    if (metric === "profile_views") return Response.json({ data: [] });
    if (scenario === "daily") return Response.json({ data: [{ values: [{ value: 3 }, { value: 5 }] }] });
    return Response.json({ data: [{ total_value: { value: metric === "views" ? 100 : 0 } }] });
  }
  assert.equal(url.searchParams.get("period"), "days_28");
  assert.notEqual(metric, "page_follows", "The follower total is not an additive rolling metric");
  const value = { page_media_view: 12, page_views_total: 5, page_post_engagements: 3, page_video_views: 0 }[metric];
  assert.notEqual(value, undefined);
  return Response.json({ data: [{ values: [{ value: 99 }, { value }] }] });
};

async function checkCredentials() {
  const writes = [], uses = [], extensions = [];
  let cas = 1;
  const auth = load("lib/meta-insights-auth.ts", {
    "@/lib/crypto": { decrypt: value => value.slice(4), encrypt: value => "enc:" + value },
    "@/lib/prisma": { prisma: { connectedAccount: { updateMany: async operation => { writes.push(operation); return { count: cas }; } } } },
    "@/lib/oauth/meta": { getLongLivedToken: async token => { extensions.push(token); return { access_token: "renewed-user", expires_in: 3600 * 24 * 60 }; } },
    "@/lib/token-refresh": { ensureFreshToken: async account => { uses.push(account.id); return "page-" + account.id; } },
  });
  const account = { id: "daily-ig", workspaceId: "daily", isActive: true, platform: "INSTAGRAM", accessToken: "enc:publishing-page", insightsAccessToken: "enc:daily-user", insightsTokenExpiresAt: new Date(Date.now() + 60 * 86400000) };
  assert.equal(await auth.getMetaInsightsToken(account), "daily-user");
  assert.equal(await auth.getMetaInsightsToken({ ...account, id: "next-ig", workspaceId: "next", insightsAccessToken: "enc:next-user" }), "next-user");
  assert.deepEqual(uses, []);
  assert.equal(await auth.getMetaInsightsToken({ ...account, platform: "FACEBOOK" }), "page-daily-ig");
  const expiring = { ...account, insightsTokenExpiresAt: new Date(Date.now() + 1000) };
  assert.equal(await auth.getMetaInsightsToken(expiring), "renewed-user");
  assert.deepEqual(extensions, ["daily-user"]);
  assert.equal(writes[0].where.workspaceId, "daily");
  assert.equal(writes[0].where.isActive, true);
  assert.equal(writes[0].where.insightsAccessToken, "enc:daily-user");
  assert.equal(Object.hasOwn(writes[0].data, "accessToken"), false, "Insights refresh never replaces the publishing credential");
  cas = 0;
  await assert.rejects(auth.getMetaInsightsToken(expiring), /s-a modificat/);
  await assert.rejects(auth.getMetaInsightsToken({ ...account, isActive: false }), /deconectat/);
}

(async () => {
  const url = new URL(oauth.getMetaAuthUrl("state"));
  const scopes = url.searchParams.get("scope").split(",");
  for (const scope of ["read_insights", "instagram_manage_insights", "pages_read_engagement", "instagram_basic"]) assert.ok(scopes.includes(scope));
  assert.equal(new Set(scopes).size, scopes.length);
  assert.equal(url.searchParams.get("auth_type"), "rerequest");
  assert.ok(!scopes.includes("ads_management") && !scopes.includes("ads_read"), "No unrelated advertising access added");
  const facebook = await provider.getFacebookPageOverviewStats("fb", "page-token");
  assert.deepEqual([facebook.views, facebook.visits, facebook.interactions, facebook.follows, facebook.videoViews], [12, 5, 3, 2, 0]);
  const instagram = await provider.getInstagramAccountOverviewStats("ig", "user-token");
  assert.deepEqual([instagram.views, instagram.interactions, instagram.follows, instagram.visits], [100, 0, 2, null]);
  assert.equal(instagram.failedMetrics.length, 1);
  scenario = "daily";
  assert.equal((await provider.getInstagramAccountOverviewStats("ig", "user-token")).views, 8, "Add nonunique daily counts, not only the last day");
  scenario = "empty";
  assert.equal((await provider.getFacebookPageOverviewStats("fb", "page-token")).views, null);
  scenario = "bad";
  assert.equal((await provider.getInstagramAccountOverviewStats("ig", "user-token")).views, null);
  scenario = "permission";
  const denied = await provider.getInstagramAccountOverviewStats("ig", "user-token");
  assert.equal(denied.views, null);
  assert.ok(denied.failedMetrics.some(value => value.includes("permission")));
  assert.equal(denied.follows, 2, "Available direct-node statistics survive an Insights permission failure");
  await checkCredentials();
  const db = new PGlite();
  try {
    await db.exec('CREATE TABLE "ConnectedAccount" ("id" TEXT PRIMARY KEY)');
    const migration = readFileSync("prisma/meta-insights-auth.sql", "utf8");
    await db.exec(migration); await db.exec(migration);
    const columns = await db.query('SELECT column_name FROM information_schema.columns WHERE table_name = $1', ["ConnectedAccount"]);
    assert.equal(columns.rows.length, 3);
  } finally { await db.close(); }
  console.log("Meta page insights passed: least-privilege OAuth, per-client User/Page credentials, explicit zero vs unavailable, correct views/followers/window and idempotent migration.");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { global.fetch = originalFetch; });
