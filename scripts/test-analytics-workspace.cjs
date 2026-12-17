// Runs against in-memory records only. No database or provider calls are made.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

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

function matches(row, where) {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    const value = row?.[key];
    if (condition instanceof Date) return value instanceof Date && +value === +condition;
    if (condition === null || typeof condition !== "object") return value === condition;
    if ("in" in condition && !condition.in.includes(value)) return false;
    if ("not" in condition && value === condition.not) return false;
    if ("gte" in condition && !(value >= condition.gte)) return false;
    if ("lt" in condition && !(value < condition.lt)) return false;
    const nested = Object.fromEntries(Object.entries(condition).filter(([operator]) => !["in", "not", "gte", "lt"].includes(operator)));
    return matches(value, nested);
  });
}

function query(rows, args = {}) {
  let selected = rows.filter(row => matches(row, args.where));
  if (args.orderBy) {
    const [field, direction] = Object.entries(args.orderBy)[0];
    selected = [...selected].sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * (direction === "desc" ? -1 : 1));
  }
  if (args.distinct) {
    const seen = new Set();
    selected = selected.filter(row => {
      const key = JSON.stringify(args.distinct.map(field => row[field]));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return args.take ? selected.slice(0, args.take) : selected;
}

const now = new Date();
const account = (id, workspaceId, isActive = true) => ({ id, workspaceId, isActive, platform: "FACEBOOK", externalId: id, accountName: id });
const clientAccount = account("Daily Menu", "client");
const agencyAccount = account("Next Level", "agency");
const wrongAccount = account("disconnected-wrong-client", "client", false);
const accounts = [clientAccount, agencyAccount, wrongAccount];
const variant = (id, workspaceId, account) => ({
  id, post: { id: "parent-" + id, workspaceId, title: id, status: "PUBLISHED" }, account, accountId: account.id, platform: "FACEBOOK", publishFormat: "POST",
  status: "PUBLISHED", publishedAt: now, externalPostId: id, content: id, hashtags: [], mediaUrls: [], contentTags: [],
});
const variants = [
  variant("client-post", "client", clientAccount), variant("agency-post", "agency", agencyAccount),
  variant("disconnected-post", "client", wrongAccount), variant("mismatched-post", "agency", clientAccount),
];
const insight = (variant, impressions) => ({
  variantId: variant.id, variant, account: variant.account, accountId: variant.accountId, fetchedAt: now,
  impressions, likes: 1, comments: 0, shares: 0, saves: 0, clicks: 0,
});
const insights = variants.map((v, index) => insight(v, [100, 200, 9000, 8000][index]));
insights.push({ ...insight(variants[1], 7000), account: clientAccount, accountId: clientAccount.id });
insights.push({ ...insight(variants[0], 80), fetchedAt: new Date(+now - 86400000) });
insights.push({ ...insight(variants[0], 50), fetchedAt: new Date(+now - 40 * 86400000) });
const snapshots = accounts.map((account, index) => ({
  account, accountId: account.id, capturedAt: now, views: 10 + index,
  follows: 1, visits: 1, interactions: 1, videoViews: null, unfollows: null, failedMetrics: [],
}));
snapshots.push({ ...snapshots[0], views: 9999, capturedAt: new Date(+now - 86400000) });
const demographics = accounts.flatMap(account => ["age", "city"].map(dimension => ({ account, dimension, capturedAt: now, percentage: 100, label: `${account.id}-${dimension}` })));
let activeWorkspace = "client";
let workspaceCount = 2;
let report;
let suppressPostInsights = false;
const writes = [];
const tokensUsed = [];
const keywordFetches = [];
const prisma = {
  workspace: { findUnique: ({ where }) => ({ id: where.id, name: where.id }), count: async () => workspaceCount },
  connectedAccount: { findMany: async args => query(accounts, args), findFirst: async args => query(accounts, args)[0] ?? null },
  postVariant: { findMany: async args => query(variants, args), count: async args => query(variants, args).length },
  platformInsight: { findMany: async args => suppressPostInsights ? [] : query(insights, args), create: async ({ data }) => writes.push(data) },
  pageInsightSnapshot: { findMany: async args => query(snapshots, args) },
  keywordSnapshot: { findMany: async () => [], create: async ({ data }) => writes.push(data) },
  postSentiment: {
    findMany: async args => query(variants.map(variant => ({ variant, positiveCount: 1, negativeCount: 0, neutralCount: 0 })), args),
    create: async ({ data }) => writes.push(data),
  },
  audienceDemographic: { findFirst: async args => query(demographics, args)[0] ?? null, findMany: async args => query(demographics, args) },
};
const noop = () => null;
const dependencies = {
  "react/jsx-runtime": require("react/jsx-runtime"),
  "lucide-react": require("lucide-react"),
  "next/server": { NextResponse: Response },
  "next/link": { default: noop },
  "next/navigation": { redirect() { throw Error("Unexpected redirect"); } },
  "@/lib/prisma": { prisma },
  "@/lib/session": {
    getCurrentUser: async () => ({ userId: "operator" }),
    getActiveWorkspace: async () => ({ id: activeWorkspace, name: activeWorkspace }),
    getActiveWorkspaceMember: async (_userId, workspaceId) => workspaceId === activeWorkspace ? { workspace: { id: workspaceId } } : null,
  },
  "@/app/components/analytics/charts": { EngagementChart: noop, ChannelShareDonut: noop },
  "@/app/components/analytics/export-report-button": { ExportReportButton: noop },
  "@/app/components/analytics/goal-progress": { GoalProgress: noop },
  "@/app/components/analytics/professional-analysis": { ProfessionalAnalysis: noop },
  "@/app/components/analytics/google-marketing-panel": { GoogleMarketingPanel: noop, GoogleMarketingProvider: noop, SearchConsoleKeywords: noop },
  "@/lib/insights-engine": { generateProfessionalAnalysis: () => [] },
  "@/lib/best-time": { computeBestTimeToPost: async () => [] },
  "@/app/components/ui/page-header": { PageHeader: noop },
  "@/app/components/ui/stat-card": { StatCard: noop, StatIconEye: noop, StatIconCheck: noop, StatIconCursor: noop, StatIconPercent: noop },
  "@/app/components/analytics/stat-card-chart": { StatCardChart: noop },
  "@/app/components/ui/platform-icon": { PlatformIcon: noop },
  "@/app/components/posts/post-preview-link": { PostPreviewLink: noop },
  "@/lib/platform-meta": { PLATFORM_META: { FACEBOOK: { label: "Facebook" } } },
  "@/lib/google-business-performance": { getBusinessPerformance() { throw Error("No Google account"); } },
  "@react-pdf/renderer": { renderToBuffer: async node => { report = node.props.data; return Buffer.from("pdf"); } },
  "@/lib/reports/monthly-report-document": { MonthlyReportDocument: noop },
  "@/lib/token-refresh": { ensureFreshToken: async account => { tokensUsed.push(account.id); return account.id; } },
  "@/lib/meta-insights-auth": { getMetaInsightsToken: async account => { tokensUsed.push(account.id); return account.id; } },
  "@/lib/publishers/meta": {
    getFacebookInsights: async () => ({ data: [] }), getInstagramInsights: async () => ({ data: [] }),
    getPostComments: async () => ["Good"],
  },
  "@/lib/sentiment": { classifyComments: () => ({ positive: 1, neutral: 0, negative: 0 }) },
  "@/lib/publishers/google-business": { fetchSearchConsoleKeywords: async input => { keywordFetches.push(input); return { rows: [] }; } },
};

function elements(node, found = []) {
  if (!node || typeof node !== "object") return found;
  if (Array.isArray(node)) node.forEach(child => elements(child, found));
  else if (node.props) {
    found.push(node);
    Object.values(node.props).forEach(child => elements(child, found));
  }
  return found;
}

(async () => {
  const { default: AnalyticsPage } = load("app/dashboard/analytics/page.tsx", dependencies);
  const { GET } = load("app/api/reports/monthly/route.tsx", dependencies);
  for (const [workspaceId, expected, title] of [["client", 100, "client-post"], ["agency", 200, "agency-post"]]) {
    activeWorkspace = workspaceId;
    const page = await AnalyticsPage();
    const nodes = elements(page);
    assert.equal(nodes.find(node => node.props.label === "Afișări totale").props.value, String(expected));
    const text = JSON.stringify(page);
    assert.ok(text.includes(title));
    const preview = nodes.find(node => node.props.post?.id === "parent-" + title)?.props.post;
    assert.deepEqual(preview?.variants.map(item => item.id), [title], "The top post preview uses the parent for actions and only the ranked variant for display");
    assert.ok(!text.includes("disconnected-wrong-client"));
    assert.ok(!text.includes("mismatched-post"));
    assert.ok(!text.includes(workspaceId === "client" ? "Next Level-age" : "Daily Menu-age"));

    const response = await GET({ url: `https://test.invalid/api/reports/monthly?workspaceId=${workspaceId}` });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(report.totalImpressions, expected);
    assert.deepEqual(report.topPosts.map(post => post.title), [title]);
    assert.equal(report.postInsightsAvailable, true);
    assert.deepEqual(report.pageStats.map(account => account.name), [workspaceId === "client" ? "Daily Menu" : "Next Level"]);
    assert.equal(report.pageStats[0].views, workspaceId === "client" ? 10 : 11, "Only the newest page snapshot is exported");
  }
  activeWorkspace = "client";
  assert.equal((await GET({ url: "https://test.invalid/api/reports/monthly?workspaceId=agency" })).status, 403, "A stale PDF link cannot switch the client implicitly");
  suppressPostInsights = true;
  snapshots[0].visits = null;
  snapshots[0].interactions = 0;
  assert.equal((await GET({ url: "https://test.invalid/api/reports/monthly?workspaceId=client" })).status, 200);
  assert.equal(report.postInsightsAvailable, false);
  assert.equal(report.pageStats[0].views, 10, "Page data appears even without any published-post insights");
  assert.equal(report.pageStats[0].visits, null, "Missing metrics stay unknown");
  assert.equal(report.pageStats[0].interactions, 0, "Known zero metrics stay zero");
  suppressPostInsights = false;

  const collector = load("lib/insights-collector.ts", dependencies);
  for (const collect of [collector.collectInsights, collector.collectSentiment]) {
    writes.length = 0;
    tokensUsed.length = 0;
    await collect("client");
    assert.deepEqual(tokensUsed, [clientAccount.id]);
    assert.deepEqual(writes.map(row => row.variantId), ["client-post"]);
    writes.length = 0;
    tokensUsed.length = 0;
    await collect();
    assert.deepEqual(tokensUsed, [clientAccount.id, agencyAccount.id], "Global cron skips inactive and cross-client relationships before using credentials");
    assert.deepEqual(writes.map(row => row.variantId), ["client-post", "agency-post"]);
  }

  // A shared Google authorization may cover several clients. The property is
  // selected by workspace, never by whichever account happens to authorize it.
  accounts.push({ ...account("google-client", "client"), platform: "GOOGLE_BUSINESS" });
  accounts.push({ ...account("google-agency", "agency"), platform: "GOOGLE_BUSINESS" });
  const previousMap = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URLS;
  const previousGlobal = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL;
  try {
    delete process.env.GOOGLE_SEARCH_CONSOLE_SITE_URLS;
    process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL = "sc-domain:agency.ro";
    await collector.collectKeywordSnapshots("client");
    assert.equal(keywordFetches.length, 0, "A global property must not be copied across multiple workspaces");
    workspaceCount = 1;
    await collector.collectKeywordSnapshots("agency");
    assert.equal(keywordFetches.pop().siteUrl, "sc-domain:agency.ro", "Existing single-workspace configuration keeps working");
    workspaceCount = 2;
    process.env.GOOGLE_SEARCH_CONSOLE_SITE_URLS = JSON.stringify({ client: "sc-domain:client.ro", agency: "sc-domain:agency.ro" });
    await collector.collectKeywordSnapshots("client");
    await collector.collectKeywordSnapshots("agency");
    assert.deepEqual(keywordFetches.map(input => [input.siteUrl, input.accessToken]), [["sc-domain:client.ro", "google-client"], ["sc-domain:agency.ro", "google-agency"]]);
    keywordFetches.length = 0;
    process.env.GOOGLE_SEARCH_CONSOLE_SITE_URLS = "{}";
    await collector.collectKeywordSnapshots("client");
    assert.equal(keywordFetches.length, 0, "Missing client mapping does not fall back to the global property");
  } finally {
    if (previousMap === undefined) delete process.env.GOOGLE_SEARCH_CONSOLE_SITE_URLS;
    else process.env.GOOGLE_SEARCH_CONSOLE_SITE_URLS = previousMap;
    if (previousGlobal === undefined) delete process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL;
    else process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL = previousGlobal;
  }
  console.log("Analytics, PDF reports and collection remain isolated across client switches.");
})().catch(error => { console.error(error); process.exitCode = 1; });
