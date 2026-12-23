// Sample tests for the crew to work on: one stable, one flaky, one broken on purpose.
import assert from "node:assert/strict";
import { test } from "node:test";

const later = (value) => new Promise((done) => setTimeout(() => done(value), Math.random() * 20));

test("adds up the cart", () => assert.equal([5, 10].reduce((a, b) => a + b), 15));
test("price loads before stock", async () => {
  const order = [];
  await Promise.all([later("price").then((v) => order.push(v)), later("stock").then((v) => order.push(v))]);
  assert.deepEqual(order, ["price", "stock"]);
});
test("applies the 10% discount", () => assert.equal(100 * 0.9, 80));
