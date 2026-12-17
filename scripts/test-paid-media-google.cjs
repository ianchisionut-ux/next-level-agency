"use strict";
// Isolated provider tests. Both the environment and HTTP transport are synthetic.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

const token = "mock-oauth-token";
const from = "2026-11-18";
const until = "2026-12-15";
const requests = [];
const replies = [];

async function mockFetch(target, options) {
  const url = new URL(target);
  const query = options.body && JSON.parse(options.body).query;
  requests.push({ url, options, query });
  const reply = replies.shift();
  if (reply instanceof Error) throw reply;
  return reply instanceof Response ? reply : Response.json(reply);
}

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(`lib/paid-media/${file}.ts`, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", "fetch", "process", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  }, mockFetch, { env: {} });
  return result;
}

const types = load("types");
const google = load("google", { "./types": types, "server-only": {} });
const customer = (id, name, manager = false, status = "ENABLED") => [{ results: [
  { customer: { id, descriptiveName: name, manager, currencyCode: "RON", status } },
] }];
const campaign = (id, metrics) => ({ campaign: { id, name: "Campanie " + id }, metrics });
const ads = () => google.getGoogleAdsReport(token, "99:11", from, until);
const sense = () => google.getAdSenseReport(token, "pub-10:site-2", from, until);

async function testAds() {
  replies.push(
    { resourceNames: ["customers/99", "customers/22", "customers/33", "customers/44"] },
    customer("99", "Manager", true),
    customer("22", "Direct"),
    customer("33", "Închis", false, "CANCELED"),
    Response.json({ error: { message: token } }, { status: 403 }),
    [{ results: [
      { customerClient: { id: "11", descriptiveName: "Client", currencyCode: "EUR" } },
      { customerClient: { id: "22", descriptiveName: "Duplicat", currencyCode: "RON" } },
    ] }],
  );
  assert.deepEqual(await google.listGoogleAdsAccounts(token), [
    { id: "99:11", name: "Client · 11", currency: "EUR" },
    { id: "22:22", name: "Direct · 22", currency: "RON" },
  ]);
  assert.equal(requests[0].url.pathname, "/v26/customers:listAccessibleCustomers");
  assert.ok(requests.slice(1, 5).every(r => r.query.includes("FROM customer") && !r.query.includes("customer_client")));
  assert.equal(requests[5].url.pathname, "/v26/customers/99/googleAds:searchStream");
  assert.match(requests[5].query, /FROM customer_client WHERE customer_client.status = 'ENABLED'/);
  replies.push([
    { results: [campaign("77", { costMicros: "20300124", impressions: "31", clicks: "1" })] },
    { results: [campaign("88", { impressions: "3" })] },
  ]);
  assert.deepEqual(await ads(), [
    { id: "77", name: "Campanie 77", spend: 20.300124, impressions: 31, clicks: 1 },
    { id: "88", name: "Campanie 88", spend: 0, impressions: 3, clicks: 0 },
  ]);
  const req = requests.at(-1);
  assert.equal(req.options.headers["login-customer-id"], "99");
  assert.equal(req.url.pathname, "/v26/customers/11/googleAds:searchStream");
  assert.match(req.query, /segments.date BETWEEN '2026-11-18' AND '2026-12-15'/);
  replies.push([]);
  assert.deepEqual(await google.getGoogleAdsReport(token, "22:22", from, until), []);
  assert.equal(requests.at(-1).options.headers["login-customer-id"], undefined);
  replies.push([{ results: [campaign("1", { costMicros: "invalid" })] }], [{ results: [] }, { error: { message: token } }]);
  await assert.rejects(ads(), /incomplete/);
  await assert.rejects(ads(), /incomplete/);
}

async function testSense() {
  replies.push(
    { accounts: [{ name: "accounts/pub-10", displayName: "Editor" }], nextPageToken: "accounts-more" },
    {},
    { sites: [{ domain: "a.example", reportingDimensionId: "site-1" }], nextPageToken: "sites-more" },
    { sites: [{ domain: "b.example", reportingDimensionId: "site-2" }] },
  );
  assert.deepEqual(await google.listAdSenseSites(token), [
    { id: "pub-10:site-1", name: "a.example · Editor", currency: "" },
    { id: "pub-10:site-2", name: "b.example · Editor", currency: "" },
  ]);
  assert.equal(requests.at(-3).url.searchParams.get("pageToken"), "accounts-more");
  assert.equal(requests.at(-1).url.searchParams.get("pageToken"), "sites-more");
  const headers = [{ name: "OWNED_SITE_ID" }, { name: "CLICKS" },
    { name: "ESTIMATED_EARNINGS", currencyCode: "EUR" }, { name: "IMPRESSIONS" }];
  const siteRow = value => ({ cells: [{ value }, { value: "30" }, { value: "17.23" }, { value: "1000" }] });
  replies.push(
    { headers, totalMatchedRows: "1", rows: [siteRow("site-2")] },
    { headers, totalMatchedRows: "0" },
    { headers, rows: [siteRow("site-1")] },
    { headers, totalMatchedRows: "2", rows: [siteRow("site-2")] },
    { headers, totalMatchedRows: "1", totals: siteRow("") },
  );
  assert.deepEqual(await sense(), { earnings: 17.23, currency: "EUR", clicks: 30, impressions: 1000 });
  const { url } = requests.at(-1);
  assert.equal(url.pathname, "/v2/accounts/pub-10/reports:generate");
  assert.deepEqual(url.searchParams.getAll("filters"), ["OWNED_SITE_ID==site-2"]);
  assert.equal(url.searchParams.get("dimensions"), "OWNED_SITE_ID");
  assert.equal(url.searchParams.get("startDate.day"), "18");
  assert.equal(url.searchParams.get("endDate.month"), "12");
  assert.equal(await sense(), null);
  await assert.rejects(sense(), /incomplete/);
  await assert.rejects(sense(), /incomplete/);
  await assert.rejects(sense(), /incomplete/);
  replies.push({ nextPageToken: "loop" }, { nextPageToken: "loop" });
  await assert.rejects(google.listAdSenseSites(token), /incomplete/);
}

(async () => {
  await testAds();
  await testSense();
  const before = requests.length;
  await assert.rejects(google.getAdSenseReport(token, "pub-10:site-2,OWNED_SITE_ID==site-1", from, until));
  await assert.rejects(google.getGoogleAdsReport(token, "99:../other", from, until));
  await assert.rejects(google.getGoogleAdsReport(token, "99:11", "2026-11-18' OR true", until));
  assert.equal(requests.length, before);
  const secret = token;
  replies.push(new Error(secret), new Response(secret), Response.json({ error: { message: secret } }, { status: 403 }));
  for (const fetchReport of [ads, sense, ads]) {
    await assert.rejects(fetchReport(), err => err instanceof types.AdProviderError && !err.message.includes(secret));
  }
  assert.equal(replies.length, 0);
  for (const { url, options, query } of requests) {
    assert.equal(url.protocol, "https:");
    assert.ok(!url.href.includes(token));
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.method, query ? "POST" : "GET");
    assert.equal(options.headers["developer-token"], undefined);
    if (url.host === "googleads.googleapis.com") {
      if (query) assert.match(query, /^SELECT /);
    } else {
      assert.equal(url.host, "adsense.googleapis.com");
      assert.equal(options.method, "GET");
    }
  }
  console.log("OK – Google Ads direct and manager accounts, spend, AdSense site isolation and safe errors.");
})().catch(error => { console.error(error); process.exitCode = 1; });
