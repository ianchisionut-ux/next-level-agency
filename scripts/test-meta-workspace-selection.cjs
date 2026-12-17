const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { Prisma } = require("@prisma/client");

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  });
  return result;
}

const rows = [
  { workspaceId: "agency", platform: "FACEBOOK", externalId: "101", isActive: true },
];
const writes = [];
const tokensUsed = [];
let role = "OWNER";
let superAdmin = true;
let activeWorkspace = "client";
let oauthWorkspace = "client";

function matchesIdentity(row, identities) {
  return identities.some(({ platform, externalId }) => platform === row.platform && externalId === row.externalId);
}

const owner = {
  workspaceMember: { findUnique: () => ({ role }) },
  connectedAccount: {
    findMany: ({ where }) => rows.filter(row => row.isActive && matchesIdentity(row, where.OR)),
    findFirst: ({ where }) => rows.find(row => row.isActive && row.workspaceId !== where.workspaceId.not && matchesIdentity(row, where.OR)),
    upsert: ({ where, create }) => {
      writes.push(create);
      const identity = where.workspaceId_platform_externalId;
      const index = rows.findIndex(row => row.workspaceId === identity.workspaceId && matchesIdentity(row, [identity]));
      if (index >= 0) rows[index] = create;
      else rows.push(create);
    },
  },
};
const prisma = {
  ...owner,
  $transaction(fn, options) {
    assert.equal(options.isolationLevel, "Serializable");
    return fn(owner);
  },
};

const { GET, POST } = load("app/api/accounts/sync-meta/route.ts", {
  "@prisma/client": { Prisma },
  "next/server": { NextResponse: { json(data, options) {
    const response = Response.json(data, options);
    response.cookies = { delete: name => { response.deletedCookie = name; } };
    return response;
  } } },
  "@/lib/prisma": { prisma },
  "@/lib/session": {
    getCurrentUser: () => ({ userId: "operator" }),
    getActiveWorkspace: () => ({ id: activeWorkspace }),
    isSuperAdmin: () => superAdmin,
  },
  "@/lib/meta-oauth-context": {
    META_SELECTION_COOKIE: "pending",
    readMetaSelectionCookie: value => value === "consented" ? {
      userId: "operator", workspaceId: oauthWorkspace, accessToken: "user", tokenExpiresAt: null, expiresAt: Date.now() + 10000,
    } : null,
  },
  "@/lib/oauth/meta": {
    META_ANALYTICS_SCOPES: ["read_insights"],
    inspectMetaToken: () => ({ isValid: true, appIdMatches: true, scopes: ["read_insights"] }),
    getManagedPages: token => {
      tokensUsed.push(token);
      const client = {
        id: "501", name: "Client", access_token: "client-only",
        instagram_business_account: { id: "502", username: "test.client" },
      };
      return token === "user" ? [client] : [
        { id: "101", name: "Agency", access_token: "agency-only" },
        client,
      ];
    },
  },
  "@/lib/crypto": { encrypt: value => "encrypted:" + value },
  "@/lib/insights-collector": {
    collectInsights: () => ({ saved: 0 }),
    collectPageInsights: () => ({ saved: 0, errors: [] }),
    collectAudienceDemographics: () => ({ saved: 0, errors: [] }),
  },
});

function request(source, accountKeys, workspaceId = "client", cookie = "consented") {
  return {
    cookies: { get: () => ({ value: cookie }) },
    json: async () => ({ workspaceId, source, accountKeys }),
    nextUrl: new URL(`https://test.invalid/api/accounts/sync-meta?source=${source}&workspaceId=${workspaceId}`),
  };
}

async function checkPageDiscovery() {
  const { getManagedPages } = load("lib/oauth/meta.ts", {});
  const originalFetch = global.fetch;
  const cursors = [];
  global.fetch = async (url, options) => {
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(options.headers.Authorization, "Bearer user");
    assert.equal(url.searchParams.has("access_token"), false);
    const cursor = url.searchParams.get("after");
    cursors.push(cursor);
    return Response.json(cursor ? {
      data: [{ id: "501", name: "Client", access_token: "client-only" }],
    } : {
      data: [{ id: "101", name: "Agency", access_token: "agency-only" }],
      paging: { next: "https://test.invalid/never-follow-a-provider-url", cursors: { after: "second" } },
    });
  };
  try {
    assert.deepEqual((await getManagedPages("user")).map(page => page.id), ["101", "501"]);
    assert.deepEqual(cursors, [null, "second"]);
  } finally {
    global.fetch = originalFetch;
  }
}

(async () => {
  await checkPageDiscovery();
  process.env.META_SYSTEM_USER_TOKEN = "portfolio-token";
  const preview = await GET(request("oauth"));
  const body = await preview.json();
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(body.accounts.map(account => account.key), ["FACEBOOK:501", "INSTAGRAM:502"]);
  assert.ok(body.accounts.every(account => !("pageToken" in account)));
  assert.deepEqual(tokensUsed, ["user"]);
  assert.equal(writes.length, 0, "Discovery does not connect any account");

  assert.equal((await POST(request("oauth"))).status, 400, "Legacy automatic import is rejected");
  assert.equal((await POST(request("oauth", ["FACEBOOK:101"]))).status, 422, "OAuth cannot import an agency-only page");
  assert.equal((await POST(request("portfolio", ["FACEBOOK:101", "FACEBOOK:501"]))).status, 409);
  assert.equal(writes.length, 0, "A conflicting batch is rejected as a whole");

  const connected = await POST(request("oauth", ["INSTAGRAM:502"]));
  assert.equal(connected.status, 200);
  assert.equal(connected.deletedCookie, "pending");
  assert.deepEqual(writes.map(row => [row.workspaceId, row.platform, row.externalId]), [["client", "INSTAGRAM", "502"]]);
  assert.equal(writes[0].accessToken, "encrypted:client-only");
  assert.equal(writes[0].insightsAccessToken, "encrypted:user", "Instagram Insights keeps the originating User credential separately from the publishing Page token");

  assert.equal((await GET(request("oauth", undefined, "agency"))).status, 403);
  oauthWorkspace = "agency";
  assert.equal((await GET(request("oauth"))).status, 403, "Pending consent belongs to the originating workspace");
  role = "EDITOR";
  assert.equal((await GET(request("portfolio"))).status, 403);
  role = "OWNER";
  superAdmin = false;
  assert.equal((await GET(request("portfolio"))).status, 403, "Workspace owners do not receive the agency portfolio");
  activeWorkspace = "agency";
  assert.equal((await POST(request("oauth", ["FACEBOOK:501"]))).status, 403);
  console.log("Meta workspace selection passed with isolated tokens and records.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
