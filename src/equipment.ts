import type { AvailableCampsite, EquipmentRequest } from "./models.js";

const normalizedEquipment = {
  tent: ["Tent", "Large Tent Over 9X12", "Large Tent Over 9X12`", "Small Tent"],
  rv: ["RV", "Pop up", "Caravan/Camper Van", "RV/Motorhome", "Fifth Wheel"],
  trailer: ["Trailer"],
  vehicle: ["Pickup Camper", "Vehicle", "Car"],
} as const;

type NormalizedEquipmentType = keyof typeof normalizedEquipment;

const aliases = new Map<string, NormalizedEquipmentType>();
for (const [type, names] of Object.entries(normalizedEquipment) as Array<[NormalizedEquipmentType, readonly string[]]>) {
  aliases.set(type.toUpperCase(), type);
  for (const name of names) aliases.set(name.toUpperCase(), type);
}

export function filterByEquipment(
  results: AvailableCampsite[],
  equipment?: EquipmentRequest[] | null,
  warnings: string[] = [],
): AvailableCampsite[] {
  if (!equipment?.length) return results;

  const requested: Array<{ type: NormalizedEquipmentType; length: number | undefined }> = [];
  for (const item of equipment) {
      const type = aliases.get(item.type.trim().toUpperCase());
      if (!type) {
        warnings.push(`Unknown equipment type ignored: ${item.type}`);
        continue;
      }
      requested.push({ type, length: item.length ?? undefined });
  }

  if (requested.length === 0) return results;

  return results.filter((result) =>
    result.permittedEquipment?.some((equipmentItem) => {
      const campsiteType = aliases.get(equipmentItem.equipmentName.trim().toUpperCase());
      return requested.some((request) => {
        if (request.type !== campsiteType) return false;
        if (!request.length || request.length <= 0) return true;
        return (equipmentItem.maxLength ?? 0) >= request.length;
      });
    }),
  );
}
