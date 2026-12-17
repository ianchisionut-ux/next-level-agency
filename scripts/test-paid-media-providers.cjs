"use strict";
// No network, app credentials or real ad accounts are used.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

const requests = [];
const replies = [];
const token = "test-token";
const env = { TIKTOK_ADS_APP_ID: "778", TIKTOK_ADS_APP_SECRET: "test-secret" };
async function mockFetch(url, options) {
  requests.push({ url: new URL(url), options });
  const reply = replies.shift();
  if (reply instanceof Error) throw reply;
  return reply instanceof Response ? reply : Response.json(reply);
}

function load(moduleName, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(`lib/paid-media/${moduleName}.ts`, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", "fetch", "process", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  }, mockFetch, { env });
  return result;
}

const shared = load("types");
const deps = { "./types": shared, "server-only": {} };
const { listMetaAccounts, getMetaReport } = load("meta", deps);
const { listTikTokAccounts, getTikTokReport } = load("tiktok", deps);
const id = "7777777777777777777";
const from = "2026-11-18";
const until = "2026-12-17";
const account = { id, name: "Client", currency: "RON" };
const metrics = { campaign_name: "Campanie", impressions: "430", clicks: "0", spend: "125.03" };
const expected = { name: "Campanie", impressions: 430, clicks: 0, spend: 125.03 };
const meta = () => getMetaReport(token, id, from, until);
const tt = () => getTikTokReport(token, id, from, until);
const graphRow = { ...metrics, account_id: id, campaign_id: "88" };
const paging = { next: "https://example.invalid/?access_token=secret", cursors: { after: "opaque+" } };
function ttPage(page, total, campaignId) {
  return { code: 0, data: {
    list: campaignId ? [{ dimensions: { campaign_id: campaignId }, metrics }] : [],
    page_info: { page, total_page: total, total_number: total },
  } };
}

(async () => {
  replies.push(
    { data: [], paging },
    { data: [{ account_id: id, currency: "RON", name: "Client" }] },
    { data: [graphRow], paging },
    { data: [{ ...graphRow, campaign_id: "99" }] },
  );
  assert.deepEqual(await listMetaAccounts(token), [account]);
  assert.deepEqual(await meta(), [{ ...expected, id: "88" }, { ...expected, id: "99" }]);
  assert.equal(requests[1].url.searchParams.get("after"), "opaque+");
  for (const { url } of requests.slice(2)) {
    assert.equal(url.pathname, `/v25.0/act_${id}/insights`);
    assert.equal(url.searchParams.get("level"), "campaign");
    assert.deepEqual(JSON.parse(url.searchParams.get("time_range")), { since: from, until });
  }
  const details = { code: 0, data: { list: [{ advertiser_id: id, name: "Client", currency: "RON" }] } };
  replies.push({ code: 0, data: { list: [{ advertiser_id: id }] } }, details, details);
  assert.deepEqual(await listTikTokAccounts(token), [account]);
  assert.deepEqual(await listTikTokAccounts(token, [id, id]), [account]);
  assert.equal(requests[4].url.pathname, "/open_api/v1.3/oauth2/advertiser/get/");
  assert.equal(requests[4].url.searchParams.get("app_id"), env.TIKTOK_ADS_APP_ID);
  assert.equal(requests[4].url.searchParams.get("secret"), env.TIKTOK_ADS_APP_SECRET);
  for (const { url } of requests.slice(5)) {
    assert.equal(url.pathname, "/open_api/v1.3/advertiser/info/");
    assert.deepEqual(JSON.parse(url.searchParams.get("advertiser_ids")), [id]);
  }
  replies.push(ttPage(1, 2, "88"), ttPage(2, 2, "99"));
  assert.deepEqual(await tt(), [{ ...expected, id: "88" }, { ...expected, id: "99" }]);
  for (const [i, { url }] of requests.slice(7).entries()) {
    assert.equal(url.pathname, "/open_api/v1.3/report/integrated/get/");
    assert.equal(url.searchParams.get("advertiser_id"), id);
    assert.equal(url.searchParams.get("start_date"), from);
    assert.equal(url.searchParams.get("end_date"), until);
    assert.equal(url.searchParams.get("data_level"), "AUCTION_CAMPAIGN");
    assert.deepEqual(JSON.parse(url.searchParams.get("dimensions")), ["campaign_id"]);
    assert.match(url.searchParams.get("filtering"), /STATUS_ALL/);
    assert.equal(url.searchParams.get("page"), String(i + 1));
  }
  replies.push({ data: [] }, ttPage(1, 0));
  assert.deepEqual(await meta(), []);
  assert.deepEqual(await tt(), []);

  // Invalid requests must never make it to the network.
  const before = requests.length;
  for (const report of [getMetaReport, getTikTokReport]) {
    await assert.rejects(report(token, "../other", from, until), shared.AdProviderError);
    await assert.rejects(report(token, id, until, from), shared.AdProviderError);
    await assert.rejects(report(token, id, "2026-02-31", until), shared.AdProviderError);
  }
  assert.equal(requests.length, before);
  // Never sum incomplete, duplicate, malformed or cross-account data.
  replies.push({ data: [], paging }, { data: [], paging });
  await assert.rejects(meta(), /incomplete/);
  replies.push({ data: [{ ...graphRow, account_id: "9" }] }, { data: [{ ...graphRow, spend: null }] });
  await assert.rejects(meta(), /incomplete/);
  await assert.rejects(meta(), /incomplete/);
  replies.push(details);
  await assert.rejects(listTikTokAccounts(token, ["9"]), /incomplete/);
  replies.push(ttPage(1, 2, "20"), ttPage(2, 2, "20"));
  await assert.rejects(tt(), /incomplete/);
  replies.push(Response.json(ttPage(1, 1, "20"), { headers: { "x-tt-ads-throttle": "1" } }));
  await assert.rejects(tt(), /incomplete/);
  replies.push({ code: 40001, message: token }, { error: { code: 190, message: token } }, new Error(token));
  for (const report of [tt, meta, tt]) {
    await assert.rejects(report(), error => error instanceof shared.AdProviderError && !error.message.includes(token));
  }
  assert.equal(replies.length, 0);
  for (const { url, options } of requests) {
    assert.equal(options.method, "GET");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(url.protocol, "https:");
    assert.equal(url.href.includes(token), false);
    if (!url.pathname.endsWith("/oauth2/advertiser/get/")) assert.equal(url.searchParams.has("secret"), false);
    if (url.host === "graph.facebook.com") assert.equal(options.headers.Authorization, "Bearer " + token);
    else {
      assert.equal(url.host, "business-api.tiktok.com");
      assert.equal(options.headers["Access-Token"], token);
    }
  }
  console.log("OK – Meta & TikTok read-only accounts, reporting, paging, validation and error isolation.");
})().catch(error => { console.error(error); process.exitCode = 1; });
