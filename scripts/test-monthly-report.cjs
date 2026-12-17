// Real PDF render smoke test using synthetic client data, without any API/DB access.
const assert = require("node:assert/strict");
const { readFileSync, mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");

(async () => {
  const renderer = await import("@react-pdf/renderer");
  const { outputText } = ts.transpileModule(readFileSync("lib/reports/monthly-report-document.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const result = {};
  new Function("exports", "require", outputText)(result, name => {
    if (name === "@react-pdf/renderer") return renderer;
    if (name === "node:path") return path;
    if (name === "react/jsx-runtime") return require(name);
    throw Error("Unexpected dependency " + name);
  });
  const base = {
    clientName: "DailyMenu - verificare PDF",
    periodLabel: "17.11.2026 - 17.12.2026",
    totalImpressions: 0, totalEngagement: 0, totalClicks: 0, engagementRate: "0",
    platformBreakdown: [], topPosts: [], postInsightsAvailable: false,
    generatedAt: "17.12.2026, 18:00",
    pageStats: [
      { name: "Daily Menu", platform: "Facebook", updatedAt: "17.12.2026, 15:00", periodLabel: "19.11.2026 - 17.12.2026", views: 321, follows: 20, visits: 0, interactions: 8, videoViews: null, unfollows: null },
      { name: "@dailymenuro", platform: "Instagram", updatedAt: "17.12.2026, 15:00", periodLabel: "19.11.2026 - 17.12.2026", views: 75, follows: 2, visits: null, interactions: 0, videoViews: null, unfollows: null },
    ],
  };
  const outputDir = process.argv[2] || "artifacts/monthly-report-validation";
  mkdirSync(outputDir, { recursive: true });
  for (const [name, data] of [
    ["page-stats-only", base],
    ["complete-multipage", {
      ...base, clientName: "Next Level - verificare PDF", totalImpressions: 2121, totalEngagement: 64,
      totalClicks: 0, engagementRate: "3.0", postInsightsAvailable: true,
      pageStats: Array.from({ length: 7 }, (_, index) => ({ ...base.pageStats[index % 2], name: `Cont demonstrativ ${index + 1} - Știință și încredere` })),
      platformBreakdown: [{ platform: "Facebook", engagement: 45 }, { platform: "Instagram", engagement: 19 }],
      topPosts: Array.from({ length: 10 }, (_, index) => ({ title: `Postare ${index + 1}: Strategie, rezultate și creșterea afacerii tale`, platform: index % 2 ? "Instagram" : "Facebook", impressions: 200 + index, engagementRate: "3.0" })),
    }],
  ]) {
    const pdf = await renderer.renderToBuffer(React.createElement(result.MonthlyReportDocument, { data }));
    assert.ok(pdf.length > 5000, "A real rendered document contains font and page content");
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    const file = path.resolve(outputDir, name + ".pdf");
    writeFileSync(file, pdf);
    console.log(file);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
