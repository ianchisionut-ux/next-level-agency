// Deterministic UI fixtures: no network, publishing, database writes, or real timers.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
const compiled = ts.transpileModule(fs.readFileSync("app/components/posts/post-preview-link.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture() {
  const hooks = [], effects = [], timers = new Map(), listeners = new Map();
  let hook = 0, output, clock = 0, timerId = 0, focus = 0, closeFocus = 0, dragged = 0;
  const anchor = { isConnected: true, getBoundingClientRect: () => ({ left: 100, right: 700, top: 150, bottom: 180 }), closest: () => null,
    focus() { focus++; }, contains: target => target?.place === "link" };
  const card = { contains: target => target?.place === "card", querySelector: () => ({ focus() { closeFocus++; } }),
    getBoundingClientRect: () => ({ width: 320, height: 420 }) };
  const props = { post: { id: "post-safe", title: "Titlu", status: "DRAFT", scheduledAt: "2026-12-18T10:00:00Z",
    variants: [
      { id: "fb", platform: "FACEBOOK", publishFormat: "POST", content: "Text integral\nInclusiv finalul.", mediaUrls: ["https://media.example/post.jpg", "javascript:alert(1)", "data:text/html,test"], accountName: "Client A" },
      { id: "ig", platform: "INSTAGRAM", publishFormat: "STORY", content: "Descriere Story", mediaUrls: ["https://media.example/story.mp4"], accountName: "@client_a", scheduledAt: "2026-12-19T13:15:00Z" },
    ] }, children: "Titlu", onDragStart() { dragged++; } };
  const react = {
    useRef(value) { const i = hook++; return hooks[i] ??= { current: value }; },
    useState(value) { const i = hook++; if (!(i in hooks)) hooks[i] = value; return [hooks[i], next => { hooks[i] = typeof next === "function" ? next(hooks[i]) : next; }]; },
    useId() { hook++; return "preview-fixture"; },
    useEffect(callback, deps) {
      const i = hook++, prev = hooks[i];
      if (!prev || !deps || deps.some((value, j) => value !== prev.deps[j])) {
        effects.push(() => { prev?.cleanup?.(); hooks[i] = { deps, cleanup: callback() }; });
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  const fakeWindow = { innerWidth: 1024, innerHeight: 768,
    addEventListener(name, callback) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(callback); },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); },
    dispatchEvent(event) { for (const callback of [...(listeners.get(event.type) ?? [])]) callback(event); },
  };
  class Element { constructor(control = false) { this.control = control; } closest() { return this.control ? {} : null; } }
  const jsx = (type, props) => ({ type, props });
  const dependencies = { react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "react-dom": { createPortal: child => ({ type: "portal", props: { children: child } }) },
    "next/link": { default: "Link" }, "lucide-react": { ArrowUpRight: "ArrowUpRight", Eye: "Eye", X: "X", ChevronLeft: "Prev", ChevronRight: "Next" },
    "@/app/components/ui/platform-icon": { PlatformIcon: "PlatformIcon" },
    "@/app/components/posts/delete-post-button": { DeletePostButton: "DeletePostButton" },
    "@/lib/platform-meta": { PLATFORM_META: { FACEBOOK: { label: "Facebook" }, INSTAGRAM: { label: "Instagram" } } },
  };
  const exported = {};
  vm.runInNewContext(compiled, { exports: exported, document: { body: {} }, window: fakeWindow, Element,
    ResizeObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, at: clock + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    require(name) { assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name); return dependencies[name]; },
  });
  function render() {
    do {
      hook = 0; output = exported.PostPreviewLink(props); hooks[0].current = anchor; hooks[1].current = card;
      if (!effects.length) break;
      while (effects.length) effects.shift()();
    } while (true);
  }
  function all() {
    const result = [];
    function walk(node) { if (Array.isArray(node)) return node.forEach(walk); if (!node || typeof node !== "object") return; result.push(node); walk(node.props?.children); }
    walk(output); return result;
  }
  const link = () => all().find(node => node.props?.["aria-haspopup"]);
  function pointer(control = false, x = 20, y = 30) { return { pointerType: "mouse", target: new Element(control), clientX: x, clientY: y }; }
  function advance(ms) { clock += ms; for (const [id, timer] of [...timers]) if (timer.at <= clock) { timers.delete(id); timer.callback(); render(); } }
  function event(type, target) { fakeWindow.dispatchEvent({ type, target }); render(); }
  render();
  return { render, all, link, pointer, advance, event, props, timers, listeners, anchor,
    get open() { return all().some(node => node.props?.role === "dialog"); },
    get focus() { return focus; }, get closeFocus() { return closeFocus; }, get dragged() { return dragged; },
    unmount() { for (const item of hooks) item?.cleanup?.(); },
  };
}

