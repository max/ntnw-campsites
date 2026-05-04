import { RIDB_API_KEY_ENV, recreationGovConfig } from "../config.js";
import { ProviderError, ValidationError } from "../errors.js";
import { fetchJson, Pacer } from "../http.js";
import type { AvailableCampsite, CampgroundFacility, ListedCampsite, RecreationArea, SearchInput } from "../models.js";
import type { CampsiteProvider, ProviderSearchInput } from "./base.js";
import { ids } from "./base.js";

const unavailableStatuses = new Set([
  "Reserved",
  "Not Available",
  "Not Reservable",
  "Not Reservable Management",
  "Not Available Cutoff",
  "Lottery",
  "Open",
  "NYR",
  "Closed",
]);

interface RidbResponse<T> {
  RECDATA?: T[];
}

interface RecreationGovSearchResponse {
  entity_id?: string | number;
}

interface AvailabilityResponse {
  campsites?: Record<string, RecreationGovCampsite>;
}

interface RecreationGovCampsite {
  availabilities?: Record<string, string>;
  campsite_id?: string | number;
  site?: string;
  type_of_use?: string;
  min_num_people?: number;
  max_num_people?: number;
  loop?: string;
  campsite_type?: string;
  campsite_reserve_type?: string;
}

interface CampsiteMetadataResponse {
  campsites?: Array<{
    id?: string | number;
    CampsiteID?: string | number;
    name?: string;
    permitted_equipment?: Array<{ equipment_name?: string; max_length?: number | string }>;
    attributes?: Array<{ attribute_name?: string; attribute_value?: string }>;
    latitude?: number;
    longitude?: number;
  }>;
  results?: Array<Record<string, unknown>>;
}

export class RecreationGovProvider implements CampsiteProvider {
  readonly name = recreationGovConfig.provider;
  private readonly pacer = new Pacer(350);

  async findRecreationAreas(input: SearchInput): Promise<RecreationArea[]> {
    const apiKey = requireRidbApiKey();
    const search = input.search ?? input.campgroundNames?.[0] ?? undefined;
    const response = await fetchJson<RidbResponse<Record<string, unknown>>>(`${recreationGovConfig.ridbBaseUrl}/recareas`, {
      provider: this.name,
      endpointName: "RIDB recareas",
      query: { query: search, state: input.state as string | undefined, limit: 50 },
      headers: { apikey: apiKey },
    });
    return (response.RECDATA ?? []).map((area) => ({
      recreationArea: String(area.RecAreaName ?? ""),
      recreationAreaId: String(area.RecAreaID ?? ""),
      recreationAreaLocation: readRecAreaCity(area),
      coordinates: {
        latitude: numberOrUndefined(area.RecAreaLatitude),
        longitude: numberOrUndefined(area.RecAreaLongitude),
      },
      description: typeof area.RecAreaDescription === "string" ? area.RecAreaDescription : undefined,
    }));
  }

  async findCampgrounds(input: SearchInput): Promise<CampgroundFacility[]> {
    const campgroundIds = ids(input.campgroundIds);
    if (campgroundIds.length > 0) {
      return Promise.all(campgroundIds.map((id) => this.getFacility(id)));
    }

    const recreationAreaIds = ids(input.recreationAreaIds);
    if (recreationAreaIds.length > 0) {
      const nested = await Promise.all(recreationAreaIds.map((id) => this.getFacilitiesForRecArea(id)));
      return nested.flat();
    }

    const campgroundNames = input.campgroundNames?.length ? input.campgroundNames : input.search ? [input.search] : [];
    if (campgroundNames.length) {
      const facilities = await Promise.all(campgroundNames.map((name) => this.findCampgroundByName(name)));
      return facilities;
    }

    throw new ValidationError("Recreation.gov searches require campgroundIds, recreationAreaIds, campsiteIds, or campgroundNames");
  }

  async listCampsites(input: SearchInput): Promise<ListedCampsite[]> {
    const facilities = await this.findCampgrounds(input);
    const nested = await Promise.all(facilities.map((facility) => this.fetchCampsiteMetadata(facility.facilityId)));
    return nested.flatMap((metadata, index) =>
      [...metadata.entries()].map(([id, item]) => ({
        id,
        name: item.name ?? id,
        facilityId: facilities[index]!.facilityId,
      })),
    );
  }

  async searchAvailability(input: ProviderSearchInput): Promise<AvailableCampsite[]> {
    const facilities = await this.findCampgrounds(input);
    const campsiteFilter = new Set(ids(input.campsiteIds));
    const rows: AvailableCampsite[] = [];

    for (const facility of facilities) {
      const metadata = await this.fetchCampsiteMetadata(facility.facilityId);
      for (const month of input.searchMonths) {
        await this.pacer.wait();
        const response = await fetchJson<AvailabilityResponse>(
          `${recreationGovConfig.bookingBaseUrl}/api/camps/availability/campground/${facility.facilityId}/month`,
          {
            provider: this.name,
            endpointName: "campground monthly availability",
            query: { start_date: `${month}T00:00:00.000Z` },
            headers: { Referer: `${recreationGovConfig.bookingBaseUrl}/` },
          },
        );

        for (const campsite of Object.values(response.campsites ?? {})) {
          if (campsite.type_of_use === "Day") continue;
          const campsiteId = String(campsite.campsite_id ?? "");
          if (!campsiteId || (campsiteFilter.size > 0 && !campsiteFilter.has(campsiteId))) continue;
          for (const [dateTime, status] of Object.entries(campsite.availabilities ?? {})) {
            const bookingDate = dateTime.slice(0, 10);
            if (!input.searchDays.includes(bookingDate) || unavailableStatuses.has(status)) continue;
            const siteMetadata = metadata.get(campsiteId);
            rows.push({
              provider: this.name,
              campsiteId,
              bookingDate,
              bookingEndDate: addOneDayString(bookingDate),
              bookingNights: 1,
              campsiteSiteName: String(campsite.site ?? siteMetadata?.name ?? campsiteId),
              campsiteLoopName: campsite.loop,
              campsiteType: campsite.campsite_type,
              campsiteOccupancy:
                typeof campsite.min_num_people === "number" && typeof campsite.max_num_people === "number"
                  ? [campsite.min_num_people, campsite.max_num_people]
                  : undefined,
              campsiteUseType: campsite.campsite_reserve_type,
              availabilityStatus: status,
              recreationArea: facility.recreationArea,
              recreationAreaId: facility.recreationAreaId,
              facilityName: facility.facilityName,
              facilityId: facility.facilityId,
              bookingUrl: `${recreationGovConfig.bookingBaseUrl}/camping/campsites/${campsiteId}`,
              location: siteMetadata?.location ?? facility.coordinates,
              permittedEquipment: siteMetadata?.permittedEquipment,
              campsiteAttributes: siteMetadata?.campsiteAttributes,
            });
          }
        }
      }
    }
    return rows;
  }

