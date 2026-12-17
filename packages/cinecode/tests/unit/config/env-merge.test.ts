import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ErrorCode } from "../../../dist/esm/errors/index.js";
import { defineConfig } from "../../../dist/esm/core/define/definitions.js";
import {
  findMissingEnvVars,
  substituteEnvVars,
  substituteEnvVarsDeep,
  substituteEnvVarsWithReport,
} from "../../../dist/esm/config/envsubst.js";
import { deepMergeConfig } from "../../../dist/esm/config/inherit.js";
import { loadConfig } from "../../../dist/esm/config/schema.js";
import { KNOWN_CONFIG_KEYS, validateAuthoringConfig } from "../../../dist/esm/config/validator.js";
import { collectSchemaFields } from "../../../dist/esm/config/json-schema.js";

test("substituteEnvVars resolves present vars, fallbacks, missing modes, and multi-var strings", () => {
  assert.equal(substituteEnvVars("v=${TEST_VAR}", { env: { TEST_VAR: "hello" } }), "v=hello");
  assert.equal(substituteEnvVars("${NONEXISTENT_VAR_XYZ:-fallback}"), "fallback");
  assert.throws(() => substituteEnvVars("${NONEXISTENT_VAR_XYZ}", { env: {}, onMissing: "throw" }), /NONEXISTENT_VAR_XYZ/);
  assert.equal(substituteEnvVars("a${NONEXISTENT_VAR_XYZ}b", { env: {} }), "ab");
  assert.equal(substituteEnvVars("${NONEXISTENT_VAR_XYZ}", { env: {}, onMissing: "keep" }), "${NONEXISTENT_VAR_XYZ}");
  assert.equal(substituteEnvVars("${FIRST}-${SECOND}", { env: { FIRST: "a", SECOND: "b" } }), "a-b");
  assert.equal(substituteEnvVars("${EMPTY:-default}", { env: { EMPTY: "" } }), "default");
  assert.equal(substituteEnvVars("${EMPTY:-default}", { env: { EMPTY: "set" } }), "set");
});

test("envsubst report, deep walk, and findMissingEnvVars track missing variables accurately", () => {
  const report = substituteEnvVarsWithReport("${A}${A}${B}", { env: {} });
  assert.equal(report.value, "");
  assert.deepEqual(report.missing, ["A", "B"]);

  const deep = substituteEnvVarsDeep({ list: ["${X}", { nested: "${Y:-z}" }], keep: 5 }, { env: { X: "x" } });
  assert.deepEqual(deep, { list: ["x", { nested: "z" }], keep: 5 });

  assert.deepEqual(findMissingEnvVars("${A}${B:-ok}", { A: "1" }), []);
  assert.deepEqual(findMissingEnvVars("${A}${B}", {}), ["A", "B"]);
});

test("KNOWN_CONFIG_KEYS includes every authoring schema field and nested active key", () => {
  const known = new Set(KNOWN_CONFIG_KEYS);
  for (const field of collectSchemaFields()) {
    const baseKey = field.path.replace(/\[\].*$/, "");
    assert.ok(known.has(field.path) || known.has(baseKey), `KNOWN_CONFIG_KEYS missing schema field: ${field.path}`);
  }
  const activeValidDoc = {
    schemaVersion: 2,
    dev: { port: 4010, maxHmrRevisions: 12 },
    render: {
      frameErrorPolicy: "abort",
      planner: "direct",
      motionBlur: { shutter: 180, samples: 4, maxSamples: 16, phase: "centered" },
      precision: "high",
      dither: "tpdf",
      bitDepth: 10,
      fonts: "strict",
      cache: { boundedLayers: true, staticLayers: true, frameReuse: false, frames: true },
      colorManagement: { workingColorSpace: "linear-srgb", outputColorSpace: "rec709", enabled: true },
    },
    audio: {
      dither: false,
      loudness: { targetLufs: -14, maxTruePeakDb: -1 },
    },
  };
  const { errors } = validateAuthoringConfig(activeValidDoc);
  assert.deepEqual(errors, []);
});

