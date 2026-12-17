"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { Prisma } = require("@prisma/client");

// Inject every dependency, including fetch, process.env and the database, before loading the route.
const env = { META_APP_ID: "8844" };
function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const out = {};
  new Function("exports", "require", "process", "fetch", outputText)(out, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  }, { env }, fakeGraph);
  return out;
}

const origin = "https://signal.example";
const params = { id: "local-post", variantId: "local-fb" };
const timestamp = new Date("2026-01-02T03:04:05.000Z");
const message = "Noutăți ✨ #Noutăți #Știri #Știri";
const valid = { confirmed: true, message: "  " + message + " ", previousMessage: "Pe Facebook\n#vechi", expectedUpdatedAt: timestamp.toISOString() };
const secret = "sample_token_never_return";
let state;
function reset() {
  env.META_APP_ID = "8844";
  state = {
    user: { userId: "owner" }, member: { workspaceId: "client", role: "OWNER" }, canApprove: true,
    variant: {
      platform: "FACEBOOK", publishFormat: "POST", status: "PUBLISHED", publishedAt: timestamp,
      externalPostId: "123_456", mediaUrls: ["https://example.test/1.jpg?v=2", "https://example.test/2.png"],
      post: { status: "PUBLISHED", updatedAt: timestamp },
      account: { externalId: "123", platform: "FACEBOOK", workspaceId: "client", isActive: true, accessToken: "encrypted", tokenExpiresAt: null },
    },
    remote: { id: "123_456", message: valid.previousMessage, from: { id: "123" }, application: { id: "8844" }, is_published: true },
    ack: { success: true }, getStatus: 200, postStatus: 200, events: [], requests: [], writes: [],
  };
}
async function fakeGraph(url, init) {
  state.events.push(init.method);
  state.requests.push({ url: new URL(url), ...init });
  const writing = init.method === "POST";
  if (state.throwAt === init.method) throw new Error(secret);
  return Response.json(writing ? state.ack : state.remote, { status: writing ? state.postStatus : state.getStatus });
}
const prisma = {
  async $transaction(operation) {
    state.events.push("begin");
    const result = await operation(prisma);
    if (state.throwAt === "commit") throw new Error(secret);
    state.events.push("commit");
    return result;
  },
  async $queryRaw(query) {
    const sql = query.strings.join("?");
    assert.match(sql, /FOR UPDATE/);
    assert.match(sql, /NOWAIT/);
    if (state.busy) throw new Prisma.PrismaClientKnownRequestError("Locked", {
      code: "P2010", clientVersion: "fixture", meta: { code: "55P03" },
    });
    if (sql.includes('FROM "PostVariant"')) {
      state.events.push("lock-variant");
      assert.match(sql, /FOR SHARE/);
      assert.match(sql, /editorialApproverId/);
      assert.deepEqual(query.values, ["client", "owner", params.variantId, params.id]);
      return state.revoked ? [] : [{ id: params.variantId }];
    }
    state.events.push("lock-post");
    assert.deepEqual(query.values, [params.id, "client"]);
    return state.deleted ? [] : [state.variant.post];
  },
  postVariant: {
    async findUnique({ where }) {
      return where.id === params.variantId && where.postId === params.id && where.post.workspaceId === "client" ? state.variant : null;
    },
    async update({ where, data }) {
      state.events.push("edit-variant");
      if (state.throwAt === "storage") throw new Error(secret);
      state.writes.push({ where, data });
    },
  },
  post: {
    async update({ where, data }) {
      state.events.push("timestamp");
      assert.deepEqual(where, { id: params.id, workspaceId: "client", updatedAt: timestamp });
      assert.deepEqual(Object.keys(data), ["updatedAt"]);
      assert.ok(data.updatedAt > timestamp);
      return data;
    },
  },
};
const metadata = load("lib/platform-meta.ts");
const route = load("app/api/posts/[id]/variants/[variantId]/facebook-text/route.ts", {
  "@prisma/client": { Prisma }, "@/lib/prisma": { prisma }, "@/lib/platform-meta": metadata,
  "@/lib/session": { getCurrentUser: async () => state.user, getActiveWorkspaceMember: async () => state.member },
  "@/lib/crypto": { decrypt(token) { assert.equal(token, "encrypted"); return secret; } },
  "@/lib/editorial-approval": { canApprovePost: async (...args) => {
    assert.deepEqual(args, ["owner", "OWNER", state.member.workspaceId]);
    return state.canApprove;
  } },
});

