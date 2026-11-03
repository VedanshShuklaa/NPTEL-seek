import assert from "node:assert/strict";
import test from "node:test";
import { cosines, int4Range, packInt4, unpackInt4 } from "../lib/search.ts";

const dims = 4;
// Five normalized rows; the last dimension is constant, which must not divide by zero.
const rows = new Float32Array([
  .8, .6, 0, 0,
  .6, -.8, 0, 0,
  0, 0, 1, 0,
  -.6, 0, .8, 0,
  .5, .5, .5, .5,
]);

test("int4 range uses per-dimension 0.5 and 99.5 percentiles with linear interpolation", () => {
  const range = int4Range(rows, dims);
  assert.equal(range.lo.length, dims);
  // Dimension 0 sorted: -.6, 0, .5, .6, .8 -> 0.5th percentile at index .02.
  assert.ok(Math.abs(range.lo[0] - (-.6 + .02 * .6)) < 1e-6);
  assert.ok(Math.abs(range.hi[0] - (.6 + .98 * .2)) < 1e-6);
  assert.equal(range.lo[3], 0);
});

test("int4 packs two dimensions per byte and unpacks to normalized int8 rows", () => {
  const range = int4Range(rows, dims);
  const packed = packInt4(rows, dims, range);
  assert.equal(packed.length, rows.length / 2);
  const decoded = unpackInt4(packed, dims, range);
  assert.equal(decoded.length, rows.length);
  for (let row = 0; row < 5; row++) {
    let norm = 0;
    for (let d = 0; d < dims; d++) norm += decoded[row * dims + d] ** 2;
    assert.ok(Math.abs(Math.sqrt(norm) - 127) < 2, `row ${row} norm ${Math.sqrt(norm)}`);
  }
  // Retrieval order survives quantization.
  const scores = cosines(new Float32Array([.8, .6, 0, 0]), decoded, dims);
  assert.equal([...scores].indexOf(Math.max(...scores)), 0);
  assert.throws(() => packInt4(new Float32Array(6), 3, int4Range(new Float32Array(6), 3)), /even/);
});
