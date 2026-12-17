import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { videoArgs } from "../../../dist/esm/formats/index.js";
import {
  getPreset,
  listPresetIds,
  PLATFORM_PRESET_MAP,
  validatePreset,
  type PlatformPresetId,
} from "../../../dist/esm/formats/video-presets.js";
import { codecPixFmt } from "../../../dist/esm/core/output-plan.js";
import { PlatformPresetSchema, RenderInputSchema } from "../../../dist/esm/config/zod-schema.js";
import { normalizeConfig } from "../../../dist/esm/config/schema.js";
import { resolveRenderParameters } from "../../../dist/esm/project/precedence.js";
import { buildCommanderCommand } from "../../../dist/esm/cli/registry/build.js";
import { findCommand } from "../../../dist/esm/cli/registry/assemble.js";
import { runCli } from "../../../dist/esm/cli/program.js";

const commandReference = fileURLToPath(new URL("../../../../../docs/command-reference.md", import.meta.url));
const configReference = fileURLToPath(new URL("../../../../../docs/config-reference.md", import.meta.url));

test("the preset table is the only id list", () => {
  const ids = listPresetIds();
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    const preset = PLATFORM_PRESET_MAP[id as PlatformPresetId];
    assert.ok(preset, id);
    assert.ok(preset.format.length > 0, id);
    assert.ok(preset.width > 0 && preset.height > 0, id);
    assert.ok(preset.fps > 0, id);
    assert.ok(preset.video.codec.length > 0, id);
    assert.ok(Number.isFinite(preset.video.crf), id);
    assert.ok(preset.video.encoderPreset.length > 0, id);
    assert.ok(preset.audio.codec.length > 0, id);
    assert.ok(preset.extension.startsWith("."), id);
  }
});

for (const id of listPresetIds()) {
  test(`platform preset "${id}" passes validation and generates expected arguments`, () => {
    assert.equal(validatePreset(id), null, id);
    const preset = PLATFORM_PRESET_MAP[id as PlatformPresetId];
    assert.ok(preset.width > 0 && preset.height > 0 && preset.fps > 0, id);

    if (preset.format === "gif" || preset.format === "webp") {
      assert.equal(preset.audio.codec, "none", id);
      return;
    }

    assert.ok(preset.audio.sampleRate >= 48000, id);
    const args = videoArgs({
      fps: preset.fps,
      width: preset.width,
      height: preset.height,
      crf: preset.video.crf,
      preset: preset.video.encoderPreset,
      pixFmt: codecPixFmt(preset.video.codec),
      codec: preset.video.codec,
      format: preset.format,
      alpha: preset.format === "prores-alpha",
      outputPath: `out${preset.extension}`,
      tempDir: "/tmp/cinecode-preset-test",
      overwrite: true,
    });

    if (preset.video.codec === "h264") {
      assert.ok(args.includes("libx264"), id);
      assert.ok(args.includes("-profile:v") && args[args.indexOf("-profile:v") + 1] === "high", id);
      assert.ok(args.includes("-movflags") && args[args.indexOf("-movflags") + 1] === "+faststart", id);
      assert.ok(args.includes("-g") && args[args.indexOf("-g") + 1] === String(preset.fps * 2), id);
    } else if (preset.video.codec === "h265") {
      assert.ok(args.includes("libx265"), id);
      assert.ok(args.includes("-tag:v") && args[args.indexOf("-tag:v") + 1] === "hvc1", id);
      assert.ok(args.includes("-g") && args[args.indexOf("-g") + 1] === String(preset.fps * 2), id);
    } else if (preset.video.codec === "prores") {
      assert.ok(args.includes("prores_ks"), id);
      const expectedProfile = preset.format === "prores-alpha" ? "4" : "3";
      assert.ok(args.includes("-profile:v") && args[args.indexOf("-profile:v") + 1] === expectedProfile, id);
      assert.ok(args.includes("-movflags") && args[args.indexOf("-movflags") + 1] === "+faststart+write_colr", id);
    }
  });
}

test("config and CLI accept exactly the table ids and reject custom or unknown", () => {
  for (const id of listPresetIds()) {
    assert.equal(PlatformPresetSchema.safeParse(id).success, true, id);
    const config = normalizeConfig({ render: { platformPreset: id } });
    assert.equal(config.render?.platformPreset, id);
  }
  for (const value of ["custom", "not-a-preset", ""]) {
    assert.equal(PlatformPresetSchema.safeParse(value).success, false, value);
    assert.equal(getPreset(value), null, value);
    const parsed = RenderInputSchema.safeParse({ platformPreset: value });
    assert.equal(parsed.success, false, value);
    assert.match(JSON.stringify(parsed.error?.issues), /platformPreset/, value);
  }
});

test("selecting a preset through config or the CLI resolves identical parameters", () => {
  for (const id of listPresetIds()) {
    const viaConfig = resolveRenderParameters({
      selection: { name: "clip" },
      project: { root: "/test", config: normalizeConfig({ render: { platformPreset: id } }), mode: "file", selection: "clip" },
    }).parameters;
    const viaCli = resolveRenderParameters({
      flags: { preset: id },
      selection: { name: "clip" },
      project: { root: "/test", config: normalizeConfig({}), mode: "file", selection: "clip" },
    }).parameters;
    for (const field of ["width", "height", "fps", "format", "codec", "crf"] as const) {
      assert.equal(viaConfig[field].value, viaCli[field].value, `${id} ${field}`);
    }
  }
});

test("help, listing and the generated reference agree with the table", async () => {
  const spec = findCommand("render");
  assert.ok(spec);
  const listOpt = buildCommanderCommand(spec).options.find((option) => option.long === "--list");
  assert.ok(listOpt);
  const chunks: string[] = [];
  const code = await runCli(["node", "cinecode", "render", "--list", "--json"], {
    stdout: (text) => void chunks.push(text),
    stderr: () => undefined,
  });
  assert.equal(code, 0, chunks.join(""));
  const parsed = JSON.parse(chunks.join("")) as { result?: { presets?: Array<{ id: string }> } };
  assert.deepEqual(
    (parsed.result?.presets ?? []).map((preset) => preset.id),
    [...listPresetIds()],
  );
  const configRef = readFileSync(configReference, "utf8");
  const presetRow = configRef.split(/\r?\n/).find((line) => line.startsWith("| `render.platformPreset` |"));
  assert.ok(presetRow);
  for (const id of listPresetIds()) assert.match(presetRow, new RegExp(`\\b${id}\\b`), id);
  assert.doesNotMatch(presetRow, /\bcustom\b/);
  const commandRef = readFileSync(commandReference, "utf8");
  assert.match(commandRef, /--list/);
});
