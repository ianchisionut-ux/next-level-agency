const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

// Exercise the actual editor handlers in isolation. No network or browser session.
const calls = [], saved = [], hooks = [];
let cursor = 0, reply;
function slot(initial) {
  const i = cursor++;
  if (!(i in hooks)) hooks[i] = { current: initial };
  return hooks[i];
}
const deps = {
  react: {
    useState(initial) { const state = slot(initial); return [state.current, value => { state.current = value; }]; },
    useRef: slot, useId: () => "editor", useEffect() {},
  },
  "react/jsx-runtime": require("react/jsx-runtime"),
  "lucide-react": { Pencil: "svg", X: "svg" },
  "@/app/components/ui/button": { Button: "button" },
  "@/app/components/ui/platform-icon": { PlatformIcon: "svg" },
  "@/lib/platform-meta": { PLATFORM_META: { FACEBOOK: { charLimit: 80 } } },
};
const api = {};
vm.runInNewContext(ts.transpileModule(readFileSync("app/components/posts/facebook-text-editor.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, {
  exports: api, require: key => deps[key], AbortController,
  window: { setTimeout, clearTimeout, confirm: () => true },
  fetch: async (url, options) => {
    calls.push({ url, ...options });
    if (reply instanceof Error) throw reply;
    return reply;
  },
});
const ok = (message, updatedAt) => Response.json({ message, updatedAt });
const open = "Editează pe Facebook";
const compare = "Compară textele";
const confirm = "Confirm actualizarea pe Facebook";
const verify = "Verifică textul de pe Facebook";
function render() {
  cursor = 0;
  const elements = [];
  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node?.props) return;
    if (typeof node.type === "function") return walk(node.type(node.props));
    elements.push(node);
    walk(node.props.children);
  }
  walk(api.FacebookTextEditor({
    postId: "p", variantId: "v", accountName: "Example", onSaved: (...args) => saved.push(args),
  }));
  return key => elements.find(node => node.type === key || node.props.children === key)?.props;
}
const click = text => render()(text).onClick();
const edit = value => render()("textarea").onChange({ target: { value } });
const check = () => render()("input").onChange({ target: { checked: true } });

(async () => {
  assert(render()(open));
  assert.equal(calls.length, 0);
  reply = ok("  Before\n", "a");
  await click(open);
  assert.equal(calls[0].url, "/api/posts/p/variants/v/facebook-text");
  assert.equal(calls[0].cache, "no-store");
  assert.equal(render()("textarea").value, "  Before\n");
  for (const text of [" ", "Before", "x".repeat(81)]) {
    edit(text);
    assert(render()(compare).disabled);
  }
  edit(" After ");
  click(compare);
  assert(render()("  Before\n") && render()("After"));
  assert(render()(confirm).disabled);
  await click(confirm);
  assert.equal(calls.length, 1, "Review alone must not authorize a change");
  check();
  click("Înapoi la editare");
  click(compare);
  assert(render()(confirm).disabled, "Every comparison requires a new confirmation");
  check();
  reply = Response.json({ error: "Stale" }, { status: 409 });
  const send = render()(confirm).onClick;
  await Promise.all([send(), send()]);
  assert.equal(calls.length, 2, "Ignore a second click while saving");
  assert.deepEqual(JSON.parse(calls[1].body), { message: "After", previousMessage: "  Before\n", expectedUpdatedAt: "a", confirmed: true });
  assert(render()("Stale") && !render()(confirm));
  reply = ok("Remote change", "b");
  await click(verify);
  assert.equal(render()("textarea").value, " After ", "Keep the proposed text on conflict");
  click(compare);
  check();
  reply = new Error("Offline");
  await click(confirm);
  assert.equal(JSON.parse(calls.at(-1).body).expectedUpdatedAt, "b");
  assert(!render()(confirm));
  assert.equal(saved.length, 0);
  reply = ok("After", "c");
  await click(verify);
  assert(render()(compare).disabled, "Do not resend when the remote message already matches");
  edit("Final");
  click(compare);
  check();
  reply = ok("Final", "d");
  await click(confirm);
  assert.deepEqual(saved, [["Final", "d"]]);
  assert.deepEqual(calls.map(call => call.method), ["GET", "PATCH", "GET", "PATCH", "GET", "PATCH"]);
  assert(!render()("textarea"));
  console.log("Facebook text editor passed · explicit review, double click, stale read, uncertain result, fresh verification");
})().catch(error => { console.error(error); process.exitCode = 1; });
