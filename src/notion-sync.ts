import type { AvailableCampsite } from "./models.js";
import { availabilityKey } from "./models.js";

export function mapAvailabilityToNotionProperties(result: AvailableCampsite) {
  return {
    Name: { title: [{ text: { content: `${result.facilityName} ${result.campsiteSiteName} ${result.bookingDate}` } }] },
    "Availability Key": { rich_text: [{ text: { content: availabilityKey(result) } }] },
    Provider: { select: { name: result.provider } },
    "Recreation Area": { rich_text: [{ text: { content: result.recreationArea } }] },
    "Recreation Area ID": { rich_text: [{ text: { content: result.recreationAreaId } }] },
    Facility: { rich_text: [{ text: { content: result.facilityName } }] },
    "Facility ID": { rich_text: [{ text: { content: result.facilityId } }] },
    Campsite: { rich_text: [{ text: { content: result.campsiteSiteName } }] },
    "Campsite ID": { rich_text: [{ text: { content: result.campsiteId } }] },
    Loop: { rich_text: [{ text: { content: result.campsiteLoopName ?? "" } }] },
    Type: { rich_text: [{ text: { content: result.campsiteType ?? "" } }] },
    "Use Type": { rich_text: [{ text: { content: result.campsiteUseType ?? "" } }] },
    Status: { select: { name: result.availabilityStatus } },
    "Booking Start": { date: { start: result.bookingDate } },
    "Booking End": { date: { start: result.bookingEndDate } },
    Nights: { number: result.bookingNights },
    "Booking URL": { url: result.bookingUrl },
    Latitude: { number: result.location?.latitude ?? null },
    Longitude: { number: result.location?.longitude ?? null },
    Equipment: {
      rich_text: [{ text: { content: result.permittedEquipment?.map((item) => item.equipmentName).join(", ") ?? "" } }],
    },
  };
}
