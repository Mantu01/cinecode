import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  createSeedManager,
  deriveSeed,
  noise1d,
  noise2d,
  random,
} from "../../../../dist/esm/core/random/index.js";
import { createSeededRng, withTempDir } from "../../../helpers/index.ts";

test("seeded random, deriveSeed, and noise1d/2d are deterministic", () => {
  const a = Array.from({ length: 8 }, (_, i) => random(deriveSeed(1337, ["slot", i])).next());
  const b = Array.from({ length: 8 }, (_, i) => random(deriveSeed(1337, ["slot", i])).next());
  const c = Array.from({ length: 8 }, (_, i) => random(deriveSeed(7331, ["slot", i])).next());
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (const val of a) assert.ok(val >= 0 && val < 1);

  assert.equal(noise1d(42, 3.25), noise1d(42, 3.25));
  assert.equal(noise2d(42, 1.5, 2.5), noise2d(42, 1.5, 2.5));

  const mgrA = createSeedManager(99);
  const mgrB = createSeedManager(99);
  assert.equal(mgrA.getSubseed(["clip-a"]), mgrB.getSubseed(["clip-a"]));
});

test("test helpers: seeded RNG and temporary directory cleanup", async () => {
  const rng = createSeededRng(42);
  const source = [1, 2, 3, 4, 5, 6] as const;
  const shuffled = rng.shuffle(source);
  assert.deepEqual(source, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...shuffled].sort((x, y) => x - y), [...source]);

  let createdPath = "";
  await withTempDir("cinecode-rng-", (dir) => {
    createdPath = dir;
    assert.equal(existsSync(dir), true);
  });
  assert.equal(existsSync(createdPath), false);
});