async function request(method, expected, options = {}) {
  const headers = method === "GET" ? {} : { origin, "content-type": "application/json" };
  if (options.headers) Object.assign(headers, options.headers);
  if (options.omitOrigin) delete headers.origin;
  const request = new Request(origin + "/api/posts/local-post/variants/local-fb/facebook-text", {
    method, headers, body: method === "GET" ? undefined : options.raw ?? JSON.stringify({ ...valid, ...options.body }),
  });
  const response = await route[method](request, { params: Promise.resolve({ ...params, ...options.params }) });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${response.status} ${JSON.stringify(result)}`);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.doesNotMatch(JSON.stringify(result), /sample_token_never_return|encrypted/);
  if (expected !== 200) {
    assert.deepEqual(Object.keys(result), ["error"]);
    assert.ok(result.error.length > 0);
    assert.ok(!state.events.includes("commit"));
  }
  for (const call of state.requests) {
    assert.equal(call.url.origin, "https://graph.facebook.com");
    assert.match(call.url.pathname, /^\/v\d+\.0\/123_456$/);
    assert.equal(call.cache, "no-store");
    assert.equal(call.redirect, "error");
    assert.equal(call.headers.Authorization, "Bearer " + secret);
    assert.ok(call.signal instanceof AbortSignal);
    if (call.method === "GET") {
      assert.deepEqual([...call.url.searchParams.keys()], ["fields"]);
      assert.match(call.url.searchParams.get("fields"), /message.*from.*application.*is_published/);
      assert.equal(call.body, undefined);
    } else {
      assert.equal(call.method, "POST");
      assert.equal(call.url.search, "");
      assert.deepEqual(JSON.parse(call.body), { message });
    }
  }
  return result;
}

(async () => {
  reset();
  assert.deepEqual(await request("GET", 200), { message: valid.previousMessage, updatedAt: timestamp.toISOString() });
  assert.deepEqual(state.events, ["GET"]);
  reset();
  state.remote = { error: { code: 10, message: secret + " pages_read_engagement" } };
  assert.match((await request("GET", 403)).error, /citirea postării.*cod 10.*pages_read_engagement/);
  assert.deepEqual(state.events, ["GET"]);
  reset();
  delete state.remote.message;
  assert.equal((await request("GET", 200)).message, "");
  state.variant.mediaUrls = [];
  await request("GET", 502);
  for (const status of ["PUBLISHED", "PARTIALLY_PUBLISHED"]) {
    reset();
    state.variant.post.status = status;
    if (status === "PARTIALLY_PUBLISHED") state.variant.mediaUrls = [];
    const result = await request("PATCH", 200);
    assert.equal(result.message, message);
    assert.ok(new Date(result.updatedAt) > timestamp);
    assert.deepEqual(state.events, ["begin", "lock-post", "lock-variant", "GET", "POST", "edit-variant", "timestamp", "commit"]);
    assert.deepEqual(state.writes, [{
      where: { id: params.variantId, postId: params.id, externalPostId: "123_456" },
      data: { content: message, hashtags: ["Noutăți", "Știri"] },
    }]);
  }
  for (const [status, mutate] of [
    [401, s => s.user = null], [403, s => s.member = null], [403, s => s.member.role = "VIEWER"],
    [403, s => s.member.role = "EDITOR"], [403, s => s.canApprove = false],
    [403, s => s.variant.account.isActive = false], [403, s => s.variant.account.workspaceId = "other"],
    [403, s => s.variant.account.platform = "INSTAGRAM"], [403, s => s.variant.account.tokenExpiresAt = new Date(0)],
    [409, s => s.variant.externalPostId = "456"], [409, s => s.variant.externalPostId = "999_456"],
    [409, s => s.variant.externalPostId = "123_456/feed"], [409, s => s.variant.externalPostId = null],
    [409, s => s.variant.status = "PENDING"], [409, s => s.variant.publishedAt = null],
    [409, s => s.variant.post.status = "SCHEDULED"], [409, s => s.variant.post.status = "PUBLISHING"],
    [409, s => s.variant.platform = "INSTAGRAM"], [409, s => s.variant.publishFormat = "REEL"],
    [409, s => s.variant.publishFormat = "STORY"], [409, s => s.variant.mediaUrls = ["https://example.test/v.MP4?file=x.jpg"]],
    [503, () => delete env.META_APP_ID],
  ]) {
    for (const method of ["GET", "PATCH"]) {
      reset();
      mutate(state);
      await request(method, status);
      assert.equal(state.requests.length, 0);
    }
  }
  for (const params of [{ id: "other-parent" }, { variantId: "other-variant" }]) {
    reset();
    await request("GET", 404, { params });
    assert.equal(state.requests.length, 0);
  }
  reset();
  state.member.workspaceId = "other";
  await request("GET", 404);
  assert.equal(state.requests.length, 0);
  for (const [status, options] of [
    [403, { headers: { origin: "https://unrelated.example" } }], [403, { omitOrigin: true }],
    [415, { headers: { "content-type": "text/plain" } }], [400, { raw: "{bad json" }],
    ...[{ confirmed: false }, { confirmed: 1 }, { confirmed: "true" }, { previousMessage: null },
      { expectedUpdatedAt: undefined }, { message: "  " }, { message: "bad\0value" }, { message: valid.previousMessage },
      { message: "a".repeat(metadata.PLATFORM_META.FACEBOOK.charLimit + 1) }, { externalPostId: "123_987" },
    ].map(body => [400, { body }]),
  ]) {
    reset();
    await request("PATCH", status, options);
    assert.deepEqual(state.events, []);
  }
  for (const mutate of [s => s.busy = true, s => s.deleted = true, s => s.revoked = true, s => s.variant.post.updatedAt = new Date(0)]) {
    reset();
    mutate(state);
    await request("PATCH", 409);
    assert.equal(state.requests.length, 0);
  }
  for (const [status, mutate] of [
    [409, s => s.remote.message += " edit"], [409, s => s.remote.id = "123_111"],
    [409, s => s.remote.from.id = "999"], [409, s => s.remote.application.id = "other-app"],
    [409, s => delete s.remote.application], [409, s => s.remote.is_published = false],
    [409, s => s.remote.status_type = "added_video"], [502, s => s.throwAt = "GET"],
    [403, s => s.remote = { error: { code: 190, message: secret } }],
  ]) {
    reset();
    mutate(state);
    await request("PATCH", status);
    assert.deepEqual(state.requests.map(r => r.method), ["GET"]);
    assert.equal(state.writes.length, 0);
  }
  for (const [status, mutate] of [
    [502, s => s.throwAt = "POST"], [502, s => s.postStatus = 503], [502, s => s.ack = {}],
    [502, s => s.ack = { success: false }], [502, s => s.ack = { success: "true" }],
    [403, s => s.ack = { error: { code: 200, message: secret } }],
    [502, s => s.throwAt = "storage"], [502, s => s.throwAt = "commit"],
  ]) {
    reset();
    mutate(state);
    const result = await request("PATCH", status);
    assert.deepEqual(state.requests.map(r => r.method), ["GET", "POST"], "Never retry a write");
    if (["storage", "commit"].includes(state.throwAt)) assert.match(result.error, /Facebook a confirmat/);
    else assert.ok(!state.events.includes("edit-variant"));
  }
  console.log("Facebook text edit passed: approver, origin, Page/app identity, stale locks, confirmation, single existing-post edit, variant-only sync, error privacy and no retries. Mock data only.");
})().catch(error => { console.error(error); process.exitCode = 1; });
