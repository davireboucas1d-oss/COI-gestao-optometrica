const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const { addMonthsClamped, daysBetweenDateKeys } = require("../date-utils");

test("return dates clamp to the last day of shorter months", () => {
  assert.equal(addMonthsClamped("2026-08-31", 6), "2027-02-28");
  assert.equal(addMonthsClamped("2023-08-31", 6), "2024-02-29");
  assert.equal(addMonthsClamped("2024-01-31", 1), "2024-02-29");
});

test("date differences use calendar days across month and year boundaries", () => {
  assert.equal(daysBetweenDateKeys("2027-01-29", "2027-02-28"), 30);
  assert.equal(daysBetweenDateKeys("2026-12-31", "2027-01-01"), 1);
});

test("date helpers are available when loaded as a browser script", () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve("../date-utils"), "utf8"), context);
  assert.equal(context.addMonthsClamped("2026-08-31", 6), "2027-02-28");
  assert.equal(context.daysBetweenDateKeys("2027-01-29", "2027-02-28"), 30);
});
