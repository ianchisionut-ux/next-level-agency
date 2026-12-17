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
  workspace: { findUnique: () => ({ editorialApproverId: "editor" }) },
  post: {
    findUnique: () => structuredClone(post),
    findUniqueOrThrow: () => structuredClone(post),
    findMany: ({ where }) => post.status === where.status && post.scheduledAt <= where.scheduledAt.lte ? [structuredClone(post)] : [],
    updateMany({ where, data }) {
      assert.equal(where.id, post.id);
      if (where.status !== undefined && where.status !== post.status) return { count: 0 };
      if (where.updatedAt) assert.deepEqual(where.updatedAt, post.updatedAt);
      Object.assign(post, data);
      return { count: 1 };
    },
    update({data}) { Object.assign(post,data); },
  },
  postVariant: {
    findUnique: () => ({ ...post.variants[0], post, postId: post.id }),
    findMany: () => post.variants,
    updateMany({where,data}) {
      const selected=post.variants.filter(v=>v.status===where.status && (!where.id || v.id===where.id));
      for (const v of selected) Object.assign(v,data);
      return {count:selected.length};
    },
    update({ where, data }) {
      if (where.postId) assert.equal(where.postId, post.id);
      if(data.retryCount?.increment) data.retryCount=post.variants.find(v=>v.id===where.id).retryCount+1;
      Object.assign(post.variants.find(v => v.id === where.id), data);
    },
  },
  $transaction: fn => fn(db),
};
const dependencies = {
  "node:crypto": require("node:crypto"),
  "@prisma/client": { Prisma: { DbNull: null } },
  "next/server": { NextResponse: Response },
  "@/lib/session": {
    getCurrentUser: () => ({ userId: "editor" }),
    getActiveWorkspaceMember: (_userId, expectedWorkspaceId) => expectedWorkspaceId && expectedWorkspaceId !== "a"
      ? null : { role, workspaceId: "a", workspace: { id: "a" } },
  },
  "@/lib/prisma": { prisma: db },
  "@/lib/manual-draft": load("lib/manual-draft.ts", {}),
  "@/lib/publish-orchestrator": { publishVariantNow() { throw Error("No publishing permitted"); } },
};
dependencies["@/lib/editorial-format"] = load("lib/editorial-format.ts", dependencies);
dependencies["@/lib/editorial-approval"] = load("lib/editorial-approval.ts", dependencies);
const sent = [];
let response = {success:true, externalPostId:"published"};
const worker = load("lib/publish-orchestrator.ts", {
  ...dependencies,
  "@/lib/token-refresh": { ensureFreshToken: () => "fake" },
  "@/lib/publishers/meta": { publishToInstagram: input => {sent.push(input);return response;} },
  "@/lib/publishers/tiktok": {}, "@/lib/publishers/google-business": {},
});
const { PATCH } = load("app/api/posts/[id]/route.ts", dependencies);
const { POST } = load("app/api/posts/[id]/variants/[variantId]/retry/route.ts", dependencies);
const params = { params: Promise.resolve({ id: "p", variantId: "v" }) };
const change = body => PATCH({ json: () => body }, params);
const proposal = new Date(Date.now() + 86400000).toISOString();
const edit = { id: "v", content: "Text revizuit" };
const approve = () => ({ approveSchedule: true, scheduledAt: proposal, expectedUpdatedAt: post.updatedAt.toISOString() });

async function checkComposerAPI() {
  let created;
  let directRuns = 0;
  const { POST: create } = load("app/api/posts/route.ts", {
    ...dependencies,
    "@/lib/publish-orchestrator": { processScheduledVariants() { directRuns++; } },
    "@/lib/prisma": { prisma: {
      ...db,
      campaign: { findUnique: () => ({ workspaceId: "a" }) },
      connectedAccount: { findMany: () => [{ id: "ig", platform: "INSTAGRAM" }] },
      post: {
        create({data}) { created = {id:"new",...data}; return created; },
        findUnique: () => created,
      },
    } },
  });
  const past = new Date(1).toISOString();
  const one = "https://example.com/image.jpg";
  const variant = {accountId:"ig", platform:"INSTAGRAM", content:"notes", scheduledAt:past};
  const request = body => create({ json: () => ({ workspaceId:"a", scheduledAt:past, ...body }) });
  for (const body of [
    { variants: [{ ...variant, publishFormat:"STORY", mediaUrls:[one] }] },
    { variants: [{ ...variant, mediaUrls:[one,"https://example.com/2.jpg"] }], proposedAt:proposal },
    { variants: [{ ...variant, mediaUrls:[one] }], campaignId:"campaign" },
  ]) {
    assert.equal((await request(body)).status,201);
    assert.equal(created.status,"DRAFT");
    assert.equal(created.scheduledAt.toISOString(),body.proposedAt || past);
    assert.equal(created.variants.create[0].scheduledAt,null);
  }
  assert.equal((await request({variants:[{...variant,platform:"TIKTOK",mediaUrls:[one]}]})).status,403);
  assert.equal((await request({variants:[{...variant,mediaUrls:[one,"https://example.com/2.mp4?name=.jpg"]}]})).status,400);
  assert.equal(directRuns,0);
}

