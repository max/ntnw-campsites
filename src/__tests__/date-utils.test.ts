import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSearchDays,
  buildSearchWindows,
  consolidateConsecutiveNights,
  discoverMonths,
  filterAcrossSites,
} from "../date-utils.js";
import type { AvailableCampsite } from "../models.js";

const now = new Date("2026-05-03T12:00:00.000Z");

test("date windows coerce past start date to today", () => {
  const warnings: string[] = [];
  const windows = buildSearchWindows({ startDate: "2026-05-01", endDate: "2026-05-05" }, warnings, now);
  assert.deepEqual(windows, [{ startDate: "2026-05-03", endDate: "2026-05-05" }]);
  assert.equal(warnings.length, 1);
});

test("date windows reject past end date", () => {
  assert.throws(() => buildSearchWindows({ startDate: "2026-05-01", endDate: "2026-05-02" }, [], now), /before today/);
});

test("weekday parsing handles full names and abbreviations", () => {
  const days = buildSearchDays([{ startDate: "2026-05-04", endDate: "2026-05-11" }], ["MON", "Thursday"], true);
  assert.deepEqual(days, ["2026-05-04", "2026-05-07", "2026-05-08", "2026-05-09"]);
});

test("month discovery returns unique first-of-month dates", () => {
  assert.deepEqual(discoverMonths(["2026-05-31", "2026-06-01", "2026-06-15"]), ["2026-05-01", "2026-06-01"]);
});

test("consecutive-night consolidation emits all valid subsequences", () => {
  const rows = ["2026-06-01", "2026-06-02", "2026-06-03"].map((day) => row({ bookingDate: day }));
  const results = consolidateConsecutiveNights(rows, 2);
  assert.deepEqual(
    results.map((result) => [result.bookingDate, result.bookingEndDate, result.bookingNights]),
    [
      ["2026-06-01", "2026-06-03", 2],
      ["2026-06-02", "2026-06-04", 2],
    ],
  );
});

test("requireSameSite=false can satisfy multi-night availability across different sites", () => {
  const rows = [row({ campsiteId: "a", bookingDate: "2026-06-01" }), row({ campsiteId: "b", bookingDate: "2026-06-02" })];
  assert.deepEqual(
    filterAcrossSites(rows, ["2026-06-01"], 2).map((result) => result.campsiteId),
    ["a", "b"],
  );
});

function row(overrides: Partial<AvailableCampsite>): AvailableCampsite {
  return {
    provider: "RecreationDotGov",
    campsiteId: "site-1",
    bookingDate: "2026-06-01",
    bookingEndDate: "2026-06-02",
    bookingNights: 1,
    campsiteSiteName: "1",
    availabilityStatus: "Available",
    recreationArea: "Area",
    recreationAreaId: "ra",
    facilityName: "Facility",
    facilityId: "fac",
    bookingUrl: "https://example.com",
    ...overrides,
  };
}
