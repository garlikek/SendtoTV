import test from "node:test";
import assert from "node:assert/strict";
import { parseRange } from "../server/create-server.js";

test("parseRange handles open, closed, suffix, and clamped ranges", () => {
  assert.equal(parseRange(undefined, 1000), null);
  assert.equal(parseRange("", 1000), null);
  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=0-0", 1000), { start: 0, end: 0 });
  assert.deepEqual(parseRange("bytes=500-", 1000), { start: 500, end: 999 });
  assert.deepEqual(parseRange("bytes=0-99999", 1000), { start: 0, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-1", 1000), { start: 999, end: 999 });
  assert.deepEqual(parseRange("bytes=-5000", 1000), { start: 0, end: 999 });
  assert.deepEqual(parseRange("  bytes=200-300  ", 1000), { start: 200, end: 300 });
});

test("parseRange marks unsatisfiable and malformed ranges as invalid", () => {
  for (const header of [
    "bytes=", "bytes=-", "bytes=-0", "bytes=500-100", "bytes=1000-", "bytes=2000-3000",
    "bytes=abc", "bytes=0-1,2-3", "items=0-5", "bytes=1.5-2",
  ]) {
    assert.deepEqual(parseRange(header, 1000), { invalid: true }, `header: ${header}`);
  }
  assert.deepEqual(parseRange("bytes=0-0", 0), { invalid: true });
});
