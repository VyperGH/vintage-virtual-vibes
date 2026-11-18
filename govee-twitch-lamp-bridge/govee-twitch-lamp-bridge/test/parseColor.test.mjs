// Unit tests for the color-input parser. Run with: node test/parseColor.test.mjs

import assert from "node:assert/strict";
import { parseColorInput } from "../src/parseColor.js";

const cases = [
  ["#ff0000", { r: 255, g: 0, b: 0 }],
  ["ff0000", { r: 255, g: 0, b: 0 }],
  ["#F00", { r: 255, g: 0, b: 0 }],
  ["f00", { r: 255, g: 0, b: 0 }],
  ["  #00FF00  ", { r: 0, g: 255, b: 0 }],
  ["red", { r: 255, g: 0, b: 0 }],
  ["RED", { r: 255, g: 0, b: 0 }],
  ["hotpink", { r: 255, g: 105, b: 180 }],
  ["hot pink", { r: 255, g: 105, b: 180 }],
  ["hot-pink", { r: 255, g: 105, b: 180 }],
  ["cornflowerblue", { r: 100, g: 149, b: 237 }],
  ["cornflower blue", { r: 100, g: 149, b: 237 }],
  ["rgb(255, 105, 180)", { r: 255, g: 105, b: 180 }],
  ["rgb(300, 10, 180)", { r: 255, g: 10, b: 180 }], // out-of-range (>255) clamps
];

for (const [input, expected] of cases) {
  const actual = parseColorInput(input);
  assert.deepEqual(actual, expected, `parseColorInput(${JSON.stringify(input)}) => ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}
console.log(`PASS: ${cases.length} valid color inputs parsed correctly`);

const invalid = ["", "   ", "not a color", "12345", "#12345", "purpleish", null, undefined, 42];
for (const input of invalid) {
  const actual = parseColorInput(input);
  assert.equal(actual, null, `parseColorInput(${JSON.stringify(input)}) should be null, got ${JSON.stringify(actual)}`);
}
console.log(`PASS: ${invalid.length} invalid/garbage inputs correctly rejected`);

console.log("\nALL PARSE-COLOR TESTS PASSED");
