// Real handler and locking queries, in-memory PostgreSQL only. No provider, cron or network.
process.env.TZ = "UTC"; // Match Prisma's interpretation of timestamp(3) without time zone.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { Prisma } = require("@prisma/client");
const ts = require("typescript");
const env = { BLOB_STORE_ID: "store_Store" };

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", "fetch", "process", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  }, () => { throw Error("Unexpected network request"); }, { env });
  return result;
}

const db = new PGlite();
const expectedUpdatedAt = "2026-01-01T10:00:00.123Z";
const old = "https://example.test/old.jpg";
const upload = "https://store.public.blob.vercel-storage.com/post-edits/ws/new.jpg";
const variant = {
  accountId: "fb", platform: "FACEBOOK", content: "#Mâncare #local #local",
  contentTags: ["Rețete locale"], mediaUrls: [upload, old], publishFormat: "POST",
};
const story = { ...variant, accountId: "ig", platform: "INSTAGRAM", publishFormat: "STORY", mediaUrls: [old] };
const input = {
  mode: "edit", expectedUpdatedAt, workspaceId: "ws", title: "  Titlu  ", campaignId: "campaign",
  useSameContent: false, proposedAt: "2025-12-01T10:00:00.000Z", variants: [variant, story],
};
let role = "EDITOR", userId = "editor", writes, forceConflict;
const accounts = [
  ["fb", "FACEBOOK"], ["ig", "INSTAGRAM"], ["gb", "GOOGLE_BUSINESS"], ["tt", "TIKTOK"], ["off", "FACEBOOK"],
].map(([id, platform]) => ({ id, platform, externalId: id, isActive: id !== "off" }));
const session = {
  getCurrentUser: async () => userId && { userId },
  getActiveWorkspaceMember: async (id, workspaceId) =>
    id === userId && workspaceId === "ws" ? { workspaceId, role } : null,
};
const prisma = {
  $transaction: fn => db.transaction(async connection => {
    const calls = [];
    const result = await fn({
      $queryRaw: async statement => {
        assert.match(statement.text, /FOR UPDATE/);
        const { rows } = await connection.query(statement.text, statement.values);
        return rows;
      },
      connectedAccount: { findMany: async ({ where }) => {
        assert.equal(where.workspaceId, "ws");
        return accounts.filter(a => where.id.in.includes(a.id));
      } },
      campaign: { findUnique: async ({ where }) =>
        where.workspaceId === "ws" && where.id === "campaign" ? { id: where.id } : null },
      post: {
        create: async args => { calls.push(["copy", args]); return { id: "copy-id" }; },
        updateMany: async args => { calls.push(["update", args]); return { count: forceConflict === "parent" ? 0 : 1 }; },
      },
      postVariant: {
        update: async args => calls.push(["retain", args]),
        create: async args => calls.push(["add", args]),
        deleteMany: async args => { calls.push(["remove", args]); return { count: forceConflict === "child" ? 0 : args.where.id.in.length }; },
      },
    });
    writes.push(...calls);
    return result;
  }),
};
const { POST } = load("app/api/posts/[id]/edit/route.ts", {
  "next/server": require("next/server"), "@prisma/client": { Prisma },
  "@/lib/prisma": { prisma }, "@/lib/session": session,
  "@/lib/editorial-format": load("lib/editorial-format.ts"), "@/lib/platform-meta": load("lib/platform-meta.ts"),
});

async function submit(patch, expectedStatus, id = "post") {
  writes = [];
  const req = new Request("https://example.test/", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...input, ...patch }),
  });
  const response = await POST(req, { params: Promise.resolve({ id }) });
  const json = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify({ patch, expectedStatus, actual: response.status, json }));
  if (!response.ok) {
    assert.deepEqual(writes, [], "Rejected operation must roll back");
    assert.deepEqual(Object.keys(json), ["error"]);
    assert.ok(json.error);
  } else {
    assert.deepEqual(json, { id: patch.mode === "copy" ? "copy-id" : id });
  }
}

