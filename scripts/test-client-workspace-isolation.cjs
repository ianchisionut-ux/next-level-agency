const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { Prisma } = require("@prisma/client");

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return result;
}

// The same operator owns both clients: membership alone must not authorize stale tabs.
let active = "daily";
let role = "OWNER";
let signedIn = true;
const writes = [];
const queries = [];
const variantsPublished = [];
const now = new Date("2026-12-17T12:00:00Z");
const membership = workspaceId => ({
  userId: "operator", workspaceId, role, workspace: { id: workspaceId, name: workspaceId },
});
const post = workspaceId => ({
  id: `${workspaceId}-post`, workspaceId, campaignId: null, status: "DRAFT",
  title: workspaceId, scheduledAt: null, updatedAt: now, editorialApproval: null, manualDraft: null, variants: [],
});
const campaign = workspaceId => ({ id: `${workspaceId}-campaign`, workspaceId, name: workspaceId, posts: [] });
function scopedRecord(kind, where) {
  queries.push({ kind, where });
  const workspaceId = where.id.split("-")[0];
  if (!["daily", "agency"].includes(workspaceId) || where.workspaceId !== workspaceId) return null;
  return kind === "post" ? post(workspaceId) : campaign(workspaceId);
}
const prisma = {
  workspaceMember: {
    findUnique: ({ where }) => ["daily", "agency"].includes(where.userId_workspaceId.workspaceId)
      ? membership(where.userId_workspaceId.workspaceId) : null,
    findFirst: () => membership("agency"),
  },
  post: {
    findUnique: ({ where }) => scopedRecord("post", where),
    findUniqueOrThrow: ({ where }) => post(where.id.split("-")[0]),
    findMany: ({ where }) => { queries.push({ kind: "posts", where }); return [post(where.workspaceId)]; },
    create: ({ data }) => { writes.push({ kind: "post-create", data }); return { ...post(data.workspaceId), ...data }; },
    updateMany: query => { writes.push({ kind: "post-update", query }); return { count: 1 }; },
    delete: query => { writes.push({ kind: "post-delete", query }); return {}; },
  },
  postVariant: {
    findUnique: ({ where }) => {
      queries.push({ kind: "variant", where });
      const workspaceId = where.id.split("-")[0];
      if (where.post?.workspaceId !== workspaceId) return null;
      return { id: where.id, postId: `${workspaceId}-post`, status: "PENDING", post: { ...post(workspaceId), status: "SCHEDULED" } };
    },
    deleteMany: query => { writes.push({ kind: "variant-delete", query }); return {}; },
  },
  campaign: {
    findUnique: ({ where }) => scopedRecord("campaign", where),
    findMany: ({ where }) => [campaign(where.workspaceId)],
    create: ({ data }) => { writes.push({ kind: "campaign-create", data }); return { ...campaign(data.workspaceId), ...data }; },
    update: query => { writes.push({ kind: "campaign-update", query }); return campaign(query.where.workspaceId); },
    delete: query => { writes.push({ kind: "campaign-delete", query }); return {}; },
  },
  connectedAccount: { findMany: ({ where }) => [{ id: `${where.workspaceId}-account`, platform: "FACEBOOK" }] },
  postSentiment: { deleteMany: query => { writes.push({ kind: "sentiment-delete", query }); return {}; } },
  platformInsight: { deleteMany: query => { writes.push({ kind: "insight-delete", query }); return {}; } },
  $transaction: operation => Array.isArray(operation) ? Promise.all(operation) : operation(prisma),
};
const realSession = load("lib/session.ts", {
  "next/headers": { cookies: async () => ({ get: name => name === "signal_active_workspace" ? { value: active } : undefined }) },
  "@/lib/auth": { verifySessionToken: () => null, SESSION_COOKIE_NAME: "session" },
  "@/lib/prisma": { prisma },
});
const session = { ...realSession, getCurrentUser: async () => signedIn ? { userId: "operator" } : null };
const navigation = {
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: () => { throw new Error("REDIRECT"); },
};
const dependencies = {
  "next/server": { NextResponse: { json: Response.json } },
  "@prisma/client": { Prisma },
  "@/lib/prisma": { prisma },
  "@/lib/session": session,
  "@/lib/manual-draft": { parseManualDraft: () => null },
  "@/lib/editorial-approval": { canApprovePost: () => role === "OWNER", makeApproval: () => ({}), validDestination: () => true },
  "@/lib/editorial-format": { requiresReview: () => false, reviewFormatError: () => null },
  "@/lib/publish-orchestrator": {
    processScheduledVariants: id => { variantsPublished.push(id); },
    publishVariantNow: id => { variantsPublished.push(id); return { success: true }; },
  },
  "crypto": require("node:crypto"),
  "next/navigation": navigation,
  "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
  "@/app/components/posts/post-detail": { PostDetail: "PostDetail" },
};
const posts = load("app/api/posts/route.ts", dependencies);
const postDetail = load("app/api/posts/[id]/route.ts", dependencies);
const retry = load("app/api/posts/[id]/variants/[variantId]/retry/route.ts", dependencies);
const campaigns = load("app/api/campaigns/route.ts", dependencies);
const campaignDetail = load("app/api/campaigns/[id]/route.ts", dependencies);
const share = load("app/api/campaigns/[id]/share/route.ts", dependencies);
const postPage = load("app/dashboard/posts/[id]/page.tsx", dependencies).default;
const request = (workspaceId, body = {}) => ({
  url: `https://test.invalid/api?workspaceId=${workspaceId}`,
  json: async () => ({ workspaceId, ...body }),
});
const postParams = workspaceId => ({ params: Promise.resolve({ id: `${workspaceId}-post` }) });
const campaignParams = workspaceId => ({ params: Promise.resolve({ id: `${workspaceId}-campaign` }) });
const variantParams = workspaceId => ({ params: Promise.resolve({ id: `${workspaceId}-post`, variantId: `${workspaceId}-variant` }) });
const createPostBody = workspaceId => ({ variants: [{ accountId: `${workspaceId}-account`, platform: "FACEBOOK", content: workspaceId, mediaUrls: [] }] });

