import assert from "node:assert/strict";
import test from "node:test";
import { createConversion } from "../../../../dist/esm/core/time/convert.js";
import {
  createEngineKeyframe,
  interpolateProperty,
  resolveClipKeyframes,
} from "../../../../dist/esm/core/keyframes/engine.js";

test("interpolateProperty evaluates fractional frame times smoothly", () => {
  const fps = 30;
  const ctx = { conversion: createConversion(fps), fps };
  const kfs = [
    createEngineKeyframe(0, 0),
    createEngineKeyframe(10, 100),
  ];

  assert.equal(interpolateProperty(kfs, 0, ctx), 0);
  assert.equal(interpolateProperty(kfs, 5, ctx), 50);
  assert.equal(interpolateProperty(kfs, 10, ctx), 100);
  assert.equal(interpolateProperty(kfs, 2.5, ctx), 25);
  assert.equal(interpolateProperty(kfs, 7.25, ctx), 72.5);
});

test("resolveClipKeyframes matches integer results and supports fractional frames", () => {
  const fps = 30;
  const clip = {
    type: "shape" as const,
    shape: "rect" as const,
    width: 100,
    height: 100,
    start: 0,
    duration: 2,
    keyframes: {
      x: [
        [0, 0],
        [1, 300],
      ],
      opacity: [
        [0, 0],
        [1, 1],
      ],
    },
  };

  const at0 = resolveClipKeyframes(clip, 0, fps);
  const at15 = resolveClipKeyframes(clip, 15, fps);
  const at30 = resolveClipKeyframes(clip, 30, fps);
  assert.equal((at0 as { transform?: { x?: number } }).transform?.x, 0);
  assert.equal((at15 as { transform?: { x?: number } }).transform?.x, 150);
  assert.equal((at30 as { transform?: { x?: number } }).transform?.x, 300);
  assert.equal((at15 as { opacity?: number }).opacity, 0.5);

  const atMid = resolveClipKeyframes(clip, 15.5, fps);
  assert.ok(Math.abs(((atMid as { transform?: { x?: number } }).transform?.x ?? 0) - 155) < 1e-9);
  assert.ok(Math.abs(((atMid as { opacity?: number }).opacity ?? 0) - 15.5 / 30) < 1e-9);
});
