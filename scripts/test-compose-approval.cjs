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
const format = load("lib/editorial-format.ts");
assert.equal(time.toBucharestInput(null), "");
assert.equal(time.toBucharestInput("2027-01-04T16:30:00Z"), "2027-01-04T18:30");
assert.equal(time.fromBucharestInput("2027-07-04T18:30"), "2027-07-04T15:30:00.000Z");
for (const date of ["2027-03-28T03:30", "2027-10-31T03:30", "2027-02-29T12:00", ""]) {
  assert.equal(time.fromBucharestInput(date), null);
}

function fixture(campaignId = null, { editor, accounts: sourceAccounts, conflict } = {}) {
  const state = [], requests = [], routes = [], replacements = [];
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
    "next/navigation": { useRouter: () => ({
      push: route => routes.push(route), replace: route => replacements.push(route), refresh() {},
    }) },
    "@/lib/platform-meta": load("lib/platform-meta.ts"),
    "@/lib/editorial-format": format,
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
    requests.push([url, JSON.parse(opts.body), opts.method, opts.headers["Content-Type"]]);
    if (conflict) return { ok: false, json: async () => ({ error: "Stale editor" }) };
    if (editor) return { ok: true, json: async () => ({ id: editor.mode === "copy" ? "new-copy" : editor.id }) };
    return { ok: true, json: async () => ({ post: { id: "draft", status: "DRAFT" } }) };
  });
  const accounts = sourceAccounts ?? ["FACEBOOK", "INSTAGRAM", ...(campaignId ? ["GOOGLE_BUSINESS", "TIKTOK"] : [])]
    .map(platform => ({ id: platform, platform, accountName: platform }));
  function find(predicate) {
    index = 0;
    function walk(node) {
      if (Array.isArray(node)) return node.map(walk).find(Boolean);
      if (!node?.props) return;
      if (predicate(node)) return node;
      return walk(typeof node.type === "function" ? node.type(node.props) : node.props.children);
    }
    return walk(Composer({ workspaceId: "w", accounts, campaignId, editor }))?.props;
  }
  const button = label => find(n => n.type === "button" &&
    (n.props["aria-label"] === label || [n.props.children].flat().includes(label)));
  return {
    find, button, requests, routes, replacements,
    microphone: () => find(n => n.type.name === "DictationButton"),
    date: value => find(n => n.props.id === "compose-schedule").onChange({ target: { value } }),
    upload: (...names) => find(n => n.type.name === "MediaUploader").onUpload(names.map(name => ({ name, type: "image/jpeg" }))),
    save: () => button(editor?.mode === "copy" ? "Salvează copia ca ciornă" : "Salvează ciorna și verifică").onClick(),
  };
}

// Use the real server page to derive each editor's props. Mock reads only.
const channels = [
  { platform: "FACEBOOK", id: "another-page", accountName: "Other Page" },
  { platform: "FACEBOOK", id: "fb", accountName: "Original Page" },
  { platform: "INSTAGRAM", id: "ig", accountName: "Original Instagram" },
  { platform: "GOOGLE_BUSINESS", id: "gb", accountName: "Unselected" },
];
const source = {
  id: "source", status: "SCHEDULED", title: "Titlu inițial", campaignId: "campaign", useSameContent: true,
  updatedAt: new Date("2026-12-01T00:00:00Z"), scheduledAt: new Date("2027-01-04T16:30:00Z"),
  variants: [
    { platform: "FACEBOOK", accountId: "fb", content: "FB #test", contentTags: ["Original"],
      mediaUrls: ["https://example.test/first.jpg", "https://example.test/second.jpg"],
      publishFormat: "POST", status: "PENDING", scheduledAt: new Date("2027-01-04T16:45:00Z") },
    { platform: "INSTAGRAM", accountId: "ig", content: "Alt text", contentTags: ["Testimonial"],
      mediaUrls: ["https://example.test/photo.jpg"], publishFormat: "POST", status: "PENDING" },
  ],
};

