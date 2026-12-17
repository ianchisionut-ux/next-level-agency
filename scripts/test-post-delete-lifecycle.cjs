"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { Prisma } = require("@prisma/client");

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return result;
}

const now = new Date("2026-12-17T12:00:00Z");
let stored, variants, events, beforePostLock, beforeVariantLock, loseCas;
let active = "daily", role = "OWNER";

function reset(status = "SCHEDULED", variantStatus = "PENDING") {
  stored = { id: "daily-post", workspaceId: "daily", status, updatedAt: now };
  variants = [{ id: "daily-variant", postId: "daily-post", status: variantStatus }];
  events = [];
  beforePostLock = beforeVariantLock = null;
  loseCas = false;
  active = "daily";
  role = "OWNER";
}

const tx = {
  $queryRaw: async query => {
    const sql = query.strings.join("?");
    assert.match(sql, /FOR UPDATE/, "Deletion must lock the publication claims");
    if (sql.includes('FROM "PostVariant"')) {
      events.push("lock-variants");
      assert.deepEqual(query.values, ["daily-post"]);
      assert.match(sql, /ORDER BY "id"/, "Variant lock order must be stable");
      beforeVariantLock?.();
      return variants.map(variant => ({ status: variant.status }));
    }
    events.push("lock-post");
    assert.deepEqual(query.values, ["daily-post", "daily"], "Post row lock is scoped to the authorized workspace");
    beforePostLock?.();
    return stored ? [{ status: stored.status, updatedAt: stored.updatedAt }] : [];
  },
  post: {
    updateMany: async ({ where, data }) => {
      events.push("cancel");
      assert.deepEqual(where, { id: "daily-post", workspaceId: "daily", status: stored.status, updatedAt: now });
      if (loseCas) return { count: 0 };
      assert.equal(data.status, "DRAFT");
      assert.equal(data.scheduledAt, null);
      assert.equal(data.editorialApproval, Prisma.DbNull);
      stored = { ...stored, ...data };
      // The scheduler's previously-read SCHEDULED revision and a manual retry's
      // parent-status predicate must both be ineligible before child deletion.
      assert.notEqual(stored.status, "SCHEDULED");
      assert.equal(stored.status, "DRAFT");
      return { count: 1 };
    },
    delete: async ({ where }) => {
      events.push("delete-post");
      assert.deepEqual(where, { id: "daily-post", workspaceId: "daily" });
      stored = null;
      return {};
    },
  },
  postSentiment: { deleteMany: async () => { events.push("delete-sentiments"); return {}; } },
  platformInsight: { deleteMany: async () => { events.push("delete-insights"); return {}; } },
  postVariant: { deleteMany: async () => { events.push("delete-variants"); variants = []; return {}; } },
};
const prisma = {
  ...tx,
  post: {
    ...tx.post,
    findUnique: async ({ where }) => stored && where.id === stored.id && where.workspaceId === stored.workspaceId
      ? { ...stored, variants: variants.map(variant => ({ ...variant })) } : null,
  },
  $transaction: operation => operation(tx),
};

const route = load("app/api/posts/[id]/route.ts", {
  "next/server": { NextResponse: { json: Response.json } },
  "@prisma/client": { Prisma },
  "@/lib/prisma": { prisma },
  "@/lib/session": {
    getCurrentUser: async () => ({ userId: "operator" }),
    getActiveWorkspaceMember: async () => ({ workspaceId: active, role }),
  },
  "@/lib/manual-draft": { parseManualDraft: () => null },
  "@/lib/editorial-approval": {},
  "@/lib/editorial-format": {},
});
const deletePost = () => route.DELETE({}, { params: Promise.resolve({ id: "daily-post" }) });

