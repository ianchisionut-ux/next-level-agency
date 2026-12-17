"use strict";
// Route + service integration against in-memory workspace rows and fake ad providers only.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", "fetch", outputText)(result, name => {
    assert.ok(Object.hasOwn(deps, name), "Unexpected dependency " + name);
    return deps[name];
  }, () => assert.fail("Unexpected network request"));
  return result;
}

const catalog = load("lib/paid-media/catalog.ts");
const types = load("lib/paid-media/types.ts");
const origin = "https://dashboard.example.test";
const clients = ["daily", "agency"];
const crypto = { encrypt: value => "sealed:" + value, decrypt: value => value.slice("sealed:".length) };
let workspace = "daily", userId = "operator", role = "OWNER";
let unavailable, failReport, onList, onReport, onRefresh;
const calls = [];
const rows = clients.flatMap(workspaceId => catalog.providers.map(provider => ({
  workspaceId, provider, connectedBy: userId, revision: 1,
  accessToken: crypto.encrypt("secret-" + workspaceId + "-" + provider),
  refreshToken: crypto.encrypt("secret-refresh-" + workspaceId + "-" + provider),
  nonceHash: "secret-hash", nonceUserId: userId, nonceExpiry: new Date(), expiresAt: null,
  accountId: workspaceId + "-" + provider, accountName: workspaceId + " " + provider,
  currency: { meta: "EUR", google: "RON", tiktok: "USD", adsense: null }[provider],
})));
const row = (provider, id = workspace) => rows.find(r => r.workspaceId === id && r.provider === provider);
const otherClient = structuredClone(rows.filter(r => r.workspaceId === "agency"));
function matches(r, where) {
  return Object.entries(where).every(([key, value]) => {
    if (key !== "workspace") return r[key] === value;
    const member = value.members.some;
    return member.userId === userId && (!member.role || member.role === role);
  });
}
const db = {
  async findMany({ where }) { return structuredClone(rows.filter(r => matches(r, where))); },
  async findFirst({ where }) { return structuredClone(rows.find(r => matches(r, where)) ?? null); },
  async updateMany({ where, data }) {
    const found = rows.filter(r => matches(r, where));
    for (const r of found) {
      for (const [k,v] of Object.entries(data)) r[k] = v?.increment ? r[k] + v.increment : v;
    }
    return { count: found.length };
  },
};
const choice = { id: "approved-source", name: "Listed account", currency: "GBP" };
const revenue = { currency: "EUR", clicks: 4, impressions: 104, earnings: 11.02 };
const list = provider => async token => {
  calls.push({ provider, token, kind: "list" });
  onList?.();
  return [choice];
};
const report = provider => async (token, account, start, end) => {
  calls.push({ provider, token, account, start, end, kind: "read" });
  if (provider === "meta") onReport?.();
  if (provider === failReport) throw new Error("provider details " + token);
  if (provider === "adsense") return revenue;
  return [{ id: "321", name: provider, spend: 1.25, clicks: 0, impressions: 2 }];
};
const oauth = {
  setupHint: provider => provider === unavailable ? "Private setup instruction" : undefined,
  noStore: { "Cache-Control": "private, no-store" },
  beginConnection: async (id, actor, provider) => {
    calls.push({ kind: "connect", id, actor, provider });
    return Response.json({ workspaceId: id }, { headers: oauth.noStore });
  },
};
const service = load("lib/paid-media/service.ts", {
  "server-only": {}, "@/lib/prisma": { prisma: { workspacePaidMedia: db } }, "@/lib/crypto": crypto,
  "@/lib/session": {
    getCurrentUser: async () => userId && { userId },
    getActiveWorkspaceMember: async (id, expected) => id === userId && workspace === expected ? { role, workspaceId: workspace } : null,
  },
  "@/lib/google-marketing-oauth": { refreshGoogleMarketingToken: async token => {
    calls.push({ kind: "refresh", token });
    await onRefresh?.();
    return { access_token: "secret-new", expires_in: 3600 };
  } },
  "./catalog": catalog, "./types": types, "./oauth": oauth,
  "./google": { listGoogleAdsAccounts: list("google"), getGoogleAdsReport: report("google"),
    listAdSenseSites: list("adsense"), getAdSenseReport: report("adsense") },
  "./meta": { listMetaAccounts: list("meta"), getMetaReport: report("meta") },
  "./tiktok": { listTikTokAccounts: list("tiktok"), getTikTokReport: report("tiktok") },
});
const api = load("app/api/integrations/paid-media/route.ts", {
  "next/server": { NextResponse: Response }, "@/lib/paid-media/service": service,
  "@/lib/paid-media/oauth": oauth, "@/lib/paid-media/types": types, "@/lib/paid-media/catalog": catalog,
});

async function check(pending, status) {
  const response = await pending;
  const body = await response.json();
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.doesNotMatch(JSON.stringify(body), /secret-|sealed:|accessToken|refreshToken|nonceHash|nonceUserId|nonceExpiry|connectedBy|provider details/);
  if (status !== 200) assert.deepEqual(Object.keys(body), ["error"]);
  return body;
}
function get(query = {}, status = 200) {
  const params = new URLSearchParams({ workspaceId: workspace, ...query });
  return check(api.GET({ nextUrl: new URL(origin + "/api/integrations/paid-media?" + params) }), status);
}
function post(action, props = {}, status = 200, headers = {}) {
  const payload = { workspaceId: workspace, provider: "meta", revision: 1, action, ...props };
  return check(api.POST({ nextUrl: new URL(origin + "/api/integrations/paid-media"),
    headers: new Headers({ origin, "content-type": "application/json", ...headers }), json: async () => payload,
  }), status);
}

