// Mirrors the upstream editor's src/lib/constants.ts so the CLI can compute
// canvas dimensions, required export sizes, and output paths without importing
// TypeScript into Node.

export const DEVICES = [
  "iphone",
  "ipad",
  "android",
  "android-7",
  "android-10",
  "feature-graphic",
];

export const LAYOUTS = [
  "hero",
  "device-bottom",
  "device-top",
  "two-devices",
  "no-device",
  "split-landscape",
  "feature-graphic",
];

export const THEMES = [
  "clean-light",
  "dark-bold",
  "warm-editorial",
  "ocean-fresh",
  "bloom-roast",
];

// Design-at-largest canvas size per device (portrait).
export const CANVAS = {
  iphone: { w: 1320, h: 2868 },
  ipad: { w: 2064, h: 2752 },
  android: { w: 1080, h: 1920 },
  "android-7": { w: 1200, h: 1920, wL: 1920, hL: 1200 },
  "android-10": { w: 1600, h: 2560, wL: 2560, hL: 1600 },
  "feature-graphic": { w: 1024, h: 500 },
};

// Every resolution the stores require for a device.
export const EXPORT_SIZES = {
  iphone: [
    { label: '6.9"', w: 1320, h: 2868 },
    { label: '6.5"', w: 1284, h: 2778 },
    { label: '6.3"', w: 1206, h: 2622 },
    { label: '6.1"', w: 1125, h: 2436 },
  ],
  ipad: [
    { label: '13" iPad', w: 2064, h: 2752 },
    { label: '12.9" iPad Pro', w: 2048, h: 2732 },
  ],
  android: [{ label: "Phone", w: 1080, h: 1920 }],
  "android-7": [{ label: '7" Portrait', w: 1200, h: 1920 }],
  "android-10": [{ label: '10" Portrait', w: 1600, h: 2560 }],
  "feature-graphic": [{ label: "Feature Graphic", w: 1024, h: 500 }],
};

export const EXPORT_SIZES_LANDSCAPE = {
  "android-7": [{ label: '7" Landscape', w: 1920, h: 1200 }],
  "android-10": [{ label: '10" Landscape', w: 2560, h: 1600 }],
};

export function supportsLandscape(device) {
  return device in EXPORT_SIZES_LANDSCAPE;
}

export function getExportSizes(device, orientation) {
  if (orientation === "landscape") {
    return EXPORT_SIZES_LANDSCAPE[device] || EXPORT_SIZES[device] || [];
  }
  return EXPORT_SIZES[device] || [];
}

export function getCanvas(device, orientation) {
  const c = CANVAS[device];
  if (!c) return { cW: 0, cH: 0 };
  if (orientation === "landscape" && c.wL && c.hL) return { cW: c.wL, cH: c.hL };
  return { cW: c.w, cH: c.h };
}

export function detectPlatform(device) {
  return device === "iphone" || device === "ipad" ? "ios" : "android";
}
