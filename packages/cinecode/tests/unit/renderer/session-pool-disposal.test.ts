import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { cycle, pingPong, hold, progress, timeScope } from "../../../dist/esm/renderer/loops.js";
import {
  oscillate,
  triangle,
  saw,
  bounce,
  springTo,
  spin,
  noiseDrift,
  lissajous,
  pulse,
  remap,
} from "../../../dist/esm/renderer/motion.js";
import { createSession, resetLiveSessionCount } from "../../../dist/esm/renderer/engine.js";
import { getTempCanvas, clearCanvasPool } from "../../../dist/esm/effects/engine.js";
import { compositeLayers, createCanvas, createContext, disposeCompositePools } from "../../../dist/esm/renderer/composite/engine.js";
import { createDefaultTransform } from "../../../dist/esm/renderer/shapes/index.js";

test("renderer entrypoint re-exports loops and motion helpers deterministically", () => {
  assert.equal(cycle(2.5, 2), 0.5);
  assert.equal(pingPong(2.5, 2), 1.5);
  assert.equal(hold(5, 2), 2);
  assert.equal(progress(1, 4), 0.25);
  assert.equal(timeScope(3, { duration: 2, mode: "cycle" }), 1);

  assert.equal(oscillate(0, 10, 1, 0), 5);
  assert.equal(triangle(0, 10, 1, 0.5), 10);
  assert.equal(saw(0, 10, 1, 0.25), 2.5);
  assert.equal(bounce(0, 100, 0, 1), 0);
  assert.ok(springTo(0, 10, 10) > 9);
  assert.ok(Math.abs(spin(1, 0.5) - Math.PI) < 1e-6);
  assert.equal(noiseDrift(42, 0, 10, 1, 0.5), noiseDrift(42, 0, 10, 1, 0.5));
  assert.deepEqual(lissajous(10, 20, 1, 2, 0.25), lissajous(10, 20, 1, 2, 0.25));
  assert.ok(pulse(1, 0) >= 0);
  assert.equal(remap(5, 0, 10, 0, 100), 50);
});

test("RenderSession isolates effectTempCanvases and clears pools on dispose", () => {
  resetLiveSessionCount();
  const sessionA = createSession("pool-iso-a");
  const sessionB = createSession("pool-iso-b");

  const cA1 = getTempCanvas(64, 64, "slot-a", sessionA);
  const cA2 = getTempCanvas(64, 64, "slot-a", sessionA);
  const cB1 = getTempCanvas(64, 64, "slot-a", sessionB);

  assert.equal(cA1, cA2, "same session and key should reuse temp canvas");
  assert.notEqual(cA1, cB1, "different sessions must not share temp canvas instances");
  assert.equal(sessionA.effectTempCanvases.size, 1);
  assert.equal(sessionB.effectTempCanvases.size, 1);

  sessionA.dispose();
  assert.equal(sessionA.effectTempCanvases.size, 0, "disposing sessionA must clear effectTempCanvases");
  assert.equal(sessionB.effectTempCanvases.size, 1, "disposing sessionA must not clear sessionB");

  sessionB.dispose();
  assert.equal(sessionB.effectTempCanvases.size, 0, "disposing sessionB must clear effectTempCanvases");
  clearCanvasPool();
});

test("compositeLayers handles session-scoped and standalone bounded matte pools cleanly", () => {
  resetLiveSessionCount();
  const session = createSession("matte-pool-session");
  try {
    const target = createCanvas(64, 64);
    const targetCtx = createContext(target);
    const src = new Canvas(64, 64);
    const matteCanvas = new Canvas(64, 64);

    compositeLayers(
      targetCtx,
      [{
        canvas: src,
        opacity: 1,
        blendMode: "source-over",
        transform: createDefaultTransform(),
        matte: { kind: "luma", source: matteCanvas },
      }],
      64,
      64,
      undefined,
      session,
    );

    // Exercise standalone fallback bounded LRU (> 8 distinct dimensions)
    for (let i = 0; i < 12; i += 1) {
      const w = 16 + i * 2;
      const h = 16 + i * 2;
      const t = createCanvas(w, h);
      const s = new Canvas(w, h);
      const m = new Canvas(w, h);
      compositeLayers(
        createContext(t),
        [{
          canvas: s,
          opacity: 1,
          blendMode: "source-over",
          transform: createDefaultTransform(),
          matte: { kind: "alpha", source: m },
        }],
        w,
        h,
      );
    }
  } finally {
    session.dispose();
    disposeCompositePools();
    disposeCompositePools();
  }
});
