import type { AvailableCampsite, CampgroundFacility, ListedCampsite, RecreationArea, SearchInput } from "../models.js";

export interface ProviderSearchInput extends SearchInput {
  searchDays: string[];
  searchMonths: string[];
}

export interface CampsiteProvider {
  name: "RecreationDotGov" | "ReserveCalifornia";
  findRecreationAreas?(input: SearchInput): Promise<RecreationArea[]>;
  findCampgrounds(input: SearchInput): Promise<CampgroundFacility[]>;
  listCampsites?(input: SearchInput): Promise<ListedCampsite[]>;
  searchAvailability(input: ProviderSearchInput): Promise<AvailableCampsite[]>;
}

export function ids(values?: Array<string | number> | null): string[] {
  return [...new Set((values ?? []).map((value) => String(value)).filter(Boolean))];
}
