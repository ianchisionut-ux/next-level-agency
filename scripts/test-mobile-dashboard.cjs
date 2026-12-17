const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

const source = fs.readFileSync(path.resolve(__dirname, "../app/components/ui/sidebar.tsx"), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} });

function render(address, isSuperAdmin = false) {
  const url = new URL(address, "https://example.test");
  const mocks = {
    "next/link": { default: ({ prefetch, ...props }) => React.createElement("a", props) },
    "next/navigation": { useRouter: () => ({}), usePathname: () => url.pathname, useSearchParams: () => url.searchParams },
    "@/app/components/ui/workspace-switcher": { WorkspaceSwitcher: () => null },
    "./sidebar.css": {},
  };
  const entry = {};
  new Function("exports", "require", outputText)(entry, name => mocks[name] ?? require(name));
  const html = renderToStaticMarkup(React.createElement(entry.Sidebar, {
    workspaces: [], activeWorkspaceId: "a", userName: "Tester", isSuperAdmin,
  }));
  const header = html.match(/<header\b.*?<\/header>/s)[0];
  const footer = html.match(/<footer\b.*?<\/footer>/s)[0];
  assert.match(header, /aria-label="Secțiuni Signal"/);
  assert.doesNotMatch(header, /hamburger|Deschide meniul|aria-expanded/i);
  assert.match(footer, /aria-label="Acces rapid"/);
  assert.deepEqual([...footer.matchAll(/<a href="([^"]+)"/g)].map(m => m[1]), [
    "/dashboard", "/dashboard?calendar=month#editorial", "/dashboard/compose", "/dashboard/campaigns", "/dashboard/analytics",
  ]);
  assert.match(footer, /href="\/dashboard\/compose"[^>]+signal-quick-compose.*?>Postare nouă<\/span>/s);
  return { header, footer, html };
}
const calendar = render("/dashboard?calendar=month#editorial");
assert.match(calendar.footer, /href="\/dashboard\?calendar=month#editorial" aria-current="page"/);
assert.doesNotMatch(calendar.html, /Facturare|Oferte Web|E-mail/);
const ads = render("/dashboard/campaigns/paid", true);
assert.match(ads.header, /href="\/dashboard\/campaigns\/paid" aria-current="page">Reclame/);
assert.match(ads.header, /Facturare/);
assert.equal((ads.header.match(/aria-current=/g) || []).length, 1);
assert.match(render("/dashboard/compose").footer, /href="\/dashboard\/compose" aria-current="page"/);
assert.match(render("/dashboard/campaigns/example").footer, /href="\/dashboard\/campaigns" aria-current="page"/);
console.log("Mobile dashboard navigation, quick compose and permissions OK");
