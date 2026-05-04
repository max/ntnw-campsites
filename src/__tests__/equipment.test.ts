import assert from "node:assert/strict";
import test from "node:test";
import { filterByEquipment } from "../equipment.js";
import type { AvailableCampsite } from "../models.js";

test("equipment filtering maps raw names to normalized equipment names", () => {
  const results = filterByEquipment(
    [
      row("a", "RV/Motorhome", 30),
      row("b", "Tent", undefined),
      row("c", "RV/Motorhome", 18),
    ],
    [{ type: "rv", length: 25 }],
  );
  assert.deepEqual(
    results.map((result) => result.campsiteId),
    ["a"],
  );
});

function row(campsiteId: string, equipmentName: string, maxLength?: number): AvailableCampsite {
  return {
    provider: "RecreationDotGov",
    campsiteId,
    bookingDate: "2026-06-01",
    bookingEndDate: "2026-06-02",
    bookingNights: 1,
    campsiteSiteName: campsiteId,
    availabilityStatus: "Available",
    recreationArea: "Area",
    recreationAreaId: "ra",
    facilityName: "Facility",
    facilityId: "fac",
    bookingUrl: "https://example.com",
    permittedEquipment: [{ equipmentName, maxLength }],
  };
}
