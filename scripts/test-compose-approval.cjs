// Exercise the real composer with a local hook harness, a fake uploader and a recording API.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

function load(file, deps = {}, request) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  new Function("exports", "require", "fetch", outputText)(exports, name => {
    assert.ok(Object.hasOwn(deps, name), "Unexpected dependency " + name);
    return deps[name];
  }, request);
  return exports;
}

const time = load("lib/editorial-time.ts");
assert.equal(time.toBucharestInput(null), "");
assert.equal(time.toBucharestInput("2027-01-04T16:30:00Z"), "2027-01-04T18:30");
assert.equal(time.fromBucharestInput("2027-07-04T18:30"), "2027-07-04T15:30:00.000Z");
for (const date of ["2027-03-28T03:30", "2027-10-31T03:30", "2027-02-29T12:00", ""]) {
  assert.equal(time.fromBucharestInput(date), null);
}

function fixture(campaignId = null) {
  const state = [], requests = [], routes = [];
  let index;
  const { Composer } = load("app/components/composer/composer.tsx", {
    react: {
      useEffect() {}, useMemo: fn => fn(),
      useRef(initial) {
        const n = index++;
        if (!(n in state)) state[n] = { current: initial };
        return state[n];
      },
      useState(initial) {
        const n = index++;
        if (!(n in state)) state[n] = typeof initial === "function" ? initial() : initial;
        return [state[n], value => { state[n] = typeof value === "function" ? value(state[n]) : value; }];
      },
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/navigation": { useRouter: () => ({ push: route => routes.push(route) }) },
    "@/lib/platform-meta": load("lib/platform-meta.ts"),
    "@/lib/editorial-format": load("lib/editorial-format.ts"),
    "@/lib/editorial-time": time,
    "@/app/components/ui/platform-icon": { PlatformIcon: () => null },
    "@/app/components/composer/platform-preview": { PlatformPreview: () => null },
    "@/app/components/composer/emoji-picker": { EmojiPicker: () => null },
    "@/app/components/composer/dictation-button": { DictationButton: () => null },
    "@/app/components/composer/media-uploader": load("app/components/composer/media-uploader.tsx", {
      "react/jsx-runtime": require("react/jsx-runtime"),
      "lucide-react": { CloudUpload: () => null, LoaderCircle: () => null },
      react: { useRef: current => ({ current }), useState: initial => [initial, () => {}], useId: () => "media" },
    }),
    "@vercel/blob/client": { upload: async name => ({ url: "https://example.test/" + name }) },
  }, async (url, opts) => {
    requests.push([url, JSON.parse(opts.body)]);
    return { ok: true, json: async () => ({ post: { id: "draft", status: "DRAFT" } }) };
  });
  const accounts = ["FACEBOOK", "INSTAGRAM", ...(campaignId ? ["GOOGLE_BUSINESS", "TIKTOK"] : [])]
    .map(platform => ({ id: platform, platform, accountName: platform }));
  function find(predicate) {
    index = 0;
    function walk(node) {
      if (Array.isArray(node)) return node.map(walk).find(Boolean);
      if (!node?.props) return;
      if (predicate(node)) return node;
      return walk(typeof node.type === "function" ? node.type(node.props) : node.props.children);
    }
    return walk(Composer({ workspaceId: "w", accounts, campaignId }))?.props;
  }
  const button = label => find(n => n.type === "button" &&
    (n.props["aria-label"] === label || [n.props.children].flat().includes(label)));
  return {
    button, requests, routes,
    microphone: () => find(n => n.type.name === "DictationButton"),
    date: value => find(n => n.props.id === "compose-schedule").onChange({ target: { value } }),
    upload: (...names) => find(n => n.type.name === "MediaUploader").onUpload(names.map(name => ({ name, type: "image/jpeg" }))),
    save: () => button("Salvează ciorna și verifică").onClick(),
  };
}

(async () => {
  const gallery = fixture();
  assert.ok(gallery.button("Publică acum"));
  await gallery.upload("1.jpg", "2.jpg", "3.jpg");
  assert.equal(gallery.button("Publică acum"), undefined);
  gallery.button("Mută fotografia 2 la stânga").onClick();
  gallery.date("2027-03-28T03:30");
  await gallery.save();
  assert.equal(gallery.requests.length, 0);
  gallery.date("2027-01-04T18:30");
  gallery.date("2027-01-04T19:30");
  await gallery.save();
  const [[url, payload]] = gallery.requests;
  assert.equal(url, "/api/posts");
  assert.equal(payload.proposedAt, "2027-01-04T17:30:00.000Z");
  assert.ok(!("scheduledAt" in payload));
  assert.equal(payload.variants.length, 2);
  for (const v of payload.variants) {
    assert.deepEqual(v.mediaUrls.map(s => s.split("/").pop()), ["2.jpg", "1.jpg", "3.jpg"]);
    assert.ok(!("scheduledAt" in v));
  }
  assert.deepEqual(gallery.routes, ["/dashboard/posts/draft"]);

  const story = fixture();
  story.button("Story").onClick();
  assert.equal(story.button("Publică acum"), undefined);
  await story.save();
  assert.equal(story.requests.length, 0);
  await story.upload("one.jpg");
  await story.save();
  assert.ok(story.requests[0][1].variants.every(v => v.publishFormat === "STORY" && !v.content));
  assert.ok(!("scheduledAt" in story.requests[0][1]));

  const campaign = fixture("campaign");
  await campaign.upload("one.jpg");
  assert.equal(campaign.button("Publică acum"), undefined);
  await campaign.save();
  assert.deepEqual(campaign.requests[0][1].variants.map(v => v.platform), ["FACEBOOK", "INSTAGRAM"]);
  const voice = fixture();
  voice.microphone().onTextChange(current => current + "Text dictat în română.");
  voice.microphone().onActiveChange(true);
  assert.equal(voice.button("Salvează ca ciornă").disabled, true);
  assert.equal(voice.button("Publică acum").disabled, true);
  await voice.button("Salvează ca ciornă").onClick();
  assert.equal(voice.requests.length, 0, "The submit handler also blocks while dictation is active");
  voice.microphone().onActiveChange(false);
  await voice.button("Salvează ca ciornă").onClick();
  assert.ok(voice.requests[0][1].variants.every(v => v.content === "Text dictat în română."));
  console.log("Composer approval tests passed. No network or database access.");
})().catch(err => { console.error(err); process.exitCode = 1; });