const hover = fixture();
assert.equal([...hover.listeners.values()].reduce((n, set) => n + set.size, 0), 0, "Idle calendar rows add no global event listeners");
hover.link().props.onPointerEnter(hover.pointer()); hover.render();
hover.advance(999); assert.equal(hover.open, false);
hover.advance(1); assert.equal(hover.open, true, "A stationary cursor opens after exactly 1 second, without a click");
assert.equal(hover.closeFocus, 0, "Hover preview does not steal keyboard focus");
const dialog = hover.all().find(n => n.props?.role === "dialog");
assert.match(dialog.props.className, /w-80/);
assert.equal(dialog.props.style.maxHeight, 420);
assert.equal(dialog.props.style.left, 12, "Card stays inside the viewport near the left edge");
assert.equal(dialog.props.style.top, 190, "Preview clears the trigger with a small gap");
assert.equal(hover.all().find(n => n.type === "DeletePostButton").props.postId, "post-safe", "Deletes target the parent, never a variant id");
assert.ok(hover.all().some(n => n.props?.children === "Text integral\nInclusiv finalul."));
assert.ok(hover.all().some(n => n.type === "img" && n.props.src === "https://media.example/post.jpg"));
assert.ok(!hover.all().some(n => /^(javascript|data):/.test(n.props?.src || "")), "Unsafe media schemes are not rendered");
assert.equal(hover.link().props.title, undefined, "Native tooltip cannot overlap the delayed preview");
hover.link().props.onPointerLeave(); hover.render();
assert.equal(hover.open, true, "Preview stays open while crossing the gap to its controls");
hover.event("scroll", { place: "card" }); assert.equal(hover.open, true, "The preview content scrolls independently");
hover.event("pointerdown", { place: "outside" }); assert.equal(hover.open, false);

const moving = fixture();
moving.link().props.onPointerEnter(moving.pointer()); moving.render(); moving.advance(500);
moving.link().props.onPointerMove(moving.pointer(false, 23, 30)); moving.render();
moving.advance(500); assert.equal(moving.open, false, "Moving the cursor restarts the entire delay");
moving.advance(499); assert.equal(moving.open, false);
moving.advance(1); assert.equal(moving.open, true);

for (const cancel of ["leave", "cancel", "scroll", "click", "drag", "unmount", "control"]) {
  const f = fixture(); f.link().props.onPointerEnter(f.pointer()); f.render(); f.advance(500);
  if (cancel === "leave") f.link().props.onPointerLeave();
  if (cancel === "cancel") f.link().props.onPointerCancel();
  if (cancel === "scroll") f.event("scroll", { place: "page" });
  if (cancel === "click") { let prevented = false; f.link().props.onClick({ preventDefault() { prevented = true; } }); assert.equal(prevented, false, "Ordinary click still navigates"); }
  if (cancel === "drag") { f.link().props.onDragStart({}); assert.equal(f.dragged, 1, "Calendar drag handler is preserved"); }
  if (cancel === "unmount") f.unmount();
  if (cancel === "control") f.link().props.onPointerMove(f.pointer(true));
  f.render(); f.advance(4000); assert.equal(f.open, false, cancel + " cancels a pending preview");
}

const controls = fixture(); controls.link().props.onPointerEnter(controls.pointer(true)); controls.render(); controls.advance(4000);
assert.equal(controls.open, false, "Delete/nested action controls never start the preview");
controls.link().props.onPointerMove(controls.pointer()); controls.render(); controls.advance(1000);
assert.equal(controls.open, true, "Leaving an action control restarts normal hover");