async function editorPage(post, { copy, role = "OWNER", approver = true } = {}) {
  const page = load("app/dashboard/posts/[id]/edit/page.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: "a" },
    "next/navigation": { notFound() { throw Error("not-found"); }, redirect(path) { throw Error("redirect " + path); } },
    "@/app/components/composer/composer": { Composer: "editor" },
    "@/app/components/ui/page-header": { PageHeader: "header" },
    "@/lib/session": {
      getCurrentUser: async () => ({ userId: "owner" }),
      getActiveWorkspaceMember: async () => ({ workspaceId: "w", role }),
    },
    "@/lib/editorial-approval": { canApprovePost: async () => approver },
    "@/lib/editorial-format": format,
    "@/lib/prisma": { prisma: {
      post: { findUnique: async ({ where }) => { assert.deepEqual(where, { id: "source", workspaceId: "w" }); return post; } },
      connectedAccount: { findMany: async ({ where }) => { assert.deepEqual(where, { workspaceId: "w", isActive: true }); return channels; } },
      campaign: { findMany: async ({ where }) => { assert.deepEqual(where, { workspaceId: "w" }); return [{ id: "campaign", name: "Example" }]; } },
    } },
  });
  const tree = await page.default({ params: Promise.resolve({ id: "source" }), searchParams: Promise.resolve({ copy }) });
  const props = tree.props.children.find(child => child.type === "editor").props;
  assert.equal(props.workspaceId, "w");
  return props;
}

const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { PostDetail } = load("app/components/posts/post-detail.tsx", {
  react: React, "react/jsx-runtime": require("react/jsx-runtime"),
  "next/navigation": { useRouter: () => ({}) },
  "next/link": { default: ({ href, children }) => React.createElement("a", { href }, children) },
  "@/lib/platform-meta": load("lib/platform-meta.ts"),
  "@/lib/editorial-time": time, "@/lib/editorial-format": format,
  "@/lib/manual-draft": load("lib/manual-draft.ts"),
  "@/app/components/ui/platform-icon": { PlatformIcon: () => null },
  "@/app/components/ui/status-badge": { StatusBadge: () => null },
  "./post-review-content": { PostReviewContent: () => null },
  "./facebook-text-editor": { FacebookTextEditor: () => null },
});
function detailLinks(post, canApprove = true, canEdit = true) {
  const variants = post.variants.map(v => ({ ...v, id: v.accountId, account: { accountName: v.accountId } }));
  const html = renderToStaticMarkup(React.createElement(PostDetail, { post: { ...post, variants }, canApprove, canEdit }));
  return [...html.matchAll(/href="(\/dashboard\/posts\/source\/edit[^"]*)"/g)].map(match => match[1]).sort();
}

function assertOnlyDraft(ui, mode, destination) {
  assert.equal(ui.requests.length, 1);
  const [[url, body, method, contentType]] = ui.requests;
  assert.equal(url, "/api/posts/source/edit");
  assert.equal(method, "POST");
  assert.equal(contentType, "application/json");
  assert.equal(body.mode, mode);
  assert.equal(body.expectedUpdatedAt, source.updatedAt.toISOString());
  assert.equal(body.workspaceId, "w");
  for (const data of [body, ...body.variants]) {
    for (const key of ["status", "scheduledAt", "publishNow", "approveSchedule", "externalPostId", "publishedAt"]) {
      assert(!Object.hasOwn(data, key), "A draft must not carry " + key);
    }
  }
  assert.deepEqual(ui.routes, []);
  assert.deepEqual(ui.replacements, ["/dashboard/posts/" + destination]);
  return body;
}

