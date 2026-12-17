// UI-only fixtures: no Blob upload, browser permissions or network requests.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");

const compiled = ts.transpileModule(fs.readFileSync("app/components/composer/media-uploader.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture(overrides = {}) {
  const hooks = [], uploads = [], changes = [];
  let hook = 0, output, clicks = 0;
  const input = { click() { clicks++; } };
  const props = { mediaUrls: [], meta: false, story: false, uploading: false,
    onUpload: async files => { uploads.push(files); }, onChange: urls => changes.push(urls), ...overrides };
  const react = {
    useRef(value) { const i = hook++; return hooks[i] ??= { current: value }; },
    useState(value) { const i = hook++; if (!(i in hooks)) hooks[i] = value; return [hooks[i], next => { hooks[i] = typeof next === "function" ? next(hooks[i]) : next; }]; },
    useId() { hook++; return "media-help"; },
  };
  const jsx = (type, props) => ({ type, props });
  const exported = {};
  const dependencies = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "lucide-react": { CloudUpload() {}, LoaderCircle() {} } };
  vm.runInNewContext(compiled, { exports: exported, Error, require: name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name); return dependencies[name];
  } });
  function render(patch) {
    Object.assign(props, patch);
    hook = 0; output = exported.MediaUploader(props);
    hooks[0].current = input;
    return output;
  }
  function all() {
    const result = [];
    function walk(node) { if (Array.isArray(node)) return node.forEach(walk); if (!node || typeof node !== "object") return; result.push(node); walk(node.props?.children); }
    walk(output); return result;
  }
  const find = predicate => { const result = all().find(predicate); assert.ok(result, "Expected rendered element"); return result; };
  const zone = () => find(node => node.props?.["data-media-dropzone"]);
  const button = () => find(node => node.type === "button" && node.props["aria-busy"] !== undefined);
  const picker = () => find(node => node.type === "input");
  async function flush() { await new Promise(resolve => setImmediate(resolve)); render(); }
  render();
  return { render, find, all, zone, button, picker, flush, uploads, changes, get clicks() { return clicks; } };
}

function transfer(files = [], types = ["Files"]) {
  return { dataTransfer: { files, types, dropEffect: "" }, prevented: 0, preventDefault() { this.prevented++; } };
}
const jpeg = { name: "imagine.jpg", type: "image/jpeg", size: 1024 };
const movie = { name: "video.mp4", type: "video/mp4", size: 2048 };
const zip = { name: "campanie.zip", type: "application/zip", size: 1024 };