test("defineConfig defers env-placeholder scalar validation and resolves numeric/enum env vars at load", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-env-defer-"));
  const defineUrl = new URL("../../../dist/esm/core/define/index.js", import.meta.url).href;
  const portVar = "CINECODE_P2_PORT";
  const hmrVar = "CINECODE_P2_HMR";
  const fmtVar = "CINECODE_P2_FMT";
  const concVar = "CINECODE_P2_CONC";
  try {
    const deferred = defineConfig({
      schemaVersion: 2,
      dev: { port: "${CINECODE_P2_PORT}" as unknown as number, hmr: "${CINECODE_P2_HMR:-true}" as unknown as boolean },
      render: {
        format: "${CINECODE_P2_FMT}" as unknown as "mp4",
        concurrency: "${CINECODE_P2_CONC:-2}" as unknown as number,
      },
    });
    assert.ok(deferred);

    assert.throws(
      () =>
        defineConfig({
          schemaVersion: 2,
          bogusKey: true,
          dev: { port: "${CINECODE_P2_PORT}" as unknown as number },
        } as never),
      (err: Error & { code?: string }) => err.code === ErrorCode.CC1002,
    );

    const cfgPath = join(dir, "cinecode.config.ts");
    writeFileSync(
      cfgPath,
      [
        `import { defineConfig } from "${defineUrl}";`,
        "export default defineConfig({",
        "  schemaVersion: 2,",
        '  dev: { port: "${CINECODE_P2_PORT}" as unknown as number, hmr: "${CINECODE_P2_HMR:-false}" as unknown as boolean },',
        '  render: { format: "${CINECODE_P2_FMT}" as unknown as "mp4", concurrency: "${CINECODE_P2_CONC:-3}" as unknown as number },',
        "});",
      ].join("\n"),
      "utf8",
    );

    const env = process.env as Record<string, string | undefined>;
    env[portVar] = "4321";
    env[fmtVar] = "webm";
    const loaded = await loadConfig(cfgPath, { fresh: true });
    assert.equal(loaded.dev.port, 4321);
    assert.equal(loaded.dev.hmr, false);
    assert.equal(loaded.render.format, "webm");
    assert.equal(loaded.render.concurrency, 3);
  } finally {
    const env = process.env as Record<string, string | undefined>;
    delete env[portVar];
    delete env[hmrVar];
    delete env[fmtVar];
    delete env[concVar];
    rmSync(dir, { recursive: true, force: true });
  }
});

test("deepMergeConfig and 2-level extends preserve nested sibling keys while replacing arrays", async () => {
  const merged = deepMergeConfig(
    {
      render: {
        cache: { boundedLayers: true, staticLayers: true, frames: true },
        colorManagement: { workingColorSpace: "linear-srgb", enabled: true },
      },
      ignorePatterns: ["a/**", "b/**"],
    },
    {
      render: {
        cache: { staticLayers: false },
        colorManagement: { outputColorSpace: "rec709" },
      },
      ignorePatterns: ["c/**"],
    },
  );
  assert.deepEqual(merged, {
    render: {
      cache: { boundedLayers: true, staticLayers: false, frames: true },
      colorManagement: { workingColorSpace: "linear-srgb", enabled: true, outputColorSpace: "rec709" },
    },
    ignorePatterns: ["c/**"],
  });

  const dir = mkdtempSync(join(tmpdir(), "cinecode-extends-deep-"));
  try {
    writeFileSync(
      join(dir, "base.json"),
      JSON.stringify({
        schemaVersion: 2,
        render: {
          cache: { boundedLayers: true, staticLayers: true, frames: true },
          colorManagement: { workingColorSpace: "linear-srgb", enabled: true },
        },
      }),
      "utf8",
    );
    writeFileSync(
      join(dir, "mid.json"),
      JSON.stringify({
        schemaVersion: 2,
        extends: "./base.json",
        render: {
          cache: { staticLayers: false },
          colorManagement: { outputColorSpace: "display-p3" },
        },
      }),
      "utf8",
    );
    const leafPath = join(dir, "cinecode.config.json");
    writeFileSync(
      leafPath,
      JSON.stringify({
        schemaVersion: 2,
        extends: "./mid.json",
        render: {
          cache: { frameReuse: false },
        },
      }),
      "utf8",
    );
    const loaded = await loadConfig(leafPath, { fresh: true, root: dir });
    assert.deepEqual(loaded.render.cache, {
      boundedLayers: true,
      staticLayers: false,
      frameReuse: false,
      frames: true,
    });
    assert.deepEqual(loaded.render.colorManagement, {
      workingColorSpace: "linear-srgb",
      outputColorSpace: "display-p3",
      enabled: true,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CC1005 config load error preserves UserModuleError file, line, column, and codeFrame", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-cfg-loc-"));
  try {
    const cfgPath = join(dir, "cinecode.config.ts");
    writeFileSync(
      cfgPath,
      [
        "const configHelper = () => {",
        '  throw new Error("config init explosion");',
        "};",
        "export default configHelper();",
      ].join("\n"),
      "utf8",
    );
    await assert.rejects(
      () => loadConfig(cfgPath, { fresh: true }),
      (err: Error & { code?: string; location?: { file?: string; line?: number; column?: number }; codeFrame?: string }) => {
        assert.equal(err.code, ErrorCode.CC1005);
        assert.equal(err.location?.file, cfgPath);
        assert.equal(err.location?.line, 2);
        assert.ok((err.location?.column ?? 0) > 0);
        assert.ok(err.codeFrame?.includes("config init explosion"));
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