function clean(v) {
  assert.deepEqual([v.status, v.externalPostId, v.publishedAt, v.errorLog, v.scheduledAt, v.retryCount],
    ["PENDING", null, null, null, null, 0]);
}

async function main() {
  await db.exec(`
    CREATE TABLE "Workspace" (id text, "editorialApproverId" text);
    CREATE TABLE "WorkspaceMember" ("workspaceId" text, "userId" text, role text);
    CREATE TABLE "Post" (id text, "workspaceId" text, status text, "updatedAt" timestamp(3), "manualDraft" jsonb);
    CREATE TABLE "PostVariant" (id text, "postId" text, "accountId" text, platform text, status text, "mediaUrls" text[], "publishedAt" timestamp, "externalPostId" text);
    CREATE TABLE "PlatformInsight" ("variantId" text);
    CREATE TABLE "PostSentiment" ("variantId" text);
    INSERT INTO "Workspace" VALUES ('ws','owner');
    INSERT INTO "WorkspaceMember" VALUES ('ws','editor','EDITOR'),('ws','owner','OWNER'),('ws','other','OWNER');
    INSERT INTO "Post" VALUES ('post','ws','DRAFT','2026-01-01 10:00:00.123',NULL),('foreign','outside','DRAFT',now(),NULL);
    INSERT INTO "PostVariant" VALUES
      ('retain','post','fb','FACEBOOK','PENDING',ARRAY['https://example.test/old.jpg'],NULL,NULL),
      ('remove','post','gb','GOOGLE_BUSINESS','PENDING','{}',NULL,NULL);
  `);
  userId = null;
  await submit({}, 401);
  userId = "editor"; role = "VIEWER";
  await submit({}, 403);
  role = "EDITOR";
  await submit({ workspaceId: "outside" }, 403);
  await submit({}, 404, "foreign");
  await submit({ campaignId: "outside" }, 400);
  for (const mode of ["copy", "edit"]) await submit({ mode, expectedUpdatedAt: "2026-01-01T10:00:00.122Z" }, 409);
  for (const patch of [{ mode: "publish" }, { proposedAt: "2026-02-31T12:00:00Z" }, { title: "x".repeat(201) },
    { variants: [] }, { variants: [variant, variant] }, { variants: [null] }]) await submit(patch, 400);
  for (const patch of [{ platform: "LINKEDIN" }, { publishFormat: "OTHER" }, { publishFormat: "REEL" },
    { publishFormat: "STORY" }, { mediaUrls: [upload, upload + ".png"] }, { contentTags: [42] },
    { ...story, mediaUrls: [] }, { accountId: "tt", platform: "TIKTOK", mediaUrls: [upload + ".mp4"] },
    { accountId: "gb", platform: "GOOGLE_BUSINESS", mediaUrls: [upload + ".mp4"] }]) {
    await submit({ variants: [{ ...variant, ...patch }] }, 400);
  }
  for (const accountId of ["outside", "ig", "off"]) await submit({ variants: [{ ...variant, accountId }] }, 403);
  for (const url of ["https://example.test/other.jpg", upload.replace("/ws/", "/other/"),
    upload.replace("store.", "other."), upload.replace("new", "%2Foutside"), upload + "?x=1"]) {
    await submit({ variants: [{ ...variant, mediaUrls: [url] }] }, 403);
  }

  await submit({ status: "SCHEDULED", approveSchedule: true, scheduledAt: input.proposedAt,
    variants: [{ ...variant, status: "PUBLISHED", hashtags: ["fake"], scheduledAt: input.proposedAt }, story] }, 200);
  assert.deepEqual(writes.map(([action]) => action), ["update", "retain", "add", "remove"]);
  const [parent, keep, add, remove] = writes.map(([, args]) => args);
  assert.deepEqual(parent.where, { id: "post", workspaceId: "ws", status: "DRAFT", updatedAt: new Date(expectedUpdatedAt) });
  assert.equal(parent.data.status, "DRAFT");
  assert.equal(parent.data.title, "Titlu");
  assert.equal(parent.data.editorialApproval, Prisma.DbNull);
  assert.equal(parent.data.scheduledAt.toISOString(), input.proposedAt);
  assert.ok(parent.data.updatedAt > parent.where.updatedAt);
  assert.deepEqual(keep.where, { id: "retain", postId: "post", status: "PENDING" });
  clean(keep.data); clean(add.data);
  assert.deepEqual(keep.data.mediaUrls, [upload, old]);
  assert.deepEqual(keep.data.hashtags, ["Mâncare", "local"]);
  assert.deepEqual(add.data.hashtags, []);
  assert.equal(add.data.postId, "post");
  assert.deepEqual(remove.where, { postId: "post", id: { in: ["remove"] }, status: "PENDING" });
  for (forceConflict of ["parent", "child"]) await submit({}, 409);
  forceConflict = null;
  delete env.BLOB_STORE_ID;
  await submit({}, 403);
  env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_Store_example";

  await db.exec(`UPDATE "Post" SET status='SCHEDULED'`);
  await submit({ confirmUnschedule: true }, 403);
  await submit({ mode: "copy" }, 201);
  role = "OWNER"; userId = "other";
  await submit({ confirmUnschedule: true }, 403);
  userId = "owner";
  await submit({ confirmUnschedule: "true" }, 409);
  await submit({ confirmUnschedule: true, proposedAt: null, campaignId: null }, 200);
  assert.equal(writes[0][1].data.status, "DRAFT");
  assert.equal(writes[0][1].data.scheduledAt, null);
  assert.equal(writes[0][1].data.editorialApproval, Prisma.DbNull);
  assert.deepEqual(writes.map(([action]) => action), ["update", "add", "add", "remove"]);
  assert.deepEqual(writes.at(-1)[1].where.id.in, ["remove", "retain"], "Retire all IDs a pending manual publish could claim");
  for (const table of ["PlatformInsight", "PostSentiment"]) {
    await db.exec(`INSERT INTO "${table}" VALUES ('retain')`);
    await submit({ confirmUnschedule: true }, 409);
    await submit({ mode: "copy" }, 201);
    await db.exec(`DELETE FROM "${table}"`);
  }
  await db.exec(`UPDATE "PostVariant" SET status='PUBLISHING'`);
  await submit({ confirmUnschedule: true }, 409);
  await submit({ mode: "copy" }, 409);
  await db.exec(`UPDATE "PostVariant" SET status='PENDING', "externalPostId"='delivered'`);
  await submit({ confirmUnschedule: true }, 409);
  await db.exec(`UPDATE "Post" SET status='PUBLISHING'`);
  await submit({ mode: "copy" }, 409);
  await db.exec(`UPDATE "Post" SET status='PUBLISHED'; UPDATE "PostVariant" SET status='PUBLISHED', "publishedAt"=now()`);
  await submit({}, 409);
  const settings = { privacyLevel: "SELF_ONLY", allowComment: false, allowDuet: false, allowStitch: false,
    commercialDisclosure: false, brandContentToggle: false, brandOrganicToggle: false, isAigc: true };
  await submit({ mode: "copy", variants: [{ ...variant, accountId: "tt", platform: "TIKTOK",
    mediaUrls: [upload.replace(".jpg", ".mov")], platformSettings: { ...settings, extra: "irrelevant" } }] }, 201);
  assert.deepEqual(writes.map(([action]) => action), ["copy"]);
  const copy = writes[0][1].data;
  assert.equal(copy.status, "DRAFT");
  assert.equal(copy.editorialApproval, Prisma.DbNull);
  assert.equal(copy.workspaceId, "ws");
  assert.deepEqual(copy.variants.create[0].platformSettings, settings);
  clean(copy.variants.create[0]);
  await db.exec(`UPDATE "Post" SET status='FAILED'`);
  await submit({ mode: "copy" }, 201);
  await db.exec(`UPDATE "Post" SET status='DRAFT', "manualDraft"='{}'`);
  await submit({ mode: "copy" }, 409);
  console.log("Full post edit/copy checks passed (in-memory, no publication).");
}

main().finally(() => db.close()).catch(error => { console.error(error); process.exitCode = 1; });