(async () => {
  const clicked = fixture();
  clicked.button().props.onClick();
  assert.equal(clicked.clicks, 1, "Keyboard/click button opens the original file input");
  assert.equal(clicked.picker().props.multiple, true);
  assert.equal(clicked.picker().props.accept, "image/jpeg,image/png,image/webp,video/mp4,video/quicktime");
  const selection = { currentTarget: { files: [jpeg], value: "imagine.jpg" } };
  clicked.picker().props.onChange(selection);
  await clicked.flush();
  assert.equal(clicked.uploads.length, 1);
  assert.equal(clicked.uploads[0][0], jpeg);
  assert.equal(selection.currentTarget.value, "", "Picking the same file after an error remains possible");

  const dropped = fixture();
  const drag = transfer([jpeg]);
  dropped.zone().props.onDragEnter(drag); dropped.zone().props.onDragEnter(drag); dropped.render();
  assert.equal(dropped.zone().props["data-drag-active"], true);
  dropped.zone().props.onDragLeave(drag); dropped.render();
  assert.equal(dropped.zone().props["data-drag-active"], true, "Moving between child labels/icons cannot flicker the drop state");
  dropped.zone().props.onDragLeave(drag); dropped.render();
  assert.equal(dropped.zone().props["data-drag-active"], false);
  dropped.zone().props.onDragOver(drag);
  assert.equal(drag.dataTransfer.dropEffect, "copy");
  dropped.zone().props.onDrop(drag); await dropped.flush();
  assert.equal(dropped.uploads.length, 1);
  assert.equal(dropped.uploads[0][0], jpeg, "Drop and picker call the same upload callback with original File objects");

  const rejected = fixture();
  rejected.zone().props.onDrop(transfer([jpeg, zip])); await rejected.flush();
  assert.equal(rejected.uploads.length, 0, "A mixed unsupported batch cannot partially upload");
  assert.match(rejected.find(node => node.props?.role === "alert").props.children, /campanie\.zip/);
  rejected.zone().props.onDrop(transfer([{ ...movie, size: 500 * 1024 * 1024 + 1 }])); await rejected.flush();
  assert.equal(rejected.uploads.length, 0);
  assert.match(rejected.find(node => node.props?.role === "alert").props.children, /500 MB/);
  const link = transfer([], ["text/uri-list"]);
  rejected.zone().props.onDrop(link); await rejected.flush();
  assert.equal(link.prevented, 1, "Link drops do not navigate away from unsaved content");
  assert.match(rejected.find(node => node.props?.role === "alert").props.children, /nu linkuri/);

  let finish, calls = 0;
  const pending = fixture({ onUpload: () => { calls++; return new Promise(resolve => { finish = resolve; }); } });
  const originalDrop = pending.zone().props.onDrop;
  originalDrop(transfer([jpeg])); originalDrop(transfer([movie]));
  pending.render();
  assert.equal(calls, 1, "Rapid drops cannot start duplicate uploads before React rerenders");
  assert.equal(pending.button().props.disabled, true);
  assert.equal(pending.button().props["aria-busy"], true);
  finish("Limita galeriei a fost atinsă."); await pending.flush();
  assert.equal(pending.button().props.disabled, false);
  assert.match(pending.find(node => node.props?.role === "alert").props.children, /Limita galeriei/);

  const failed = fixture({ onUpload: async () => { throw new Error("Încărcare întreruptă"); } });
  failed.zone().props.onDrop(transfer([jpeg])); await failed.flush();
  assert.match(failed.find(node => node.props?.role === "alert").props.children, /întreruptă/);
  for (const condition of [{ uploading: true }, { disabled: true }, { meta: true, story: true, mediaUrls: ["story.jpg"] }]) {
    const locked = fixture(condition);
    const event = transfer([jpeg]); locked.zone().props.onDrop(event); await locked.flush();
    assert.equal(event.prevented, 1);
    assert.equal(locked.uploads.length, 0);
    assert.equal(locked.button().props.disabled, true);
  }
  const story = fixture({ meta: true, story: true });
  assert.equal(story.picker().props.multiple, false);
  assert.equal(story.picker().props.accept, "image/jpeg,video/mp4,video/quicktime");
  story.zone().props.onDrop(transfer([{ ...jpeg, name: "story.png", type: "image/png" }])); await story.flush();
  assert.equal(story.uploads.length, 0, "Drop cannot bypass the Story picker's allowed types");

  const gallery = fixture({ meta: true, mediaUrls: ["a.jpg", "b.jpg"] });
  assert.equal(gallery.picker().props.accept, "image/jpeg");
  gallery.find(node => node.props?.["aria-label"] === "Mută fotografia 2 la stânga").props.onClick();
  assert.equal(JSON.stringify(gallery.changes[0]), JSON.stringify(["b.jpg", "a.jpg"]));
  gallery.find(node => node.props?.["aria-label"] === "Elimină fișierul 2").props.onClick();
  assert.equal(JSON.stringify(gallery.changes[1]), JSON.stringify(["a.jpg"]));
  console.log("Composer media dropzone passed: picker/drop parity, drag nesting, MIME/size/format limits, no duplicate uploads, inline failures and thumbnail ordering/removal. No network or uploads.");
})().catch(error => { console.error(error); process.exitCode = 1; });
