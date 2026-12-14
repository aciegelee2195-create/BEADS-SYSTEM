import test from "node:test"
import assert from "node:assert/strict"
import { matchesDateRange } from "../src/report-dates.js"

test("custom dates include both calendar days and exclude surrounding dates", () => {
  assert.equal(matchesDateRange("2026-12-01T00:00:00", "2026-12-01", "2026-12-14"), true)
  assert.equal(matchesDateRange("2026-12-14T23:59:59", "2026-12-01", "2026-12-14"), true)
  assert.equal(matchesDateRange("2026-12-15T00:00:00", "2026-12-01", "2026-12-14"), false)
  assert.equal(matchesDateRange("2026-11-30T23:59:59", "2026-12-01", "2026-12-14"), false)
  assert.equal(matchesDateRange("2026-12-14T12:00:00", "2026-12-15", "2026-12-01"), false)
})