(async () => {
  assert.equal((await session.getActiveWorkspaceMember("operator", "daily")).workspaceId, "daily");
  assert.equal(await session.getActiveWorkspaceMember("operator", "agency"), null);
  active = "unavailable";
  assert.equal((await session.getActiveWorkspaceMember("operator")).workspaceId, "agency", "Invalid preferred workspace falls back to actual membership");
  active = "daily";

  for (const [current, other] of [["daily", "agency"], ["agency", "daily"]]) {
    active = current;
    const writesBefore = writes.length;
    assert.equal((await posts.GET(request(other))).status, 403);
    assert.equal((await posts.POST(request(other, createPostBody(other)))).status, 403);
    assert.equal((await campaigns.GET(request(other))).status, 403);
    assert.equal((await campaigns.POST(request(other, { name: "Stale campaign" }))).status, 403);
    for (const method of ["GET", "PATCH", "DELETE"]) {
      assert.equal((await postDetail[method](request(other), postParams(other))).status, 404, `${method} other-client post blocked`);
      assert.equal((await campaignDetail[method](request(other), campaignParams(other))).status, 404, `${method} other-client campaign blocked`);
    }
    assert.equal((await retry.POST(request(other), variantParams(other))).status, 404);
    for (const method of ["POST", "DELETE"]) {
      assert.equal((await share[method](request(other), campaignParams(other))).status, 404);
    }
    await assert.rejects(() => postPage(postParams(other)), /NOT_FOUND/);
    assert.equal(writes.length, writesBefore, "Denied stale tabs cannot write any data");
    assert.equal(variantsPublished.length, 0, "Denied stale tabs cannot trigger publishing");

    assert.equal((await posts.GET(request(current))).status, 200);
    assert.equal((await campaigns.GET(request(current))).status, 200);
    assert.equal((await postDetail.GET(request(current), postParams(current))).status, 200);
    assert.equal((await campaignDetail.GET(request(current), campaignParams(current))).status, 200);
    assert.equal((await postPage(postParams(current))).props.post.workspaceId, current);
    assert.equal((await posts.POST(request(current, createPostBody(current)))).status, 201);
    assert.equal((await campaigns.POST(request(current, { name: "Current campaign" }))).status, 201);
  }

  role = "VIEWER";
  const writesBefore = writes.length;
  assert.equal((await postDetail.GET(request(active), postParams(active))).status, 200);
  assert.equal((await campaignDetail.GET(request(active), campaignParams(active))).status, 200);
  assert.equal((await posts.POST(request(active, createPostBody(active)))).status, 403);
  assert.equal((await campaigns.POST(request(active, { name: "Viewer campaign" }))).status, 403);
  for (const method of ["PATCH", "DELETE"]) {
    assert.equal((await postDetail[method](request(active), postParams(active))).status, 403);
    assert.equal((await campaignDetail[method](request(active), campaignParams(active))).status, 403);
  }
  assert.equal((await retry.POST(request(active), variantParams(active))).status, 403);
  for (const method of ["POST", "DELETE"]) assert.equal((await share[method](request(active), campaignParams(active))).status, 403);
  assert.equal(writes.length, writesBefore);
  signedIn = false;
  assert.equal((await posts.GET(request(active))).status, 401);
  assert.equal((await campaigns.GET(request(active))).status, 401);
  console.log("Client workspace isolation passed for both-client owner, stale tabs, publishing and read-only members.");
})().catch(error => { console.error(error); process.exitCode = 1; });
