import { reserveCaliforniaConfig } from "../config.js";
import { ValidationError } from "../errors.js";
import { fetchJson, Pacer } from "../http.js";
import type { AvailableCampsite, CampgroundFacility, ListedCampsite, RecreationArea, SearchInput } from "../models.js";
import type { CampsiteProvider, ProviderSearchInput } from "./base.js";
import { ids } from "./base.js";

interface NameContainsItem {
  Name?: string;
  PlaceId?: string | number;
}

interface PlaceResponse {
  SelectedPlace?: {
    Name?: string;
    PlaceId?: string | number;
    Facilities?: Record<string, UseDirectFacility>;
  } | null;
}

interface UseDirectFacility {
  FacilityId?: string | number;
  Name?: string;
  Latitude?: number | string;
  Longitude?: number | string;
}

interface GridResponse {
  Facility?: {
    FacilityId?: string | number;
    Name?: string;
    PlaceId?: string | number;
    PlaceName?: string;
    Latitude?: number | string;
    Longitude?: number | string;
    Units?: Record<string, UseDirectUnit>;
  };
}

interface UseDirectUnit {
  UnitId?: string | number;
  Name?: string;
  Campground?: string;
  UnitCategoryName?: string;
  UnitTypesGroupName?: string;
  Slices?: Record<string, { Date?: string; IsFree?: boolean }>;
}

export class ReserveCaliforniaProvider implements CampsiteProvider {
  readonly name = reserveCaliforniaConfig.provider;
  private readonly pacer = new Pacer(1000);

  async findRecreationAreas(input: SearchInput): Promise<RecreationArea[]> {
    const campgroundNames = input.campgroundNames?.length ? input.campgroundNames : input.search ? [input.search] : [];
    if (!campgroundNames.length) {
      return [];
    }
    const nested = await Promise.all(campgroundNames.map((name) => this.lookupPlaces(name)));
    return nested.flat().map((place) => ({
      recreationArea: String(place.Name ?? ""),
      recreationAreaId: String(place.PlaceId ?? ""),
      recreationAreaLocation: reserveCaliforniaConfig.stateCode,
    }));
  }

  async findCampgrounds(input: SearchInput): Promise<CampgroundFacility[]> {
    const facilityIds = ids(input.campgroundIds);
    if (facilityIds.length > 0) {
      return facilityIds.map((facilityId) => ({
        facilityId,
        facilityName: facilityId,
        recreationArea: "",
        recreationAreaId: "",
      }));
    }

    const campgroundNames = input.campgroundNames?.length ? input.campgroundNames : input.search ? [input.search] : [];
    if (campgroundNames.length) {
      const nested = await Promise.all(campgroundNames.map((name) => this.findFacilitiesByPlaceName(name)));
      return nested.flat();
    }

    throw new ValidationError("ReserveCalifornia searches require campgroundIds or campgroundNames");
  }

  async listCampsites(input: SearchInput): Promise<ListedCampsite[]> {
    const facilities = await this.findCampgrounds(input);
    const rows: ListedCampsite[] = [];
    for (const facility of facilities) {
      const grid = await this.fetchGrid(facility.facilityId, new Date().toISOString().slice(0, 10), addMonthsDateOnly(new Date(), 1));
      for (const unit of Object.values(grid.Facility?.Units ?? {})) {
        rows.push({ id: String(unit.UnitId ?? ""), name: String(unit.Name ?? ""), facilityId: facility.facilityId });
      }
    }
    return rows.filter((row) => row.id);
  }

  async searchAvailability(input: ProviderSearchInput): Promise<AvailableCampsite[]> {
    const facilities = await this.findCampgrounds(input);
    const campsiteFilter = new Set(ids(input.campsiteIds));
    const rows: AvailableCampsite[] = [];

    for (const facility of facilities) {
      await this.pacer.wait();
      const start = input.searchDays[0];
      const end = addDays(input.searchDays.at(-1) ?? start, 1);
      const grid = await this.fetchGrid(facility.facilityId, start, end);
      const gridFacility = grid.Facility;
      if (!gridFacility) continue;
      const facilityName = String(gridFacility.Name ?? facility.facilityName);
      const facilityId = String(gridFacility.FacilityId ?? facility.facilityId);
      const recreationAreaId = String(gridFacility.PlaceId ?? facility.recreationAreaId);
      const recreationArea = String(gridFacility.PlaceName ?? facility.recreationArea);
      const location = {
        latitude: numberOrUndefined(gridFacility.Latitude),
        longitude: numberOrUndefined(gridFacility.Longitude),
      };

      for (const unit of Object.values(gridFacility.Units ?? {})) {
        const campsiteId = String(unit.UnitId ?? "");
        if (!campsiteId || (campsiteFilter.size > 0 && !campsiteFilter.has(campsiteId))) continue;
        for (const slice of Object.values(unit.Slices ?? {})) {
          if (!slice.IsFree || !slice.Date || !input.searchDays.includes(slice.Date)) continue;
          rows.push({
            provider: this.name,
            campsiteId,
            bookingDate: slice.Date,
            bookingEndDate: addDays(slice.Date, 1),
            bookingNights: 1,
            campsiteSiteName: String(unit.Name ?? campsiteId),
            campsiteLoopName: unit.Campground,
            campsiteType: unit.UnitCategoryName,
            campsiteUseType: unit.UnitTypesGroupName,
            availabilityStatus: "Available",
            recreationArea,
            recreationAreaId,
            facilityName,
            facilityId,
            bookingUrl: `${reserveCaliforniaConfig.campgroundUrl}/Web/Default.aspx#!park/${recreationAreaId}/${facilityId}`,
            location,
          });
        }
      }
    }

    return rows;
  }

