// Run with node scripts/test-meta-formats.cjs. No HTTP, tokens, timers or DB are used.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { test } = require("node:test");

const token = "fake-test-token";
const photos = Array.from({ length: 10 }, (_, i) => `https://media.example/${i}.jpg?size=original`);
const video = "https://media.example/clip.MP4?v=1";
const caption = "Proiectele noastre · Zalău";
const original = readFileSync("lib/publishers/meta.ts", "utf8");
const { outputText } = ts.transpileModule(original, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
});

function fixture(...answers) {
  const calls = [];
  const delays = [];
  const publisher = {};
  async function fakeFetch(url, options) {
    const target = new URL(url);
    calls.push({
      path: target.pathname + target.search,
      body: options.body && JSON.parse(options.body),
      headers: options.headers,
      redirect: options.redirect,
      method: options.method || "GET",
      cache: options.cache,
      host: target.hostname,
      signal: options.signal,
    });
    if (!answers.length) throw Error("Unexpected request");
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next instanceof Response ? next : Response.json(next);
  }
  new Function("exports", "fetch", "setTimeout", outputText)(
    publisher, fakeFetch, (callback, delay) => { delays.push(delay); callback(); }
  );
  return {
    calls, delays,
    send(network, mediaUrls, publishFormat = "POST", overrides = {}) {
      const input = { accessToken: token, mediaUrls, content: caption, publishFormat, ...overrides };
      return network === "FB" ? publisher.publishToFacebook({ pageId: "page", ...input })
        : publisher.publishToInstagram({ igUserId: "ig", ...input });
    },
    verify(paths) {
      assert.equal(answers.length, 0);
      assert.deepEqual(calls.map(c => c.path), paths.map(p => p.startsWith("/video-upload/") ? p : "/v25.0/" + p));
      for (const call of calls) {
        const upload = call.path.startsWith("/video-upload/");
        assert.equal(call.host, upload ? "rupload.facebook.com" : "graph.facebook.com");
        assert.ok(!JSON.stringify(call.body ?? {}).includes(token));
        assert.equal(call.headers.Authorization, (upload ? "OAuth " : "Bearer ") + token);
        assert.equal(call.redirect, "error");
        assert.equal(call.cache, "no-store");
        assert.ok(call.signal instanceof AbortSignal);
        assert.equal(call.method, call.path.endsWith("?fields=status_code") ? "GET" : "POST");
      }
    },
  };
}

const ready = { status_code: "FINISHED" };
const pending = { status_code: "IN_PROGRESS" };
const upload = { video_id: "99", upload_url: "https://rupload.facebook.com/video-upload/99" };
const failed = { success: false };

test("Instagram sends every approved image in order, waits for children and parent, publishes only once", async () => {
  const draft = photos.slice(0, 5);
  const ids = draft.map((_, i) => "asset" + i);
  const f = fixture(...ids.map(id => ({ id })), ready, pending, ready, ready, ready, ready, { id: "album" }, ready, { id: "live" });
  assert.deepEqual(await f.send("IG", draft), { success: true, externalPostId: "live" });
  f.verify([...ids.map(() => "ig/media"), ...ids.map(id => id + "?fields=status_code"),
    "asset1?fields=status_code", "ig/media", "album?fields=status_code", "ig/media_publish"]);
  assert.deepEqual(f.calls.slice(0, 5).map(c => c.body), draft.map(image_url => ({ image_url, is_carousel_item: true })));
  assert.deepEqual(f.calls.at(-3).body, { media_type: "CAROUSEL", children: ids.join(","), caption });
  assert.deepEqual(f.calls.at(-1).body, { creation_id: "album" });
  assert.deepEqual(f.delays, [1500, 60000, 1500]);
});

test("Facebook publishes one multi-photo feed post, not ten individual images", async () => {
  const f = fixture(...photos.map((_, i) => ({ id: "img" + i })), { id: "page_feed" });
  assert.deepEqual(await f.send("FB", photos), { success: true, externalPostId: "page_feed" });
  f.verify([...photos.map(() => "page/photos"), "page/feed"]);
  assert.deepEqual(f.calls.slice(0, -1).map(c => c.body), photos.map(url => ({ url, published: false })));
  assert.deepEqual(f.calls.at(-1).body, { message: caption, attached_media: photos.map((_, i) => ({ media_fbid: "img" + i })) });
});

