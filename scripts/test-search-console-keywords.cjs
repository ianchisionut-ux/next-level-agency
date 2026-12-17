// Render the live table with isolated report responses. No provider or database calls.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

let state;
const modules = {
  react: { ...React, useContext: () => state },
  "react/jsx-runtime": require("react/jsx-runtime"),
  "next/link": { default: "a" },
  "next/image": { default: () => null },
  "@/app/components/ui/use-dashboard-anchor": { useDashboardAnchor() {} },
  "lucide-react": require("lucide-react"),
  "@/app/components/ui/button": { Button: ({ children }) => React.createElement("button", null, children) },
};
const source = readFileSync("app/components/analytics/google-marketing-panel.tsx", "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
} });
const panel = {};
new Function("exports", "require", outputText)(panel, name => {
  assert.ok(Object.hasOwn(modules, name), "Unexpected dependency " + name);
  return modules[name];
});
const site = "sc-domain:dailym.example";
function render(report, overrides = {}) {
  state = {
    workspaceName: "Daily", loading: false, days: "28",
    current: { connected: true, searchConsoleSiteUrl: site, searchConsole: report },
    gsc: report?.status === "ready" ? report.data : null,
    ...overrides,
  };
  return renderToStaticMarkup(React.createElement(panel.SearchConsoleKeywords));
}
const metrics = { clicks: 4, impressions: 18, ctr: 4 / 18, position: 2.45 };
const gsc = { ...metrics, startDate: "2026-04-04", endDate: "2026-05-01", noData: false, topQueries: [] };
const rows = Array.from({ length: 11 }, (_, i) => ({ key: "Căutare " + (i + 1), ...metrics }));
const html = render({ status: "ready", data: { ...gsc, topQueries: rows } });
for (const value of [site, gsc.startDate, gsc.endDate, "Căutare 1", "Căutare 10", "22,22%", "2,5", "1–10 din 11", "Înainte"]) {
  assert.ok(html.includes(value), "Missing " + value);
}
assert.doesNotMatch(html, /Conectează|Căutare 11/);
assert.match(html, /signal-search-table/);
for (const label of ["Clickuri", "Afișări", "CTR", "Poziție"]) assert.ok(html.includes('aria-hidden="true">' + label + '</span>'));
state.gsc.topPages = [];
const overview = renderToStaticMarkup(React.createElement(panel.GoogleMarketingPanel));
assert.match(overview, /href="#cuvinte-cheie"/);
assert.match(overview, /Căutare 10/);
assert.doesNotMatch(overview, /Căutare 11/);
assert.match(render({ status: "ready", data: gsc }), /anonimizate/);
assert.match(render({ status: "ready", data: { ...gsc, noData: true, impressions: 0 } }), /Site-ul este conectat/);
assert.match(render({ status: "not_selected" }), /Alege un site Search Console/);
assert.match(render({ status: "error", error: "Verifică permisiunile" }), /Verifică permisiunile/);
assert.match(render(null, { current: { connected: false } }), /Conectează Google Search Console/);
assert.match(render(null, { loading: true, current: null }), /Se încarcă termenii/);
assert.match(render(null, { failure: { status: "error", error: "Raport indisponibil" } }), /Raport indisponibil/);
console.log("Search Console table: metrics, pagination, anonymization, empty data, connectivity and error states passed.");
