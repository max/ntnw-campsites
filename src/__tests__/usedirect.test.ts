import assert from "node:assert/strict";
import test from "node:test";
import { parseReserveCaliforniaGrid } from "../providers/usedirect.js";

test("ReserveCalifornia grid slices parse into one-night rows", () => {
  const rows = parseReserveCaliforniaGrid(
    {
      Facility: {
        FacilityId: 10,
        Name: "Moro Campground",
        PlaceId: 20,
        PlaceName: "Crystal Cove",
        Units: {
          "1": {
            UnitId: 1,
            Name: "001",
            UnitCategoryName: "Standard",
            UnitTypesGroupName: "Campsite",
            Slices: {
              a: { Date: "2026-06-01", IsFree: true },
              b: { Date: "2026-06-02", IsFree: false },
            },
          },
        },
      },
    },
    ["2026-06-01", "2026-06-02"],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.bookingDate, "2026-06-01");
  assert.equal(rows[0]?.bookingEndDate, "2026-06-02");
  assert.equal(rows[0]?.facilityName, "Moro Campground");
});