  private async lookupPlaces(name: string): Promise<NameContainsItem[]> {
    return fetchJson<NameContainsItem[]>(
      `${reserveCaliforniaConfig.baseUrl}/rdr/fd/citypark/namecontains/${encodeURIComponent(name)}`,
      {
        provider: this.name,
        endpointName: "place name lookup",
      },
    );
  }

  private async findFacilitiesByPlaceName(name: string): Promise<CampgroundFacility[]> {
    const places = await this.lookupPlaces(name);
    const topHit = places[0];
    if (!topHit?.PlaceId) return [];
    const response = await fetchJson<PlaceResponse>(`${reserveCaliforniaConfig.baseUrl}/rdr/search/place`, {
      provider: this.name,
      endpointName: "place facilities",
      method: "POST",
      body: { PlaceId: topHit.PlaceId, StartDate: formatUseDirectDate(new Date()) },
    });
    const selected = response.SelectedPlace;
    return Object.values(selected?.Facilities ?? {}).map((facility) => ({
      facilityName: String(facility.Name ?? ""),
      recreationArea: String(selected?.Name ?? topHit.Name ?? ""),
      facilityId: String(facility.FacilityId ?? ""),
      recreationAreaId: String(selected?.PlaceId ?? topHit.PlaceId ?? ""),
      coordinates: {
        latitude: numberOrUndefined(facility.Latitude),
        longitude: numberOrUndefined(facility.Longitude),
      },
    }));
  }

  private async fetchGrid(facilityId: string, startDate: string, endDate: string): Promise<GridResponse> {
    return fetchJson<GridResponse>(`${reserveCaliforniaConfig.baseUrl}/rdr/search/grid`, {
      provider: this.name,
      endpointName: "availability grid",
      method: "POST",
      body: {
        FacilityId: facilityId,
        StartDate: formatUseDirectDate(new Date(`${startDate}T00:00:00.000Z`)),
        EndDate: formatUseDirectDate(new Date(`${endDate}T00:00:00.000Z`)),
        WebOnly: true,
        UnitSort: "orderby",
        InSeasonOnly: true,
      },
    });
  }
}

export function parseReserveCaliforniaGrid(grid: GridResponse, searchDays: string[]): AvailableCampsite[] {
  const provider = reserveCaliforniaConfig.provider;
  const facility = grid.Facility;
  if (!facility) return [];
  const rows: AvailableCampsite[] = [];
  for (const unit of Object.values(facility.Units ?? {})) {
    for (const slice of Object.values(unit.Slices ?? {})) {
      if (!slice.IsFree || !slice.Date || !searchDays.includes(slice.Date)) continue;
      rows.push({
        provider,
        campsiteId: String(unit.UnitId ?? ""),
        bookingDate: slice.Date,
        bookingEndDate: addDays(slice.Date, 1),
        bookingNights: 1,
        campsiteSiteName: String(unit.Name ?? ""),
        campsiteLoopName: unit.Campground,
        campsiteType: unit.UnitCategoryName,
        campsiteUseType: unit.UnitTypesGroupName,
        availabilityStatus: "Available",
        recreationArea: String(facility.PlaceName ?? ""),
        recreationAreaId: String(facility.PlaceId ?? ""),
        facilityName: String(facility.Name ?? ""),
        facilityId: String(facility.FacilityId ?? ""),
        bookingUrl: `${reserveCaliforniaConfig.campgroundUrl}/Web/Default.aspx#!park/${String(facility.PlaceId ?? "")}/${String(
          facility.FacilityId ?? "",
        )}`,
        location: { latitude: numberOrUndefined(facility.Latitude), longitude: numberOrUndefined(facility.Longitude) },
      });
    }
  }
  return rows;
}

function formatUseDirectDate(date: Date): string {
  return `${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}-${date.getUTCFullYear()}`;
}

function addDays(dateOnly: string, days: number): string {
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addMonthsDateOnly(date: Date, months: number): string {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()));
  return copy.toISOString().slice(0, 10);
}

function numberOrUndefined(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
}
