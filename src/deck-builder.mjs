import { createHash } from "node:crypto";
import {
  DEVICES,
  LAYOUTS,
  THEMES,
  detectPlatform,
} from "./devices.mjs";

export const DEFAULT_LOCALE = "en";
export const PROJECT_SCHEMA_VERSION = 2;

export class ManifestError extends Error {
  constructor(messages) {
    const list = Array.isArray(messages) ? messages : [messages];
    super(`Invalid deck manifest:\n- ${list.join("\n- ")}`);
    this.name = "ManifestError";
    this.issues = list;
  }
}

function shortHash(input) {
  return createHash("sha1").update(input).digest("hex").slice(0, 8);
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// A headline/label may be a plain string (applied to every target locale) or a
// { locale: string } map. Empty values are dropped so the JSON stays clean.
function toLocalized(value, locales, field, index) {
  if (value === undefined || value === null) return {};
  if (typeof value === "string") {
    const key = locales.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : locales[0] || DEFAULT_LOCALE;
    return value.length ? { [key]: value } : {};
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const [locale, text] of Object.entries(value)) {
      if (typeof text !== "string") {
        throw new ManifestError(`slides[${index}].${field}.${locale} must be a string`);
      }
      if (text.length) out[locale] = text;
    }
    return out;
  }
  throw new ManifestError(`slides[${index}].${field} must be a string or a locale map`);
}

/**
 * Validate a user-facing manifest. Returns a normalized copy. Throws
 * ManifestError with every issue found, so an agent gets one actionable error.
 */
export function validateManifest(input) {
  if (!isPlainObject(input)) throw new ManifestError("manifest must be a JSON object");

  const issues = [];

  if (typeof input.appName !== "string" || !input.appName.trim()) {
    issues.push("appName is required and must be a non-empty string");
  }

  const device = input.device ?? "iphone";
  if (!DEVICES.includes(device)) {
    issues.push(`device must be one of: ${DEVICES.join(", ")}`);
  }

  const orientation = input.orientation ?? "portrait";
  if (orientation !== "portrait" && orientation !== "landscape") {
    issues.push('orientation must be "portrait" or "landscape"');
  }

  const theme = input.theme ?? "clean-light";
  if (!THEMES.includes(theme)) {
    issues.push(`theme must be one of: ${THEMES.join(", ")}`);
  }

  if (input.locales !== undefined) {
    if (!Array.isArray(input.locales) || input.locales.length === 0) {
      issues.push("locales must be a non-empty array of locale codes");
    } else if (!input.locales.every((l) => typeof l === "string" && l.trim())) {
      issues.push("every locale must be a non-empty string");
    }
  }

  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    issues.push("slides must be a non-empty array");
  } else {
    input.slides.forEach((slide, i) => {
      if (!isPlainObject(slide)) {
        issues.push(`slides[${i}] must be an object`);
        return;
      }
      if (slide.layout !== undefined && !LAYOUTS.includes(slide.layout)) {
        issues.push(`slides[${i}].layout must be one of: ${LAYOUTS.join(", ")}`);
      }
      if (slide.headline === undefined) {
        issues.push(`slides[${i}].headline is required`);
      }
      if (slide.screenshot !== undefined && typeof slide.screenshot !== "string") {
        issues.push(`slides[${i}].screenshot must be a string path`);
      }
      if (slide.screenshotSecondary !== undefined && typeof slide.screenshotSecondary !== "string") {
        issues.push(`slides[${i}].screenshotSecondary must be a string path`);
      }
    });
  }

  if (issues.length) throw new ManifestError(issues);

  return {
    appName: input.appName.trim(),
    device,
    orientation,
    theme,
    connectedCanvas: input.connectedCanvas ?? true,
    locale: input.locale,
    locales: Array.isArray(input.locales) && input.locales.length ? [...new Set(input.locales)] : [DEFAULT_LOCALE],
    appIcon: input.appIcon ?? "",
    slides: input.slides,
  };
}

// Turn a manifest screenshot reference into the public URL the editor expects.
// Already-public paths (leading "/", data URLs, http(s)) pass through; local
// file paths go through the caller's asset resolver (copy + hash).
function resolveScreenshot(value, resolveAsset, slug) {
  if (!value) return "";
  if (value.startsWith("/") || value.startsWith("data:") || /^https?:\/\//.test(value)) {
    return value;
  }
  if (typeof resolveAsset !== "function") return value;
  const resolved = resolveAsset(value, slug);
  if (resolved && typeof resolved.then === "function") {
    throw new Error(
      `resolveAsset returned a Promise for "${value}". Pre-resolve screenshot assets before calling buildProject.`,
    );
  }
  return resolved || "";
}

function buildSlides(manifest, resolveAsset) {
  return manifest.slides.map((slide, index) => {
    const layout = slide.layout ?? "device-bottom";
    const id =
      typeof slide.id === "string" && slide.id.trim()
        ? slide.id
        : `s_${manifest.device.replace(/[^a-z0-9]/gi, "")}_${index}_${shortHash(
            JSON.stringify(slide) + manifest.device,
          )}`;

    const built = {
      id,
      layout,
      label: toLocalized(slide.label, manifest.locales, "label", index),
      headline: toLocalized(slide.headline, manifest.locales, "headline", index),
      screenshot: resolveScreenshot(slide.screenshot, resolveAsset, `slide-${index}`),
    };

    if (slide.screenshotSecondary) {
      built.screenshotSecondary = resolveScreenshot(
        slide.screenshotSecondary,
        resolveAsset,
        `slide-${index}-secondary`,
      );
    }
    if (slide.inverted) built.inverted = true;
    return built;
  });
}

/**
 * Build a canonical `app-store-screenshots.json` (schema v2) from a manifest.
 *
 * `resolveAsset(localPath, slug) -> publicUrl` is where the renderer copies
 * screenshot files into the workspace and returns their public path. Tests can
 * pass a stub.
 */
export function buildProject(input, { resolveAsset } = {}) {
  const manifest = validateManifest(input);
  const slides = buildSlides(manifest, resolveAsset);

  const locale =
    manifest.locale && manifest.locales.includes(manifest.locale)
      ? manifest.locale
      : manifest.locales[0];

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    appName: manifest.appName,
    themeId: manifest.theme,
    connectedCanvas: manifest.connectedCanvas,
    locales: manifest.locales,
    locale,
    device: manifest.device,
    orientation: manifest.orientation,
    appIcon: manifest.appIcon,
    // Only the requested device deck is supplied; the editor merges its
    // defaults for the other devices on load (see storage.mergeWithDefaults).
    slidesByDevice: {
      [manifest.device]: slides,
    },
  };
}

// Convenience for callers that only need the output plan (platform, sizes,
// filenames) without invoking the browser.
export function planOutput(project) {
  const platform = detectPlatform(project.device);
  return {
    platform,
    device: project.device,
    orientation: project.orientation,
    locales: project.locales,
    slides: project.slidesByDevice[project.device].length,
  };
}
