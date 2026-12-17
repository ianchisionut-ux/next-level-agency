const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
(async () => {
  const db = new PGlite();
  try {
    await db.exec('CREATE TABLE "Workspace" ("id" TEXT PRIMARY KEY);');
    const sql = readFileSync("prisma/google-marketing.sql", "utf8");
    await db.exec(sql); await db.exec(sql);
    await db.exec(`INSERT INTO "Workspace" VALUES ('daily'),('agency'); INSERT INTO "WorkspaceGoogleMarketingConnection" ("workspaceId") VALUES ('daily'),('agency');`);
    assert.deepEqual((await db.query('SELECT "revision", "scopes" FROM "WorkspaceGoogleMarketingConnection" WHERE "workspaceId" = $1', ["daily"])).rows, [{ revision: 0, scopes: [] }]);
    await assert.rejects(db.exec(`INSERT INTO "WorkspaceGoogleMarketingConnection" ("workspaceId") VALUES ('daily')`), /duplicate/);
    await assert.rejects(db.exec(`INSERT INTO "WorkspaceGoogleMarketingConnection" ("workspaceId") VALUES ('unrelated')`), /foreign key/);
    await db.exec(`DELETE FROM "Workspace" WHERE "id"='daily';`);
    assert.deepEqual((await db.query('SELECT "workspaceId" FROM "WorkspaceGoogleMarketingConnection"')).rows, [{ workspaceId: "agency" }]);
    console.log("Google marketing SQL: idempotent install, per-workspace key, defaults and cascading foreign key passed in isolated in-memory Postgres.");
  } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
