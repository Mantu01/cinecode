import assert from "node:assert/strict";
import test from "node:test";
import { adjustment, compose, shape, solid, track } from "../../../dist/esm/authoring/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";

async function pixel(comp: ReturnType<typeof compileAir>, frame: number, x: number, y: number): Promise<[number, number, number]> {
  const res = await renderFrame(comp, frame, 0.5);
  const d = res.canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!];
}

test("Adjustment layer applies effects only to layers below, within its time range and bounds", async () => {
  const doc = compose({ name: "adj-test", size: { width: 64, height: 64 }, fps: 30 }, [
    track("bg", [solid("#804020").for(2)]),
    track("adj", [
      adjustment([{ name: "brightness", params: { amount: 0.5 } }], { width: 32, height: 32 }).at(1).for(1),
    ]),
    track("top", [
      shape("rectangle", { width: 16, height: 16, fill: "#102030" }).position(4, 4).for(2),
    ]),
  ]);

  const comp = compileAir(doc);

  // Frame 0 (t=0s, before adjustment): bg at (24,24) is #804020 (128, 64, 32)
  const [rBefore] = await pixel(comp, 0, 24, 24);
  assert.ok(rBefore >= 125 && rBefore <= 131, `before adjustment expected ~128, got ${rBefore}`);

  // Frame 30 (t=1s, during adjustment):
  // Inside bounds (24, 24), outside top rect: brightened (> 150)
  const [rIn] = await pixel(comp, 30, 24, 24);
  assert.ok(rIn > 150, `inside adjustment bounds expected brightened > 150, got ${rIn}`);

  // Outside bounds (48, 48): unchanged (~128)
  const [rOut] = await pixel(comp, 30, 48, 48);
  assert.ok(rOut >= 125 && rOut <= 131, `outside adjustment bounds expected ~128, got ${rOut}`);

  // Above adjustment layer at (8, 8): top rect stays #102030 (16, 32, 48), not brightened
  const [rTop, gTop, bTop] = await pixel(comp, 30, 8, 8);
  assert.ok(rTop <= 20 && gTop <= 36 && bTop <= 52, `above adjustment expected ~16,32,48, got ${rTop},${gTop},${bTop}`);
});

test("Adjustment layer supports mask and blend mode", async () => {
  const doc = compose({ name: "adj-mask-blend", size: { width: 64, height: 64 }, fps: 30 }, [
    track("bg", [solid("#808080").for(1)]),
    track("adj", [
      adjustment([{ name: "brightness", params: { amount: 0.5 } }])
        .for(1)
        .blend("multiply")
        .mask({ kind: "shape", shape: { kind: "rectangle", x: 0, y: 0, width: 32, height: 64 } }),
    ]),
  ]);

  const comp = compileAir(doc);
  const [maskedIn] = await pixel(comp, 0, 16, 32);
  const [maskedOut] = await pixel(comp, 0, 48, 32);
  assert.notEqual(maskedIn, maskedOut, "masked and unmasked regions must differ");
  assert.ok(maskedOut >= 125 && maskedOut <= 131, `outside mask expected ~128, got ${maskedOut}`);
});
