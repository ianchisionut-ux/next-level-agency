// Isolated route tests. Only the in-memory data below can be modified.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  });
  const out = {};
  new Function("exports", "require", outputText)(out, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return out;
}

let role = "OWNER";
let post;
const db = {
  workspaceMember: { findUnique: () => ({ role }) },
  post: {
    findUnique: () => structuredClone(post),
    findUniqueOrThrow: () => structuredClone(post),
    updateMany({ where, data }) {
      assert.equal(where.id, post.id);
      assert.equal(where.status, post.status);
      assert.deepEqual(where.updatedAt, post.updatedAt);
      Object.assign(post, data);
      return { count: 1 };
    },
  },
  postVariant: {
    findUnique: () => ({ ...post.variants[0], post, postId: post.id }),
    update({ where, data }) {
      assert.equal(where.postId, post.id);
      Object.assign(post.variants.find(v => v.id === where.id), data);
    },
  },
  $transaction: fn => fn(db),
};
const dependencies = {
  "next/server": { NextResponse: Response },
  "@/lib/session": { getCurrentUser: () => ({ userId: "editor" }) },
  "@/lib/prisma": { prisma: db },
  "@/lib/manual-draft": load("lib/manual-draft.ts", {}),
  "@/lib/publish-orchestrator": { publishVariantNow() { throw Error("No publishing permitted"); } },
};
const { PATCH } = load("app/api/posts/[id]/route.ts", dependencies);
const { POST } = load("app/api/posts/[id]/variants/[variantId]/retry/route.ts", dependencies);
const params = { params: Promise.resolve({ id: "p", variantId: "v" }) };
const change = body => PATCH({ json: () => body }, params);
const proposal = new Date(Date.now() + 86400000).toISOString();
const edit = { id: "v", content: "Text revizuit" };
const approve = () => ({ approveSchedule: true, scheduledAt: proposal, expectedUpdatedAt: post.updatedAt.toISOString() });

async function run() {
  post = {
    id: "p", workspaceId: "a", status: "DRAFT", updatedAt: new Date(1),
    scheduledAt: null, manualDraft: null,
    variants: [{
      id: "v", status: "PENDING", content: "Text", platform: "INSTAGRAM",
      account: { workspaceId: "a", platform: "INSTAGRAM", isActive: true },
      publishFormat: "POST", mediaUrls: ["https://example.com/image.jpg"],
    }],
  };
  assert.equal((await change({ scheduledAt: proposal, expectedStatus: "DRAFT" })).status, 200);
  assert.equal(post.status, "DRAFT");
  assert.equal(post.scheduledAt.toISOString(), proposal);
  assert.equal((await change({ variants: [edit] })).status, 200);
  assert.equal(post.variants[0].content, edit.content);
  assert.equal(post.status, "DRAFT");
  assert.equal((await POST({}, params)).status, 409);
  assert.equal((await change({ variants: [{ ...edit, id: "other-post" }] })).status, 400);
  assert.equal((await change({ ...approve(), expectedUpdatedAt: "stale" })).status, 409);
  assert.equal((await change({ ...approve(), variants: [edit] })).status, 409);
  assert.equal((await change({ ...approve(), scheduledAt: new Date(0).toISOString() })).status, 409);
  role = "VIEWER";
  assert.equal((await change(approve())).status, 403);
  assert.equal((await POST({}, params)).status, 403);
  role = "OWNER";
  const native = structuredClone(post);
  post.variants[0].publishFormat = "STORY";
  assert.equal((await change(approve())).status, 409);
  post.variants[0].publishFormat = "POST";
  post.variants[0].mediaUrls.push("https://example.com/2.jpg");
  assert.equal((await change(approve())).status, 409);
  post.variants = [];
  assert.equal((await change(approve())).status, 409);
  post.manualDraft = { platform: "LINKEDIN", content: "Text", mediaUrls: ["https://example.com/1.jpg"] };
  assert.equal((await change({ manualContent: "Revizuit" })).status, 200);
  assert.equal(post.manualDraft.content, "Revizuit");
  assert.equal((await change(approve())).status, 409);
  assert.equal(post.status, "DRAFT");
  post = native;
  assert.equal((await change(approve())).status, 200);
  assert.equal(post.status, "SCHEDULED");
  assert.equal((await change({ expectedStatus: "DRAFT", scheduledAt: proposal })).status, 409);
  console.log("Editorial draft review tests passed (no database or network).");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
