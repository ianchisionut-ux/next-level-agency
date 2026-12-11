const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = readFileSync("components/PublicTypographyMotion.tsx", "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });

function harness(motion) {
  const animations = [];
  const observed = [];
  let dispatch;
  let cleanup;
  let observerOptions;
  let disconnected = false;
  let allowed = motion;

  function heading(initialTop, excluded = false) {
    return {
      isConnected: true,
      getBoundingClientRect: () => ({ top: initialTop }),
      closest: () => excluded,
      matches: () => false,
      animate(keyframes, options) {
        const animation = {
          keyframes, options, cancelled: false,
          finished: new Promise(() => {}),
          cancel() { this.cancelled = true; },
        };
        animations.push(animation);
        return animation;
      },
    };
  }

  const visible = heading(220);
  const below = heading(920);
  const card = heading(1200, true);
  const exports = {};
  function HTMLElement() {}
  HTMLElement.prototype.animate = function () {};
  vm.runInNewContext(outputText, {
    exports,
    HTMLElement,
    window: { innerHeight: 720 },
    document: {
      querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 80 }) }),
      querySelectorAll: () => [visible, below, card],
    },
    IntersectionObserver: class {
      constructor(callback, options) { dispatch = callback; observerOptions = options; }
      observe(item) { observed.push(item); }
      disconnect() { disconnected = true; }
    },
    require(name) {
      if (name === "react") return { useEffect: effect => { cleanup = effect(); } };
      if (name === "next/navigation") return { usePathname: () => "/" };
      if (name === "@/lib/public-transitions") return { usePublicMotion: () => motion, publicMotionAllowed: () => allowed };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  exports.default();

  return {
    visible, below, observed, animations, observerOptions, cleanup,
    disconnected: () => disconnected,
    disableMotion: () => { allowed = false; },
    enter: (target, top) => dispatch([{ target, isIntersecting: true, boundingClientRect: { top }, rootBounds: { bottom: 732 } }]),
    leave: (target, top) => dispatch([{ target, isIntersecting: false, boundingClientRect: { top }, rootBounds: { bottom: 732 } }]),
  };
}

const settings = harness(true);
assert.deepEqual(settings.observed, [settings.visible, settings.below]);
assert.equal(settings.observerOptions.threshold, 0, "Start at the viewport edge");
assert.equal(settings.animations.length, 0, "Everything is readable until scrolling starts");
settings.enter(settings.visible, 220);
assert.equal(settings.animations.length, 0, "Keep the first paint steady");
settings.enter(settings.below, 730);
assert.ok(settings.animations[0].keyframes[0].opacity >= 0.8, "Text is readable on the first frame");
assert.ok(settings.animations[0].options.duration <= 400, "A title reaches its resting position quickly");
settings.leave(settings.below, 901);
assert.ok(settings.animations[0].cancelled);
settings.enter(settings.below, 730);
assert.equal(settings.animations.length, 2, "Titles can animate on re-entry");
settings.leave(settings.visible, 870);
settings.disableMotion();
settings.enter(settings.visible, 710);
assert.equal(settings.animations.length, 2);
settings.cleanup();
assert.ok(settings.disconnected() && settings.animations[1].cancelled);
assert.equal(harness(false).observed.length, 0, "Reduced motion leaves headings static");
console.log("Public typography motion passed: early, readable and repeatable title entrances.");