async function checkManualCompletionRace() {
  let postExists = true, dispatches = 0, recomputes = 0;
  const target = {
    id: "manual-variant", postId: "manual-post", status: "FAILED", retryCount: 1,
    publishedAt: null, externalPostId: null, platform: "FACEBOOK", publishFormat: "POST",
    content: "Reviewed caption", mediaUrls: [],
    account: { isActive: true, workspaceId: "daily", platform: "FACEBOOK", externalId: "daily-page" },
  };
  target.post = { id: target.postId, workspaceId: "daily", status: "FAILED", manualDraft: null, editorialApproval: null, campaignId: null, variants: [target] };
  const worker = load("lib/publish-orchestrator.ts", {
    "@/lib/prisma": { prisma: {
      postVariant: {
        findUniqueOrThrow: async () => target,
        updateMany: async () => ({ count: 1 }),
        update: async () => ({}),
        findMany: async () => {
          const completed = [{ ...target, status: "PUBLISHED" }];
          // Deletion wins after the worker reads the final delivery state.
          postExists = false;
          return completed;
        },
      },
      post: {
        update: async () => { throw new Error("Deleted history must not cause a missing-record exception"); },
        updateMany: async ({ where, data }) => {
          assert.equal(where.id, "manual-post");
          assert.equal(data.status, "PUBLISHED");
          recomputes++;
          return { count: postExists ? 1 : 0 };
        },
      },
    } },
    "@/lib/token-refresh": { ensureFreshToken: async () => "test-token" },
    "@/lib/publishers/meta": { publishToFacebook: async () => { dispatches++; return { success: true, externalPostId: "external-post" }; } },
    "@/lib/publishers/tiktok": {},
    "@/lib/publishers/google-business": {},
    "@prisma/client": { Prisma },
    "@/lib/editorial-format": { requiresReview: () => false },
    "@/lib/editorial-approval": {},
  });
  assert.equal((await worker.publishVariantNow(target.id)).success, true);
  assert.equal(dispatches, 1);
  assert.equal(recomputes, 1);
  assert.equal(postExists, false);
}

(async () => {
  reset();
  active = "agency";
  assert.equal((await deletePost()).status, 404);
  assert.deepEqual(events, []);
  reset();
  role = "VIEWER";
  assert.equal((await deletePost()).status, 403);
  assert.deepEqual(events, []);

  reset();
  beforePostLock = () => { stored.status = "PUBLISHING"; };
  assert.equal((await deletePost()).status, 409, "An automatic worker claiming after the initial read must win safely");
  assert.deepEqual(events, ["lock-post"]);

  reset();
  beforeVariantLock = () => { variants[0].status = "PUBLISHING"; };
  assert.equal((await deletePost()).status, 409, "An in-flight manual variant must remain intact");
  assert.deepEqual(events, ["lock-post", "lock-variants"]);

  reset();
  beforePostLock = () => { stored.updatedAt = new Date(now.getTime() + 1); };
  assert.equal((await deletePost()).status, 409);
  assert.deepEqual(events, ["lock-post"]);

  reset();
  beforePostLock = () => { stored = null; };
  assert.equal((await deletePost()).status, 404);
  assert.deepEqual(events, ["lock-post"]);

  reset();
  loseCas = true;
  assert.equal((await deletePost()).status, 409);
  assert.deepEqual(events, ["lock-post", "lock-variants", "cancel"]);

  reset();
  assert.equal((await deletePost()).status, 200);
  assert.deepEqual(events, ["lock-post", "lock-variants", "cancel", "delete-sentiments", "delete-insights", "delete-variants", "delete-post"]);
  assert.equal(stored, null);

  reset("PUBLISHED", "PUBLISHED");
  // Published local history may still be deleted with the same revision check.
  assert.equal((await deletePost()).status, 200);
  assert.equal(stored, null);

  await checkManualCompletionRace();
  console.log("Post deletion lifecycle passed: workspace/read-only checks, worker claims, revision conflicts, cancellation before deletion and manual completion race.");
})().catch(error => { console.error(error); process.exitCode = 1; });