(async () => {
  const period = (days, at) => service.reportingPeriod(days, new Date(at));
  assert.deepEqual(period(28, "2026-12-31T22:15:00Z"), { start: "2026-12-04", end: "2026-12-31" });
  assert.deepEqual(period(7, "2026-03-29T21:15:00Z"), { start: "2026-03-23", end: "2026-03-29" });
  assert.deepEqual(period(7, "2026-10-25T22:15:00Z"), { start: "2026-10-19", end: "2026-10-25" });
  assert.deepEqual(period(90, "2024-03-01T04:30:00Z"), { start: "2023-12-02", end: "2024-02-29" });
  const query = { view: "report", days: "7" };
  userId = null;
  await get({}, 403);
  userId = "operator";
  await get({ ...query, workspaceId: "agency" }, 403);
  await get({ workspaceId: "" }, 403);
  await get({ ...query, days: "30" }, 400);
  await post("connect", { workspaceId: "agency" }, 403);
  await post("discover", { workspaceId: "agency" }, 403);
  await post("disconnect", { workspaceId: "agency" }, 403);
  await post("disconnect", {}, 403, { origin: "https://other.invalid" });
  await post("select", {}, 403, { "content-type": "text/plain" });
  await post("connect", { provider: "__proto__" }, 400);
  await post("select", { revision: "1" }, 400);
  unavailable = "google";
  for (const restricted of ["EDITOR", "VIEWER"]) {
    role = restricted;
    const { connections } = await get();
    assert.ok(connections.every(r => !r.canSelect && !("setup" in r)));
    for (const action of ["connect", "discover", "select", "disconnect"]) await post(action, {}, 403);
  }
  assert.equal(calls.length, 0, "Invalid requests cannot touch any provider");
  failReport = "tiktok";
  const partial = await get(query);
  const byProvider = Object.fromEntries(partial.results.map(item => [item.provider, item]));
  assert.ok(byProvider.google.error && byProvider.tiktok.error, "Provider errors do not hide independent services");
  assert.deepEqual(byProvider.adsense.revenue, revenue);
  assert.ok(!byProvider.adsense.costs && !byProvider.meta.revenue && !byProvider.tiktok.costs);
  assert.equal(byProvider.meta.costs.currency, "EUR");
  assert.equal(byProvider.meta.costs.campaigns[0].clicks, 0);
  assert.ok(calls.every(c => c.token === "secret-daily-" + c.provider && c.account === "daily-" + c.provider &&
    c.start === partial.start && c.end === partial.end && c.provider !== "google"));
  unavailable = failReport = null;
  calls.length = 0;
  workspace = "agency";
  const agency = await get({ view: "report" });
  assert.equal(agency.results.length, 4);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(c => c.token === "secret-agency-" + c.provider && c.account === "agency-" + c.provider));
  assert.deepEqual(agency.results.filter(r => r.costs).map(r => r.costs.currency).sort(), ["EUR", "RON", "USD"]);
  workspace = "daily";
  role = "OWNER";
  calls.length = 0;
  userId = "different-owner";
  assert.ok((await get()).connections.every(r => !r.canSelect));
  await post("discover", {}, 403);
  await post("select", { accountId: choice.id }, 403);
  userId = "operator";
  await post("select", { accountId: choice.id, revision: 0 }, 409);
  assert.equal(calls.length, 0);
  await post("connect", { userId: "forged" });
  assert.deepEqual(calls.pop(), { kind: "connect", id: "daily", actor: "operator", provider: "meta" });
  assert.deepEqual((await post("discover")).choices, [choice]);
  await post("select", { accountId: "unlisted-source" }, 400);
  assert.equal(row("meta").accountId, "daily-meta");
  const result = await post("select", { accountId: choice.id, accountName: "Forged", currency: "USD" });
  const selected = result.connections.find(c => c.provider === "meta");
  assert.equal(selected.revision, 2);
  assert.equal(selected.label, choice.name);
  assert.equal(row("meta").currency, choice.currency);
  assert.equal(row("meta").nonceHash, null);
  await post("disconnect", {}, 409);
  onList = () => { row("meta").revision++; };
  await post("discover", { revision: 2 }, 409);
  await post("select", { revision: 3, accountId: choice.id }, 409);
  onList = null;
  onReport = () => { row("meta").revision++; };
  await get(query, 409);
  onReport = null;

  // A refresh completing after disconnect must not restore credentials or return a stale report.
  row("google").expiresAt = new Date(0);
  onRefresh = () => post("disconnect", { provider: "google" });
  calls.length = 0;
  await get(query, 409);
  assert.ok(calls.some(c => c.kind === "refresh" && c.token === "secret-refresh-daily-google"));
  assert.ok(!calls.some(c => c.provider === "google"));
  for (const field of ["accountId", "accountName", "connectedBy", "currency", "accessToken", "refreshToken", "expiresAt", "nonceHash", "nonceUserId", "nonceExpiry"]) {
    assert.equal(row("google")[field], null, field + " was cleared");
  }
  assert.equal(row("google").revision, 2);
  assert.ok(row("adsense").accessToken, "An Ads disconnect does not break AdSense");
  assert.deepEqual(rows.filter(r => r.workspaceId === "agency"), otherClient, "Other workspaces remain untouched");
  console.log("Paid media: permissions, tenancy, credentials, partial reports, currencies, dates, selection and disconnect races passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