  private async getFacility(facilityId: string): Promise<CampgroundFacility> {
    const apiKey = requireRidbApiKey();
    const facility = await fetchJson<Record<string, unknown>>(`${recreationGovConfig.ridbBaseUrl}/facilities/${facilityId}`, {
      provider: this.name,
      endpointName: "RIDB facility",
      headers: { apikey: apiKey },
    });
    return mapRidbFacility(facility);
  }

  private async getFacilitiesForRecArea(recAreaId: string): Promise<CampgroundFacility[]> {
    const apiKey = requireRidbApiKey();
    const response = await fetchJson<RidbResponse<Record<string, unknown>>>(
      `${recreationGovConfig.ridbBaseUrl}/recareas/${recAreaId}/facilities`,
      {
        provider: this.name,
        endpointName: "RIDB recarea facilities",
        headers: { apikey: apiKey },
        query: { limit: 50 },
      },
    );
    return (response.RECDATA ?? []).map(mapRidbFacility).filter((facility) => facility.facilityId);
  }

  private async findCampgroundByName(name: string): Promise<CampgroundFacility> {
    const response = await fetchJson<RecreationGovSearchResponse>(`${recreationGovConfig.bookingBaseUrl}/api/search`, {
      provider: this.name,
      endpointName: "search by name",
      query: { q: name },
      headers: { Referer: `${recreationGovConfig.bookingBaseUrl}/` },
    });
    if (!response.entity_id) throw new ProviderError(`No Recreation.gov campground found for ${name}`, this.name);
    const facilityId = String(response.entity_id);
    try {
      return await this.getFacility(facilityId);
    } catch {
      return { facilityId, facilityName: name, recreationArea: "", recreationAreaId: "" };
    }
  }

  private async fetchCampsiteMetadata(facilityId: string): Promise<Map<string, Metadata>> {
    const response = await fetchJson<CampsiteMetadataResponse>(`${recreationGovConfig.bookingBaseUrl}/api/search/campsites`, {
      provider: this.name,
      endpointName: "campsite metadata",
      query: { start: 0, size: 1000, fq: `asset_id:${facilityId}`, include_non_site_specific_campsites: "true" },
      headers: { Referer: `${recreationGovConfig.bookingBaseUrl}/` },
    });
    const entries = response.campsites ?? (response.results as CampsiteMetadataResponse["campsites"]) ?? [];
    const map = new Map<string, Metadata>();
    for (const entry of entries) {
      const id = String(entry.id ?? entry.CampsiteID ?? "");
      if (!id) continue;
      map.set(id, {
        name: entry.name,
        location: { latitude: entry.latitude, longitude: entry.longitude },
        permittedEquipment: entry.permitted_equipment?.map((item) => ({
          equipmentName: String(item.equipment_name ?? ""),
          maxLength: numberOrUndefined(item.max_length),
        })),
        campsiteAttributes: entry.attributes?.map((item) => ({
          attributeName: String(item.attribute_name ?? ""),
          attributeValue: item.attribute_value,
        })),
      });
    }
    return map;
  }
}

interface Metadata {
  name?: string;
  location?: { latitude?: number; longitude?: number };
  permittedEquipment?: Array<{ equipmentName: string; maxLength?: number }>;
  campsiteAttributes?: Array<{ attributeName: string; attributeValue?: string }>;
}

function requireRidbApiKey(): string {
  const apiKey = process.env[RIDB_API_KEY_ENV];
  if (!apiKey) {
    throw new ValidationError(`Missing ${RIDB_API_KEY_ENV}; set it with ntn workers env set ${RIDB_API_KEY_ENV}=...`);
  }
  return apiKey;
}

function mapRidbFacility(facility: Record<string, unknown>): CampgroundFacility {
  return {
    facilityName: String(facility.FacilityName ?? ""),
    recreationArea: String(facility.ParentRecAreaName ?? ""),
    facilityId: String(facility.FacilityID ?? ""),
    recreationAreaId: String(facility.ParentRecAreaID ?? ""),
    coordinates: {
      latitude: numberOrUndefined(facility.FacilityLatitude),
      longitude: numberOrUndefined(facility.FacilityLongitude),
    },
  };
}

function readRecAreaCity(area: Record<string, unknown>): string | undefined {
  const addresses = area.RECAREAADDRESS;
  if (!Array.isArray(addresses)) return undefined;
  const first = addresses[0] as Record<string, unknown> | undefined;
  return typeof first?.City === "string" ? first.City : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function addOneDayString(dateOnly: string): string {
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