async function testEditor() {
  const published = { ...source, status: "PUBLISHED", variants: source.variants.map(v => ({
    ...v, status: "PUBLISHED", publishedAt: new Date(), externalPostId: "remote-" + v.accountId,
  })) };
  const editPath = "/dashboard/posts/source/edit", copyPath = editPath + "?copy=1";
  assert.deepEqual(detailLinks(source), [editPath, copyPath]);
  assert.deepEqual(detailLinks(source, false), [copyPath]);
  assert.deepEqual(detailLinks(source, false, false), []);
  assert.deepEqual(detailLinks(published), [copyPath]);
  for (const variants of [
    [source.variants[0], { ...source.variants[0], accountId: "another-page", content: "Other caption" }],
    [source.variants[0], { ...source.variants[1], publishFormat: "STORY" }],
  ]) {
    const unsupported = { ...source, variants };
    assert.deepEqual(detailLinks(unsupported), [], "Do not offer a lossy edit or copy");
    for (const copy of [undefined, "1"]) {
      await assert.rejects(editorPage(unsupported, { copy }), /redirect .*source/);
    }
  }
  await assert.rejects(editorPage(source, { role: "VIEWER" }), /not-found/);
  await assert.rejects(editorPage(source, { approver: false }), /redirect .*source/);
  await assert.rejects(editorPage(published, { copy: "false" }), /redirect .*source/);
  await assert.rejects(editorPage({ ...source, status: "PUBLISHING" }, { copy: "1" }), /redirect .*source/);
  const props = await editorPage(source);
  assert.equal(props.editor.mode, "edit");
  assert.equal(props.editor.scheduled, true);
  assert.equal(props.editor.overrides, true);
  const ui = fixture(props.campaignId, props);
  const change = (field, value) => field.onChange({ target: { value } });
  const select = value => ui.find(n => n.type === "select" && n.props.value === value);
  const title = ui.find(n => n.type === "input" && n.props.value === source.title);
  assert(title && select("campaign") && select("fb"), "Prefill the title, campaign and original account, even when it is second");
  assert.equal(ui.find(n => n.props.id === "compose-schedule").value, "2027-01-04T18:30");
  assert.equal(ui.button("Același conținut pe toate platformele")["aria-checked"], false,
    "Never flatten different variants even when legacy useSameContent is true");
  assert.equal(ui.button("Publică acum"), undefined);
  assert.equal(ui.button("Programează"), undefined);
  assert.equal(ui.find(n => n.type === "textarea").value, "FB #test");
  assert.deepEqual(ui.find(n => n.type.name === "MediaUploader").mediaUrls, source.variants[0].mediaUrls);
  assert.equal(ui.button("Salvează ciorna și verifică").disabled, true);
  await ui.save();
  assert.equal(ui.requests.length, 0, "Handler must guard scheduled changes as well as disabling the button");
  change(title, " Noul titlu ");
  change(select("campaign"), "");
  change(select("fb"), "another-page");
  ui.button("Mută fotografia 2 la stânga").onClick();
  ui.find(n => n.type === "button" && n.props["aria-pressed"] === undefined &&
    [n.props.children].flat().includes("Instagram")).onClick();
  assert.equal(ui.find(n => n.type === "textarea").value, "Alt text");
  assert.deepEqual(ui.find(n => n.type.name === "MediaUploader").mediaUrls, source.variants[1].mediaUrls);
  change(ui.find(n => n.type === "textarea"), "Editat #nou");
  ui.find(n => n.type === "input" && n.props.type === "checkbox").onChange({ target: { checked: true } });
  ui.date("2027-03-28T03:30");
  await ui.save();
  assert.equal(ui.requests.length, 0, "DST gaps must not create invalid draft times");
  ui.date("2027-07-04T18:30");
  await ui.save();
  const edited = assertOnlyDraft(ui, "edit", "source");
  assert.equal(edited.confirmUnschedule, true);
  assert.equal(edited.title, "Noul titlu");
  assert.equal(edited.campaignId, null);
  assert.equal(edited.useSameContent, false);
  assert.equal(edited.proposedAt, "2027-07-04T15:30:00.000Z");
  assert.deepEqual(edited.variants.map(v => v.accountId), ["another-page", "ig"]);
  assert.deepEqual(edited.variants.map(v => v.content), ["FB #test", "Editat #nou"]);
  assert.deepEqual(edited.variants[0].mediaUrls, [...source.variants[0].mediaUrls].reverse());
  assert.deepEqual(edited.variants[1].mediaUrls, source.variants[1].mediaUrls);
  assert.deepEqual(edited.variants.map(v => v.contentTags), source.variants.map(v => v.contentTags));

  const copyProps = await editorPage(published, { copy: "1" });
  assert.equal(copyProps.editor.scheduled, false);
  assert.equal(copyProps.editor.overrides, false);
  const copy = fixture(copyProps.campaignId, copyProps);
  assert.equal(copy.find(n => n.props.id === "compose-schedule").value, "");
  assert.equal(copy.button("Publică acum"), undefined);
  await copy.save();
  const copied = assertOnlyDraft(copy, "copy", "new-copy");
  assert.equal(copied.confirmUnschedule, false);
  assert.equal(copied.proposedAt, null);
  assert.equal(copied.title, source.title);
  assert.equal(copied.campaignId, source.campaignId);
  for (const key of ["accountId", "content", "mediaUrls", "publishFormat", "contentTags"]) {
    assert.deepEqual(copied.variants.map(v => v[key]), source.variants.map(v => v[key]));
  }

  const single = await editorPage({ ...source, status: "DRAFT", campaignId: null, scheduledAt: null,
    variants: [{ ...source.variants[0], mediaUrls: [], scheduledAt: null }] });
  const draft = fixture(null, { ...single, conflict: true });
  assert.equal(draft.button("Publică acum"), undefined, "Editor never publishes, even plain text without a campaign");
  assert.equal(draft.button("Facebook")["aria-pressed"], true);
  assert.equal(draft.button("Instagram")["aria-pressed"], false);
  assert.equal(draft.button("Același conținut pe toate platformele")["aria-checked"], true);
  change(draft.find(n => n.type === "textarea"), "Preserve draft");
  await draft.save();
  assert(draft.find(n => n.props.role === "alert" && n.props.children === "Stale editor"));
  assert.equal(draft.find(n => n.type === "textarea").value, "Preserve draft");
  assert.deepEqual([...draft.routes, ...draft.replacements], []);
  assert.equal(draft.requests.length, 1, "Do not retry stale writes");
  const disconnected = fixture(null, { ...single, accounts: channels.filter(a => a.id !== "fb") });
  await disconnected.save();
  assert.equal(disconnected.requests.length, 0, "Do not silently substitute another Facebook account");

  const updated = fixture(null, single);
  change(updated.find(n => n.type === "textarea"), "Fresh story note");
  await updated.upload("private-file-name.jpg");
  updated.button("Story").onClick();
  updated.button("Instagram").onClick();
  updated.button("Același conținut pe toate platformele").onClick();
  assert.equal(updated.find(n => n.type === "textarea").value, "Fresh story note");
  assert.equal(updated.button("Publică acum"), undefined);
  await updated.save();
  const changedStory = assertOnlyDraft(updated, "edit", "source");
  assert.deepEqual(changedStory.variants.map(v => v.accountId), ["fb", "ig"]);
  for (const v of changedStory.variants) {
    assert.equal(v.publishFormat, "STORY");
    assert.equal(v.content, "Fresh story note");
    assert.deepEqual(v.hashtags, []);
    assert.equal(v.mediaUrls.length, 1);
    assert.match(v.mediaUrls[0], /^https:\/\/example\.test\/post-edits\/w\/[0-9a-f-]+\.jpg$/);
  }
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
  await testEditor();
  console.log("Composer approval and edit/copy tests passed. No network or database access.");
})().catch(err => { console.error(err); process.exitCode = 1; });
