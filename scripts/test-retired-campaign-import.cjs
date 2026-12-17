"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "import-campaign-bundle.cjs"), "utf8");

async function check(requestedBatch) {
  let dependencyLoads = 0;
  const module = { exports: {} };
  const sandbox = {
    module,
    process: { env: requestedBatch === undefined ? {} : { SIGNAL_CAMPAIGN_IMPORT: requestedBatch } },
    require: () => { dependencyLoads++; throw new Error("A retired import must not load dependencies"); },
  };
  vm.runInNewContext(source, sandbox, { filename: "import-campaign-bundle.cjs" });
  if (requestedBatch) {
    await assert.rejects(module.exports.main(), /Campaign import retired.*must not be replayed/);
  } else {
    await module.exports.main();
  }
  assert.equal(dependencyLoads, 0, "No storage, archived bundle or database dependency may be loaded");
}

(async () => {
  await check(undefined);
  await check("");
  await check("2026-12-17");
  await check("another-batch");
  console.log("Retired campaign import passed: ordinary builds are inert and all explicit replays stop before side effects.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
