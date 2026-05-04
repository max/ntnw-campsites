import assert from "node:assert/strict";
import test from "node:test";
import { availabilityKey, type AvailableCampsite } from "../models.js";

test("availability key is stable", () => {
  const result: AvailableCampsite = {
    provider: "ReserveCalifornia",
    campsiteId: "101",
    bookingDate: "2026-06-01",
    bookingEndDate: "2026-06-03",
    bookingNights: 2,
    campsiteSiteName: "101",
    availabilityStatus: "Available",
    recreationArea: "Park",
    recreationAreaId: "p1",
    facilityName: "Campground",
    facilityId: "f1",
    bookingUrl: "https://example.com",
  };
  assert.equal(availabilityKey(result), "ReserveCalifornia:f1:101:2026-06-01:2026-06-03:2");
});
