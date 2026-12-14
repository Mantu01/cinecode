import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { createSeededRng, requireFfmpeg, withTempDir } from "../../../helpers/index.ts";

test("createSeededRng is deterministic for the same seed", () => {
  const a = createSeededRng(1337);
  const b = createSeededRng(1337);
  const c = createSeededRng(7331);

  const seqA = Array.from({ length: 16 }, () => a.int(0, 1000));
  const seqB = Array.from({ length: 16 }, () => b.int(0, 1000));
  const seqC = Array.from({ length: 16 }, () => c.int(0, 1000));

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test("createSeededRng bounds float, int, pick, and shuffle without mutating input", () => {
  const rng = createSeededRng(42);
  for (let i = 0; i < 50; i += 1) {
    const f = rng.float(-5, 5);
    assert.ok(f >= -5 && f < 5);
    const n = rng.int(10, 20);
    assert.ok(Number.isInteger(n) && n >= 10 && n < 20);
  }
  const source = [1, 2, 3, 4, 5, 6] as const;
  const picked = rng.pick(source);
  assert.ok(source.includes(picked));

  const shuffled = rng.shuffle(source);
  assert.deepEqual(source, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...shuffled].sort((x, y) => x - y), [...source]);
});

test("withTempDir creates and removes temporary directory on exit", async () => {
  let createdPath = "";
  await withTempDir("cinecode-rng-", (dir) => {
    createdPath = dir;
    assert.equal(existsSync(dir), true);
  });
  assert.equal(existsSync(createdPath), false);
});

test("requireFfmpeg skips explicitly or returns valid binary path", (t) => {
  const bin = requireFfmpeg(t);
  if (bin !== null) {
    assert.equal(existsSync(bin), true);
  }
});
