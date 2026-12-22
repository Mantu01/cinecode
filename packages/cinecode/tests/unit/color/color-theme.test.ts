import assert from "node:assert/strict";
import test from "node:test";
import {
  colorRamp,
  contrastRatio,
  flattenTokens,
  gamutMap,
  meetsContrast,
  mixOklch,
  oklchToHex,
  outlineColor,
  samplePalette,
  shadeRamp,
  toCssVar,
  toOklch,
  varyColor,
} from "../../../dist/esm/color/index.js";
import {
  dbToGain,
  defineTheme,
  degToRad,
  diffThemes,
  gainToDb,
  hashTheme,
  loadTheme,
  mergeMissing,
  metersToPx,
  radToDeg,
  resolveTheme,
  sampleLook,
  validateTheme,
} from "../../../dist/esm/theme/index.js";

test("gamutMap preserves hue within 1 degree while reducing chroma", () => {
  const raw = { l: 0.62, c: 0.45, h: 250 };
  const mapped = gamutMap(raw);
  assert.ok(mapped.c < raw.c);
  const roundtrip = toOklch(oklchToHex(mapped));
  const diff = Math.abs(roundtrip.h - raw.h);
  const hueErr = Math.min(diff, 360 - diff);
  assert.ok(hueErr <= 1, `expected hue error <= 1 deg, got ${hueErr}`);
});

test("color utilities: ramps, outlines, contrast, variation, and tokens", () => {
  const ramp = colorRamp("#3b82f6");
  assert.equal(Object.keys(ramp).length, 11);
  assert.match(ramp[500]!, /^#[0-9a-f]{6}$/);

  const sr = shadeRamp("#d97706", 0.14);
  assert.ok(toOklch(sr.shade).l < toOklch(sr.base).l);
  assert.ok(toOklch(sr.highlight).l > toOklch(sr.base).l);

  const out = outlineColor("#3b82f6");
  assert.notEqual(out, "#000000");
  assert.equal(outlineColor("#3b82f6", { black: true }), "#000000");

  assert.ok(contrastRatio("#000000", "#ffffff") > 20);
  assert.equal(meetsContrast("#000000", "#ffffff", "AAA"), true);
  assert.equal(meetsContrast("#777777", "#888888", "AA"), false);

  assert.equal(varyColor("#3b82f6", 42), varyColor("#3b82f6", 42));
  assert.equal(samplePalette("#000000", "#ffffff", 5).length, 5);
  assert.match(mixOklch("#ff0000", "#0000ff", 0.5), /^#[0-9a-f]{6}$/);

  const flat = flattenTokens({ skin: { base: "#f0c8a0" } });
  assert.equal(flat["color.skin.base"], "#f0c8a0");
  assert.equal(toCssVar("color.skin.base"), "--color-skin-base");
});

test("theme cascade, aliases, cycles, diff, hash, sampleLook, and mergeMissing", async () => {
  const theme = defineTheme({
    base: {
      color: {
        background: "#111111",
        foreground: "#f5f5f5",
        primary: "#2563eb",
        accent: "{color.primary}",
        accentShade: "darken({color.primary}, 0.15)",
      },
      shading: { mode: "cel2", thresholds: [0.3, 0.7] },
    },
    looks: {
      night: {
        color: { background: "#020617", primary: "#60a5fa" },
        shading: { thresholds: [0.5] },
      },
    },
  });
  assert.equal(Object.isFrozen(theme), true);

  const base = resolveTheme(theme);
  const night = resolveTheme(theme, { look: "night" });
  assert.equal((base.color as Record<string, string>).accent, "#2563eb");
  assert.match((base.color as Record<string, string>).accentShade!, /^#[0-9a-f]{6}$/);
  assert.deepEqual(night.shading?.thresholds, [0.5]);
  assert.notEqual(hashTheme(base), hashTheme(night));

  const diffs = diffThemes(base, night);
  assert.ok(diffs.some((d) => d.path === "color.primary"));

  const frames = sampleLook(theme, undefined, "night", 4);
  assert.equal(frames["color.primary"]?.length, 4);

  const cyclic = defineTheme({
    base: {
      color: { a: "{color.b}", b: "{color.a}", bad: "not-a-color" },
    },
  });
  const issues = validateTheme(cyclic, { source: "const x = Math.random();" });
  assert.ok(issues.some((i) => i.code === "CC3102"));
  assert.ok(issues.some((i) => i.code === "CC3103"));
  assert.ok(issues.some((i) => i.code === "CC3005"));

  const src = `export default defineTheme({\n  base: {\n    // keep comment\n    color: {\n      primary: "#111111",\n    },\n    radius: { sm: 0.01 },\n  },\n});\n`;
  const merged = mergeMissing(src, { color: { primary: "#999999", accent: "#222222" }, radius: { sm: 0.99 }, custom: 42 });
  assert.ok(merged.includes("// keep comment"));
  assert.ok(merged.includes("#111111"));
  assert.ok(merged.includes('accent: "#222222"'));
  assert.ok(merged.includes("0.01"));
  assert.ok(merged.includes("custom: 42"));

  await assert.rejects(
    () => loadTheme(process.cwd(), "../escape.theme.ts"),
    (err: unknown) => (err as { code?: string }).code === "CC1003",
  );

  assert.equal(metersToPx(2, 100), 200);
  assert.ok(Math.abs(radToDeg(degToRad(45)) - 45) < 1e-9);
  assert.ok(Math.abs(gainToDb(dbToGain(-6)) + 6) < 1e-9);
});
