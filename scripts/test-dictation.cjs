// Fake recognition only: this test never requests microphone access or sends audio.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, dependencies = {}, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = {};
  vm.runInNewContext(compiled.outputText, { exports: result, ...globals, require: name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  } });
  return result;
}
const timers = new Map();
let timerId = 0;
const api = load("lib/dictation.ts", {}, {
  setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
});
const instances = [];
class Recognition {
  constructor() { instances.push(this); this.starts = this.stops = this.aborts = 0; }
  start() { this.starts++; this.onstart?.(); }
  stop() { this.stops++; }
  abort() { this.aborts++; }
  result(index, values) { this.onresult?.({ resultIndex: index, results: values.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } })) }); }
}

const transcripts = [], phases = [], errors = [];
const session = api.createDictationController(Recognition, {
  onTranscript: value => transcripts.push(value), onPhase: phase => phases.push(phase), onError: message => errors.push(message),
});
const first = instances.at(-1);
assert.equal(first.starts, 0, "Constructing a button/session cannot start microphone access");
assert.equal(first.lang, "ro-RO");
session.start(); session.start();
assert.equal(first.starts, 1);
first.result(0, [["aproximare", false]]);
assert.equal(transcripts.length, 0, "Interim hypotheses do not overwrite or append to saved text");
first.result(0, [["Bună ziua", true]]);
first.result(0, [["Bună ziua", true]]);
first.result(1, [["Bună ziua", true], ["prieteni", true]]);
assert.deepEqual(transcripts, ["Bună ziua", "prieteni"], "Final result indices are committed once");
session.stop();
assert.equal(phases.at(-1), "stopping", "Submit remains blocked until the last result and end event");
first.result(2, [["Bună ziua", true], ["prieteni", true], ["din Zalău", true]]);
first.onend();
assert.equal(phases.at(-1), "idle");
assert.deepEqual(transcripts, ["Bună ziua", "prieteni", "din Zalău"]);
assert.equal(timers.size, 0);

const ignored = [];
const aborting = api.createDictationController(Recognition, { onTranscript: value => ignored.push(value), onPhase() {}, onError() {} });
aborting.start();
const aborted = instances.at(-1), late = aborted.onresult;
aborting.abort();
late({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Din alt client" } }] });
assert.equal(ignored.length, 0, "Late recognition events are discarded after an editor/workspace unmount");
assert.equal(aborted.aborts, 1);
assert.equal(aborted.onresult, null);

const denied = api.createDictationController(Recognition, { onTranscript: value => transcripts.push(value), onPhase() {}, onError: value => errors.push(value) });
denied.start(); instances.at(-1).onerror({ error: "not-allowed" });
assert.ok(errors.at(-1).includes("refuzat"));
assert.equal(transcripts.length, 3, "Permission errors preserve every previously transcribed word");
const stalled = api.createDictationController(Recognition, { onTranscript() {}, onPhase() {}, onError() {} });
stalled.start(); stalled.stop();
for (const fn of [...timers.values()]) fn();
assert.equal(instances.at(-1).aborts, 1, "A browser that never emits end is eventually stopped");
assert.equal(timers.size, 0);

assert.deepEqual({ ...api.insertDictatedText("Salut, prietene!", "lume", 7, 15) }, { value: "Salut, lume!", caret: 11 });
assert.equal(api.insertDictatedText("Text existent", "cuvinte noi", 13).value, "Text existent cuvinte noi");
assert.equal(api.insertDictatedText("Prima linie\n", "A doua linie", 12).value, "Prima linie\nA doua linie");
assert.equal(api.insertDictatedText("Bună", ",", 4).value, "Bună,");
assert.equal(api.insertDictatedText("Păstrat", "  ", 0).value, "Păstrat");

function componentFixture(support = true, lagDOM = false) {
  const state = [], effects = [], documentListeners = new Map(), frames = new Map();
  let hook = 0, dirty = false, props, output;
  const textarea = { value: "Text inițial", selectionStart: 12, selectionEnd: 12, tagName: "TEXTAREA", isConnected: true,
    focus() {}, setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
  };
  const textareaRef = { current: textarea }, changes = [];
  let currentText = textarea.value;
  const doc = { hidden: false, addEventListener: (name, fn) => documentListeners.set(name, fn), removeEventListener: name => documentListeners.delete(name) };
  const fakeReact = {
    useRef(initial) { const i = hook++; return state[i] ??= { current: initial }; },
    useState(initial) { const i = hook++; if (!(i in state)) state[i] = initial; return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; dirty = true; }]; },
    useEffect(fn, deps) {
      const i = hook++, before = state[i];
      if (!before || deps.some((item, n) => item !== before.deps[n])) effects.push(() => { before?.cleanup?.(); state[i] = { deps, cleanup: fn() }; });
    },
  };
  const { DictationButton } = load("app/components/composer/dictation-button.tsx", {
    react: fakeReact, "react/jsx-runtime": require("react/jsx-runtime"), "@/lib/dictation": api,
  }, {
    window: support ? { webkitSpeechRecognition: Recognition } : {}, document: doc,
    requestAnimationFrame: fn => { const id = frames.size + 1; frames.set(id, fn); return id; }, cancelAnimationFrame: id => frames.delete(id),
  });
  props = { textareaRef, onTextChange: update => { currentText = update(currentText); if (!lagDOM) textarea.value = currentText; }, onActiveChange: value => changes.push(value) };
  function render(patch) {
    props = { ...props, ...patch };
    do { dirty = false; hook = 0; output = DictationButton(props); while (effects.length) effects.shift()(); } while (dirty);
    return output.props.children[0].props;
  }
  return { textarea, changes, doc, render, click() { const button = render(); assert.equal(button.disabled, false); button.onClick(); render(); },
    focus(target) { documentListeners.get("focusin")({ target }); render(); },
    frame() { for (const [id, fn] of [...frames]) { frames.delete(id); fn(); } },
    commit() { textarea.value = currentText; },
    unmount() { state.forEach(value => value?.cleanup?.()); },
  };
}

const button = componentFixture();
button.click();
assert.equal(button.changes.at(-1), true);
const listening = instances.at(-1);
listening.result(0, [["cuvinte rostite", true]]);
button.frame();
assert.equal(button.textarea.value, "Text inițial cuvinte rostite");
assert.equal(button.textarea.selectionStart, button.textarea.value.length);
button.focus({ tagName: "INPUT" });
assert.equal(listening.aborts, 1);
assert.equal(button.changes.at(-1), false);
button.click();
button.unmount();
assert.equal(instances.at(-1).aborts, 1, "Component cleanup stops recognition before another client mounts");
const busy = componentFixture(); busy.click(); busy.render({ disabled: true });
assert.equal(instances.at(-1).aborts, 1);
assert.equal(busy.changes.at(-1), false);
busy.unmount();
const rapid = componentFixture(true, true);
rapid.click();
instances.at(-1).result(0, [["prima frază", true]]);
instances.at(-1).result(1, [["prima frază", true], ["a doua frază", true]]);
rapid.commit(); rapid.frame();
assert.equal(rapid.textarea.value, "Text inițial prima frază a doua frază", "Several final events before a React DOM commit preserve word order and existing text");
assert.equal(rapid.textarea.selectionStart, rapid.textarea.value.length);
rapid.unmount();
assert.equal(componentFixture(false).render().disabled, true, "Unsupported browsers keep the editor usable without starting audio");
console.log("Dictation: explicit start, Romanian, final-only dedupe, caret insertion, final flush, denial, focus/unmount/busy cleanup passed. No microphone used.");
