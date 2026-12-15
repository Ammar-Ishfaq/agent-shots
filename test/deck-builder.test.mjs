import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProject,
  validateManifest,
  planOutput,
  ManifestError,
  PROJECT_SCHEMA_VERSION,
} from "../src/deck-builder.mjs";

const base = {
  appName: "Habitly",
  slides: [
    { headline: "Meet your\nhabits" },
    { layout: "device-bottom", headline: "Build streaks", label: "STREAKS" },
  ],
};

test("buildProject produces a schema-v2 deck for the requested device", () => {
  const project = buildProject(base);
  assert.equal(project.schemaVersion, PROJECT_SCHEMA_VERSION);
  assert.equal(project.appName, "Habitly");
  assert.equal(project.device, "iphone");
  assert.deepEqual(project.locales, ["en"]);
  assert.equal(project.locale, "en");
  assert.equal(project.connectedCanvas, true);
  assert.equal(project.slidesByDevice.iphone.length, 2);
  assert.equal(Object.keys(project.slidesByDevice).length, 1);
});

test("string headline/label is stored under the primary locale", () => {
  const project = buildProject(base);
  const [first, second] = project.slidesByDevice.iphone;
  assert.deepEqual(first.headline, { en: "Meet your\nhabits" });
  assert.deepEqual(first.label, {});
  assert.deepEqual(second.label, { en: "STREAKS" });
  assert.equal(second.layout, "device-bottom");
});

test("locale maps are preserved and empty values dropped", () => {
  const project = buildProject({
    appName: "App",
    locales: ["en", "de"],
    slides: [{ headline: { en: "Hello", de: "Hallo", fr: "" }, label: { de: "SERVUS" } }],
  });
  const slide = project.slidesByDevice.iphone[0];
  assert.deepEqual(slide.headline, { en: "Hello", de: "Hallo" });
  assert.deepEqual(slide.label, { de: "SERVUS" });
  assert.equal(project.locale, "en");
});

test("ids are deterministic for the same manifest", () => {
  const a = buildProject(base);
  const b = buildProject(base);
  assert.deepEqual(
    a.slidesByDevice.iphone.map((s) => s.id),
    b.slidesByDevice.iphone.map((s) => s.id),
  );
  assert.notEqual(a.slidesByDevice.iphone[0].id, a.slidesByDevice.iphone[1].id);
});

test("custom ids are respected", () => {
  const project = buildProject({
    appName: "App",
    slides: [{ id: "custom-1", headline: "Hi" }],
  });
  assert.equal(project.slidesByDevice.iphone[0].id, "custom-1");
});

test("asset resolver handles local paths and leaves public paths alone", () => {
  const calls = [];
  const resolveAsset = (p, slug) => {
    calls.push([p, slug]);
    return `/screenshots/uploaded/${slug}.png`;
  };
  const project = buildProject(
    {
      appName: "App",
      slides: [
        { headline: "A", screenshot: "./shots/a.png" },
        { headline: "B", screenshot: "/screenshots/uploaded/existing.png" },
        {
          headline: "C",
          layout: "two-devices",
          screenshot: "./shots/c1.png",
          screenshotSecondary: "./shots/c2.png",
        },
      ],
    },
    { resolveAsset },
  );
  const slides = project.slidesByDevice.iphone;
  assert.equal(slides[0].screenshot, "/screenshots/uploaded/slide-0.png");
  assert.equal(slides[1].screenshot, "/screenshots/uploaded/existing.png");
  assert.equal(slides[2].screenshot, "/screenshots/uploaded/slide-2.png");
  assert.equal(slides[2].screenshotSecondary, "/screenshots/uploaded/slide-2-secondary.png");
  assert.deepEqual(
    calls.map(([p]) => p),
    ["./shots/a.png", "./shots/c1.png", "./shots/c2.png"],
  );
});

test("inverted and two-devices fields pass through", () => {
  const project = buildProject({
    appName: "App",
    slides: [{ headline: "A", layout: "device-top", inverted: true }],
  });
  assert.equal(project.slidesByDevice.iphone[0].inverted, true);
});

test("invalid device/layout/theme are rejected with all issues at once", () => {
  assert.throws(
    () =>
      validateManifest({
        appName: "",
        device: "watch",
        theme: "neon",
        slides: [{ headline: "x", layout: "carousel" }],
      }),
    (err) => {
      assert.ok(err instanceof ManifestError);
      const joined = err.issues.join("\n");
      assert.match(joined, /appName/);
      assert.match(joined, /device/);
      assert.match(joined, /theme/);
      assert.match(joined, /layout/);
      return true;
    },
  );
});

test("empty slides array is rejected", () => {
  assert.throws(() => validateManifest({ appName: "App", slides: [] }), ManifestError);
});

test("async asset resolvers are rejected loudly", () => {
  assert.throws(
    () =>
      buildProject(
        { appName: "App", slides: [{ headline: "A", screenshot: "./a.png" }] },
        { resolveAsset: async () => "/x.png" },
      ),
    /returned a Promise/,
  );
});

test("planOutput summarizes device/platform/slides", () => {
  const project = buildProject({ ...base, device: "android-10" });
  assert.deepEqual(planOutput(project), {
    platform: "android",
    device: "android-10",
    orientation: "portrait",
    locales: ["en"],
    slides: 2,
  });
});
