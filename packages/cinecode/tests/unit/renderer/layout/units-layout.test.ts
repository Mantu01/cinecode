import assert from "node:assert/strict";
import test from "node:test";
import { parseUnit, resolveSizePreset } from "../../../../dist/esm/core/units.js";
import { compileAir, parseAir } from "../../../../dist/esm/ir/index.js";
import { layoutFlex, layoutGrid, titleSafeArea } from "../../../../dist/esm/renderer/layout/engine.js";

test("Unit grammar: parses px, %, vw, vh, em, safe and rejects invalid strings", () => {
  const ctx = { containerWidth: 1000, containerHeight: 500, viewportWidth: 1920, viewportHeight: 1080, fontSize: 20 };
  assert.equal(parseUnit(42, ctx), 42);
  assert.equal(parseUnit("50%", { ...ctx, axis: "x" }), 500);
  assert.equal(parseUnit("50%", { ...ctx, axis: "y" }), 250);
  assert.equal(parseUnit("10vw", ctx), 192);
  assert.equal(parseUnit("10vh", ctx), 108);
  assert.equal(parseUnit("1.5em", ctx), 30);
  assert.equal(parseUnit("safe", ctx), 25);

  assert.throws(() => parseUnit("10rem", ctx), (err: { code?: string; message?: string }) =>
    err.code === "CC1012" && /Accepted forms:/.test(err.message ?? ""),
  );
  assert.throws(() => parseUnit("", ctx), (err: { code?: string }) => err.code === "CC1012");
});

test("Size presets and even-dimension validation", () => {
  assert.deepEqual(resolveSizePreset("1080p"), { width: 1920, height: 1080 });
  assert.deepEqual(resolveSizePreset("9:16"), { width: 1080, height: 1920 });
  assert.deepEqual(resolveSizePreset([1280, 720]), { width: 1280, height: 720 });
  assert.throws(
    () => resolveSizePreset({ width: 1919, height: 1080 }),
    (err: { code?: string; fixHint?: string }) => err.code === "CC1012" && /1920x1080/.test(err.fixHint ?? ""),
  );
});

test("Layout engine: flex justify, wrap, fill, grid, and property invariants", () => {
  const container = { width: 400, height: 200 };
  const pad = { top: 10, right: 10, bottom: 10, left: 10 };
  const items = [
    { id: "a", size: { width: 80, height: 40 } },
    { id: "b", size: { width: 80, height: 40 } },
    { id: "c", size: { width: 80, height: 40 } },
  ];

  const between = layoutFlex(items, {
    direction: "row",
    gap: 0,
    alignment: "start",
    justify: "space-between",
    padding: pad,
    containerSize: container,
  });
  assert.equal(between.positions.get("a")!.x, 10);
  assert.equal(between.positions.get("c")!.x, 310);

  const wrapped = layoutFlex(
    [
      { id: "a", size: { width: 200, height: 30 } },
      { id: "b", size: { width: 200, height: 30 } },
    ],
    { direction: "row", gap: 10, alignment: "start", wrap: true, padding: pad, containerSize: container },
  );
  assert.equal(wrapped.positions.get("b")!.x, 10);
  assert.equal(wrapped.positions.get("b")!.y, 50);

  const filled = layoutFlex(
    [
      { id: "a", size: { width: 100, height: 30 } },
      { id: "b", size: { width: 10, height: 30 }, widthMode: "fill" },
    ],
    { direction: "row", gap: 20, alignment: "start", padding: pad, containerSize: container },
  );
  // Inner width 380 - fixed 100 - gap 20 = 260
  assert.equal(filled.sizes.get("b")!.width, 260);

  const grid = layoutGrid(items, { columns: 2, gap: 20, padding: pad, containerSize: container, safeArea: titleSafeArea(container) });
  for (const id of ["a", "b", "c"]) {
    const p = grid.positions.get(id)!;
    const s = grid.sizes.get(id)!;
    assert.ok(p.x >= 0 && p.x + s.width <= container.width);
    assert.ok(p.y >= 0 && p.y + s.height <= container.height);
  }
});

test("Level 2 AIR example compiles with zero pixel coordinates", () => {
  const raw = {
    ir: "1",
    name: "level2-air",
    size: "1080p",
    fps: 30,
    tracks: [
      { id: "bg", clips: [{ type: "solid", color: "#0f172a", for: 3 }] },
      { id: "card", clips: [{ type: "shape", shape: "rounded-rectangle", width: "60%", height: "40vh", position: { x: "50%", y: "50%" }, anchor: "center", fill: "#1e293b", for: 3 }] },
      { id: "title", clips: [{ type: "text", text: "Cinecode", fontSize: 48, position: { x: "50%", y: "50%" }, anchor: "center", color: "#f8fafc", for: 3 }] },
    ],
  };
  const parsed = parseAir(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const comp = compileAir(parsed.air);
  assert.equal(comp.width, 1920);
  assert.equal(comp.height, 1080);
  assert.equal(comp.rootTimeline.tracks.length, 3);
});