const keyboard = fixture(); let prevented = false;
keyboard.link().props.onKeyDown({ key: "Enter", shiftKey: true, preventDefault() { prevented = true; } }); keyboard.render();
assert.equal(prevented, true); assert.equal(keyboard.open, true); assert.equal(keyboard.closeFocus, 1);
const platformButton = keyboard.all().find(n => n.type === "button" && n.props.children === "Instagram");
platformButton.props.onClick(); keyboard.render();
const video = keyboard.all().find(n => n.type === "video");
assert.equal(video.props.preload, "none"); assert.equal(video.props.autoPlay, undefined);
assert.ok(keyboard.all().some(n => n.props?.children === "Descriere Story"), "Story preview retains the full stored caption too");
assert.equal(keyboard.all().find(n => n.type === "time").props.dateTime, "2026-12-19T13:15:00Z", "The platform's date override wins");
keyboard.event("keydown", undefined); // unrelated key is inert
keyboard.event("pointerdown", { place: "outside" }); assert.equal(keyboard.focus, 1, "Keyboard dismissal returns focus to original row");

const touch = fixture(); touch.link().props.onPointerEnter({ ...touch.pointer(), pointerType: "touch" }); touch.render(); touch.advance(4000);
assert.equal(touch.open, false, "Touch click remains normal navigation, without accidental hold previews");
const touchButton = touch.all().find(n => n.type === "button" && n.props["aria-haspopup"] === "dialog");
touchButton.props.onClick({ detail: 1, currentTarget: touch.anchor }); touch.render();
assert.equal(touch.open, true, "The separate preview action works without hover on touch devices");
touch.all().find(n => n.props?.["data-popover-close"]).props.onClick(); touch.render();
assert.equal(touch.open, false);
const dot = fixture();
dot.props.marker = { id: "timeline-marker-fb", label: "Facebook" };
dot.props.post.status = "PUBLISHING";
dot.anchor.getBoundingClientRect = () => ({ left: 990, right: 1014, top: 700, bottom: 724 });
dot.render(); assert.equal(dot.link().type, "button");
dot.link().props.onClick({detail: 1}); dot.render();
assert.equal(dot.open, true, "Tapping a timeline dot opens its card immediately");
const timelineCard = dot.all().find(n => n.props?.role === "dialog");
assert.equal(timelineCard.props.style.top, 270, "Card flips above a low marker");
assert.equal(timelineCard.props.style.left, 692, "Card avoids right overflow");
assert.equal(timelineCard.props.className, dialog.props.className, "Every preview uses the same compact card");
assert.ok(!dot.all().some(n => n.type === "DeletePostButton"), "Publishing posts cannot be deleted from previews");
dot.link().props.onClick({detail: 1}); dot.render(); assert.equal(dot.open, false);

// Use the real React provider, including the default for a missing workspace.
const buttons = {};
const buttonCode = ts.transpileModule(fs.readFileSync("app/components/posts/delete-post-button.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const deps = {
  "react": require("react"), "react/jsx-runtime": require("react/jsx-runtime"),
  "lucide-react": { Trash2: () => null }, "next/navigation": { useRouter: () => ({}) },
  "@/app/components/ui/toast": { useToast: () => ({}) },
};
vm.runInNewContext(buttonCode, { exports: buttons, require: name => deps[name] });
const { renderToStaticMarkup } = require("react-dom/server");
for (const mode of ["card", "icon", "compact"]) {
  const control = deps.react.createElement(buttons.DeletePostButton, { mode, title: "Test", postId: "test" });
  const render = canDelete => renderToStaticMarkup(deps.react.createElement(buttons.PostPermissions, { canDelete }, control));
  assert.equal(renderToStaticMarkup(control), "", "No workspace must fail closed");
  assert.equal(render(false), "", "Read-only members never see the delete action");
  assert.match(render(true), /Șterge postarea/);
}
console.log("Compact post previews passed: stationary hover, marker, mobile, keyboard, bounds, permissions and media.");