async function run() {
  await checkComposerAPI();
  post = {
    id: "p", workspaceId: "a", status: "DRAFT", updatedAt: new Date(1),
    scheduledAt: null, manualDraft: null, editorialApproval: null, campaignId: "c",
    variants: [{
      id: "v", postId:"p", accountId:"ig", scheduledAt:null, retryCount:0, status: "PENDING", content: "Text", platform: "INSTAGRAM",
      account: { externalId:"ig-page", workspaceId: "a", platform: "INSTAGRAM", isActive: true },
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
  role = "EDITOR";
  assert.equal((await change(approve())).status, 403);
  role = "OWNER";
  const { canApprovePost }=dependencies["@/lib/editorial-approval"];
  assert.equal(await canApprovePost("other","OWNER","a"),false);
  post.variants[0].publishFormat = "STORY";
  assert.equal((await change(approve())).status, 409);
  assert.equal((await change({...approve(),acknowledgeStory:true})).status,200);
  assert.equal(post.editorialApproval.userId, "editor");
  assert.equal((await change({variants:[edit]})).status,409);
  assert.equal((await change({scheduledAt:proposal})).status,409);
  assert.equal((await POST({},params)).status,409);
  assert.equal((await change({revokeApproval:true,expectedUpdatedAt:post.updatedAt.toISOString()})).status,200);
  assert.equal(post.status,"DRAFT");
  assert.equal(post.editorialApproval,null);
  post.variants[0].publishFormat = "POST";
  post.variants[0].mediaUrls.push("https://example.com/2.jpg");
  assert.equal((await change(approve())).status, 200);
  const gallery = structuredClone(post);
  post=structuredClone(native);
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
  post=structuredClone(gallery);
  await worker.processScheduledVariants();
  assert.equal(sent.length,0);
  const realNow=Date.now;
  const RealDate=Date;
  global.Date=class extends RealDate {
    static now(){return realNow()+2*86400000;}
    constructor(...args){super(...(args.length?args:[Date.now()]));}
  };
  try {
    for (const alter of [
      p=>{p.status="DRAFT";},
      p=>{p.editorialApproval=null;},
      p=>{p.variants[0].mediaUrls.reverse();},
      p=>{p.variants[0].content+=" alt text";},
      p=>{p.variants[0].account.externalId="other";},
      p=>{p.variants[0].account.isActive=false;},
      p=>{p.scheduledAt=new RealDate(p.scheduledAt.getTime()+1000);},
      p=>{p.editorialApproval.userId="other";},
    ]) {
      post=structuredClone(gallery);
      alter(post);
      await worker.processScheduledVariants();
      assert.equal(sent.length,0);
    }
    post=structuredClone(gallery);
    await Promise.all([worker.processScheduledVariants(),worker.processScheduledVariants()]);
    assert.equal(sent.length,1);
    assert.deepEqual(sent[0].mediaUrls,gallery.variants[0].mediaUrls);
    assert.equal(post.status,"PUBLISHED");
    post=structuredClone(gallery);
    response={success:false,retryable:true};
    await worker.processScheduledVariants();
    assert.equal(post.status,"SCHEDULED");
    response={success:false,retryable:false};
    await worker.processScheduledVariants();
    await worker.processScheduledVariants();
    assert.equal(post.status,"FAILED");
    assert.equal(sent.length,3);
  } finally {global.Date=RealDate;}
  console.log("Editorial draft review tests passed (no database or network).");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
