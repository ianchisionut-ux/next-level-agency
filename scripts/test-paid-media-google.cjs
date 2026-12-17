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
  const domainHeaders = [{ name: "OWNED_SITE_DOMAIN_NAME" }, ...headers.slice(1)];
  replies.push(
    { accounts: [{ name: "accounts/pub-10" }] },
    { sites: [{ domain: "a.example", reportingDimensionId: "pub-10:123" }, { domain: "b.example" }] },
    { headers: domainHeaders, rows: [siteRow("a.example")] },
    { headers: domainHeaders, rows: [siteRow("b.example")] },
  );
  const sites = await google.listAdSenseSites(token);
  assert.deepEqual(sites.map(s => s.id), ["pub-10:domain:a.example", "pub-10:domain:b.example"]);
  const report = () => google.getAdSenseReport(token, sites[0].id, from, until);
  assert.equal((await report()).earnings, 17.23);
  assert.deepEqual(requests.at(-1).url.searchParams.getAll("filters"), ["OWNED_SITE_DOMAIN_NAME==a.example"]);
  await assert.rejects(report(), /incomplete/);
  await assert.rejects(google.getAdSenseReport(token, "pub-10:domain:site.example,other.example", from, until), /incomplete/);
}

async function testGoogleErrors() {
  const privateValue = `customers/9876543210 pub-9876543210 ${token}`;
  const rpc = (reason, code = 403) => ({ error: { code, message: privateValue, status: "PERMISSION_DENIED",
    details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, metadata: { consumer: privateValue } }],
  } });
  const legacy = reason => ({ error: { message: privateValue, errors: [{ reason, message: privateValue }] } });
  const adsFailure = (reason, field = "authorizationError") => ({ error: { code: 403, message: privateValue, status: "PERMISSION_DENIED",
    details: [{ "@type": "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure", requestId: privateValue,
      errors: [{ errorCode: { [field]: reason }, message: privateValue, trigger: { stringValue: privateValue } }],
    }],
  } });
  const listAds = () => google.listGoogleAdsAccounts(token);
  const listSense = () => google.listAdSenseSites(token);
  async function rejects(action, expected) {
    await assert.rejects(action(), err => {
      assert.ok(err instanceof types.AdProviderError);
      assert.match(err.message, expected);
      assert.doesNotMatch(err.message, /9876543210|mock-oauth-token|customers\/|pub-|https?:|requestId/);
      assert.equal(err.cause, undefined);
      return true;
    });
  }
  for (const [action, payload, expected, status = 403] of [
    [listAds, rpc("SERVICE_DISABLED"), /Activează Google Ads API/],
    [listSense, rpc("SERVICE_DISABLED"), /Activează AdSense Management API/],
    [listSense, legacy("accessNotConfigured"), /Activează AdSense Management API/],
    [listAds, rpc("ACCESS_TOKEN_SCOPE_INSUFFICIENT"), /permisiunea Google Ads/],
    [listSense, rpc("ACCESS_TOKEN_SCOPE_INSUFFICIENT"), /citire AdSense/],
    [sense, legacy("insufficientPermissions"), /citire AdSense/],
    [sense, legacy("userRateLimitExceeded"), /Limita Google AdSense/],
    [sense, rpc("ACCOUNT_NOT_FOUND"), /niciun cont de editor/],
    [listSense, rpc("UNKNOWN"), /contul de editor.*rapoartele AdSense/],
    [listSense, rpc("ORG_RESTRICTION_VIOLATION"), /administratorului organizației/],
    [listAds, adsFailure("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"), /Explorer.*producție/],
    [ads, [adsFailure("MISSING_TOS")], /acceptă termenii/],
    [ads, [adsFailure("PROJECT_DISABLED")], /nivelul de acces aprobat/],
    [ads, [adsFailure("CLOUD_PROJECT_NOT_UNDER_ORGANIZATION")], /organizații Google Cloud/],
    [ads, [adsFailure("INCOMPLETE_SIGNUP")], /înscrierea/],
    [ads, [adsFailure("USER_PERMISSION_DENIED")], /rolul de citire/],
    [ads, [adsFailure("CUSTOMER_NOT_ENABLED")], /inactiv sau suspendat/],
    [ads, [adsFailure("INVALID_LOGIN_CUSTOMER_ID_SERVING_CUSTOMER_ID_COMBINATION")], /manager Google Ads/],
    [ads, [adsFailure("CANNOT_BE_EXECUTED_BY_MANAGER_ACCOUNT", "requestError")], /alege un cont client/, 400],
    [ads, [adsFailure("UNSUPPORTED_VERSION", "requestError")], /actualizeze versiunea/, 400],
    [listAds, adsFailure("NOT_ADS_USER", "authenticationError"), /niciun cont Google Ads/, 401],
    [ads, adsFailure("TWO_STEP_VERIFICATION_NOT_ENROLLED", "authenticationError"), /verificarea în doi pași/, 401],
    [ads, adsFailure("OAUTH_TOKEN_REVOKED", "authenticationError"), /Reconectează Google Ads/],
    [listSense, { error: "invalid_grant", error_description: privateValue }, /Reconectează Google AdSense/, 400],
    [ads, rpc("RATE_LIMIT_EXCEEDED"), /Limita Google Ads/],
    [ads, { error: { message: privateValue } }, /Google Ads a refuzat accesul/],
    [ads, { error: { message: privateValue } }, /versiunea Google Ads API/, 404],
    [listSense, { error: { message: privateValue } }, /Reconectează Google AdSense/, 401],
    [ads, [{ results: [campaign("77", {})] }, adsFailure("USER_PERMISSION_DENIED")], /rolul de citire/, 200],
    [listSense, { accounts: [] }, /niciun cont de editor/, 200],
    [listAds, { resourceNames: [] }, /niciun cont Google Ads/, 200],
  ]) {
    replies.push(Response.json(payload, { status }));
    await rejects(action, expected);
  }
  replies.push({ accounts: [{ name: "accounts/pub-123" }] }, { sites: [] });
  await rejects(listSense, /secțiunea „Site-uri”/);
  replies.push({ resourceNames: ["customers/11", "customers/22", "customers/33"] },
    ...["USER_PERMISSION_DENIED", "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION", "CUSTOMER_NOT_ENABLED"]
      .map(code => Response.json([adsFailure(code)], { status: 403 })));
  await rejects(listAds, /Explorer/);
  replies.push(new Response(privateValue, { status: 403 }));
  await rejects(listSense, /Google AdSense a refuzat accesul/);
}

(async () => {
  await testAds();
  await testSense();
  await testGoogleErrors();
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
  console.log("OK – Google Ads accounts, spend, AdSense isolation, RPC and stream errors, project access, publisher permissions and token privacy.");
})().catch(error => { console.error(error); process.exitCode = 1; });