test("Story publishing sends only the selected media; sticker instructions remain private", async () => {
  for (const url of [photos[0], video]) {
    const f = fixture({ id: "child" }, ready, { id: "story" });
    assert.equal((await f.send("IG", [url], "STORY")).externalPostId, "story");
    f.verify(["ig/media", "child?fields=status_code", "ig/media_publish"]);
    assert.deepEqual(f.calls[0].body, { media_type: "STORIES", [url === video ? "video_url" : "image_url"]: url });
  }
  const f = fixture({ id: "unpublished" }, { success: true, post_id: 1234 });
  assert.equal((await f.send("FB", [photos[0]], "STORY")).externalPostId, "1234");
  f.verify(["page/photos", "page/photo_stories"]);
  assert.deepEqual(f.calls.map(c => c.body), [{ url: photos[0], published: false }, { photo_id: "unpublished" }]);
  const v = fixture(upload, { success: true }, { success: true, post_id: "page_story" });
  assert.equal((await v.send("FB", [video], "STORY")).externalPostId, "page_story");
  v.verify(["page/video_stories", "/video-upload/99", "page/video_stories"]);
  assert.equal(v.calls[1].headers.file_url, video);
  assert.deepEqual(v.calls[0].body, { upload_phase: "start" });
  assert.deepEqual(v.calls[2].body, { upload_phase: "finish", video_id: "99" });
});

test("reject invalid formats before any upload, never silently send just the first file", async () => {
  const f = fixture();
  for (const network of ["FB", "IG"]) {
    for (const [media, format] of [[[], "STORY"], [photos, "STORY"], [[photos[0], video]], [[...photos, photos[0]]],
      [[video, video]], [[photos[0]], "REEL"], [["http://example.org/a.jpg"], "STORY"], [[video], "UNKNOWN"]]) {
      assert.equal((await f.send(network, media, format)).success, false);
    }
  }
  assert.equal((await f.send("IG", ["https://example.org/a.png", photos[0]])).success, false);
  assert.equal((await f.send("FB", [photos[0]], "STORY", { scheduledPublishTime: 123 })).success, false);
  f.verify([]);
});

test("incomplete or failed preparation cannot publish a partial carousel", async () => {
  const f = fixture({ id: "first" }, failed);
  assert.equal((await f.send("FB", photos)).success, false);
  f.verify(["page/photos", "page/photos"]);
  for (const status_code of ["ERROR", "EXPIRED", "PUBLISHED", "UNKNOWN"]) {
    const ig = fixture({ id: "a" }, { id: "b" }, ready, { status_code });
    assert.equal((await ig.send("IG", photos.slice(0, 2))).success, false);
    ig.verify(["ig/media", "ig/media", "a?fields=status_code", "b?fields=status_code"]);
  }
  const parent = fixture({ id: "a" }, { id: "b" }, ready, ready, { id: "album" }, { status_code: "ERROR" });
  assert.equal((await parent.send("IG", photos.slice(0, 2))).success, false);
  parent.verify(["ig/media", "ig/media", "a?fields=status_code", "b?fields=status_code", "ig/media", "album?fields=status_code"]);
});

test("a timeout can only be retried before publication and a response needs a real receipt", async () => {
  const slow = fixture({ id: "child" }, pending, pending);
  assert.equal((await slow.send("IG", [video], "STORY")).retryable, true);
  slow.verify(["ig/media", "child?fields=status_code", "child?fields=status_code"]);
  const unavailable = fixture(Response.json({ error: { message: "Unavailable" } }, { status: 503 }));
  assert.equal((await unavailable.send("FB", photos)).retryable, true);
  unavailable.verify(["page/photos"]);
  for (const result of [new Error(token), { success: true }, failed, { error: { message: token, is_transient: true } }]) {
    const f = fixture({ id: "a" }, result);
    const receipt = await f.send("FB", [photos[0]], "STORY");
    assert.equal(receipt.success, false);
    assert.equal(receipt.retryable, false);
    assert.ok(!receipt.error.includes(token));
    f.verify(["page/photos", "page/photo_stories"]);
  }
  const ig = fixture({ id: "child" }, ready, new Error("timeout"));
  assert.equal((await ig.send("IG", [photos[0]])).retryable, false);
  ig.verify(["ig/media", "child?fields=status_code", "ig/media_publish"]);
  const badURL = fixture({ ...upload, upload_url: "https://example.org/video-upload/99" });
  assert.equal((await badURL.send("FB", [video], "STORY")).success, false);
  badURL.verify(["page/video_stories"]);
});

test("single image, text and reel publishing still work", async () => {
  const fb = fixture({ post_id: "photo" }, { id: "feed" }, upload, { success: true }, { success: true });
  assert.equal((await fb.send("FB", [photos[0]])).externalPostId, "photo");
  assert.equal((await fb.send("FB", [])).externalPostId, "feed");
  assert.equal((await fb.send("FB", [video], "REEL")).externalPostId, "99");
  fb.verify(["page/photos", "page/feed", "page/video_reels", "/video-upload/99", "page/video_reels"]);
  const ig = fixture({ id: "img" }, ready, { id: "a" }, { id: "clip" }, ready, { id: "b" });
  assert.equal((await ig.send("IG", [photos[0]])).externalPostId, "a");
  assert.equal((await ig.send("IG", [video], "REEL")).externalPostId, "b");
  assert.deepEqual(ig.calls[0].body, { image_url: photos[0], caption });
  assert.equal(ig.calls[3].body.media_type, "REELS");
  ig.verify(["ig/media", "img?fields=status_code", "ig/media_publish", "ig/media", "clip?fields=status_code", "ig/media_publish"]);
});
