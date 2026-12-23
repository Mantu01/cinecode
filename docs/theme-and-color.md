# Theme & Color System

Cinecode provides standalone token theming (`cinecode/theme`) and perceptual color math (`cinecode/color`) with zero built-in UI widgets or prebuilt visual components. Projects without a `cinecode.theme.ts` file resolve against a neutral minimal default theme (`DEFAULT_THEME`).

## Color Utilities (`cinecode/color`)

- **OKLCH & Gamut Mapping:** All derivation runs in OKLCH and maps into sRGB via chroma reduction (`gamutMap`) so hue is preserved without channel clipping. Use `toOklch`, `fromOklch`, `oklchToHex`, `inGamut`, and `mixOklch`.
- **Ramps & Outlines:** `colorRamp(base)` generates steps `50`–`950`. `shadeRamp(base, amount)` produces cool-shifted shadows and warm-shifted highlights. `outlineColor(fill, rule)` derives a darker, desaturated outline (or `#000000` when `black: true`).
- **Contrast:** `relativeLuminance`, `contrastRatio`, and `meetsContrast(a, b, "AA" | "AA-large" | "AAA")` follow WCAG linearized sRGB luminance.
- **Deterministic Variation & Animation:** `varyColor(color, seed, jitter)` applies seeded bounded OKLCH jitter. `samplePalette(from, to, steps)` pre-samples animated OKLCH transitions into hex keyframes.
- **Token Helpers:** `flattenTokens(tree, prefix)` produces dot paths (such as `color.skin.base`). `toCssVar(path)` formats `--color-skin-base` for external tooling.

```ts
import { gamutMap, oklchToHex, contrastRatio, shadeRamp } from "cinecode/color";

const base = oklchToHex(gamutMap({ l: 0.65, c: 0.22, h: 250 }));
const ramp = shadeRamp(base, 0.12);
const ratio = contrastRatio("#000000", ramp.highlight);
console.log(ramp.shade, ratio.toFixed(2));
```

## Theme Tokens (`cinecode/theme`)

Create `cinecode.theme.ts` at the project root using a plain object literal passed to `defineTheme(...)` (no computed keys, deep-frozen):

```ts
import { defineTheme } from "cinecode/theme";

export default defineTheme({
  base: {
    color: {
      background: "#09090b",
      foreground: "#f4f4f5",
      primary: "#f4f4f5",
      primaryForeground: "#09090b",
    },
    typography: { family: "sans-serif", size: 0.04, lineHeight: 1.25 },
    mix: { loudnessTarget: -14, truePeakCeiling: -1 },
  },
  looks: {
    day: { color: { background: "#ffffff", foreground: "#09090b" } },
  },
});
```

- **Cascade Order (low to high):** `DEFAULT_THEME.base` -> `componentDefaults` -> `theme.base` -> active `look` -> `scene` -> `variant` -> `instance` -> `override`. Deep merge; arrays replace; `undefined` ignored.
- **Aliases & Derived Values:** Reference tokens with `{color.primary}` (cycle detection and depth cap, `CC3101`/`CC3102`). Supported expressions: `darken(c, amt)`, `lighten(c, amt)`, `mix(a, b, t)`, `outline(c)`, `shade(c, amt)`.
- **Units & Helpers:** Lengths in meters (`m`), angles in degrees (`deg`), time in seconds (`s`), loudness in `LUFS`/`dB`. Convert explicitly with `metersToPx`, `degToRad`, `radToDeg`, `dbToGain`, and `gainToDb`.
- **Caching & Pre-Sampling:** `hashTheme(resolved)` produces a stable 16-char SHA-256 digest for cache invalidation. `sampleLook(theme, fromLook, toLook, steps)` pre-samples look transitions into keyframe arrays.
- **Validation & Tooling:** `validateTheme` checks aliases, cycles, color syntax (`CC3103`), WCAG AA pairs (`CC3104`), enum values (`camera.projection`, `stroke.cap`, `stroke.join`, `shading.mode`, `lighting.preset`, `layout.subtitlePosition`, `detail.level`), `shading`/`material` numeric types, registered fonts (`CC3011`), and determinism (`CC3005`). `diffThemes` lists changed dot paths. `mergeMissing(source, additions, "base" | "looks.<name>")` appends missing keys without altering existing entries or comments.
- **CLI:** Run `cinecode theme list`, `cinecode theme show [look]`, `cinecode theme diff [from] [to]`, or `cinecode theme check [--look <name>] [--strict]`.
