export type ProviderName = "RecreationDotGov" | "ReserveCalifornia";

export type DateOnly = `${number}-${number}-${number}`;

export interface SearchWindow {
  startDate: DateOnly;
  endDate: DateOnly;
}

export interface EquipmentRequest {
  type: string;
  length?: number | null;
}

export interface SearchInput {
  provider?: ProviderName | string | null;
  search?: string | null;
  state?: string | null;
  recreationAreaIds?: Array<string | number> | null;
  campgroundIds?: Array<string | number> | null;
  campgroundNames?: string[] | null;
  campsiteIds?: Array<string | number> | null;
  startDate?: string | null;
  endDate?: string | null;
  dateWindows?: SearchWindow[] | null;
  weekdays?: string[] | null;
  weekendsOnly?: boolean | null;
  nights?: number | null;
  requireSameSite?: boolean | null;
  equipment?: EquipmentRequest[] | null;
  subCampgrounds?: string[] | null;
  ignoreCampsiteNames?: string[] | null;
  limit?: number | null;
}

export interface NormalizedSearchInput extends SearchInput {
  provider: ProviderName;
  dateWindows: SearchWindow[];
  nights: number;
  requireSameSite: boolean;
  limit: number;
}

export interface AvailableCampsite {
  provider: ProviderName;
  campsiteId: string;
  bookingDate: string;
  bookingEndDate: string;
  bookingNights: number;
  campsiteSiteName: string;
  campsiteLoopName?: string;
  campsiteType?: string;
  campsiteOccupancy?: [number, number];
  campsiteUseType?: string;
  availabilityStatus: string;
  recreationArea: string;
  recreationAreaId: string;
  facilityName: string;
  facilityId: string;
  bookingUrl: string;
  location?: { latitude?: number; longitude?: number };
  permittedEquipment?: Array<{ equipmentName: string; maxLength?: number }>;
  campsiteAttributes?: Array<{ attributeName: string; attributeValue?: string }>;
}

export interface CampgroundFacility {
  facilityName: string;
  recreationArea: string;
  facilityId: string;
  recreationAreaId: string;
  mapId?: string;
  coordinates?: { latitude?: number; longitude?: number };
}

export interface RecreationArea {
  recreationArea: string;
  recreationAreaId: string;
  recreationAreaLocation?: string;
  coordinates?: { latitude?: number; longitude?: number };
  description?: string;
}

export interface ListedCampsite {
  id: string;
  name: string;
  facilityId: string;
}

export interface SearchOutput {
  provider: ProviderName;
  query: NormalizedSearchInput;
  searchedAt: string;
  resultCount: number;
  results: AvailableCampsite[];
  warnings: string[];
}

export function availabilityKey(result: AvailableCampsite): string {
  return [
    result.provider,
    result.facilityId,
    result.campsiteId,
    result.bookingDate,
    result.bookingEndDate,
    result.bookingNights,
  ].join(":");
}
