import { isProviderName } from "./config.js";
import {
  buildSearchDays,
  buildSearchWindows,
  consolidateConsecutiveNights,
  discoverMonths,
  filterAcrossSites,
  overlapsWindows,
} from "./date-utils.js";
import { filterByEquipment } from "./equipment.js";
import { ValidationError } from "./errors.js";
import { availabilityKey, type AvailableCampsite, type NormalizedSearchInput, type SearchInput, type SearchOutput } from "./models.js";
import { getProvider } from "./providers/index.js";

export async function searchCampsites(input: SearchInput, now = new Date()): Promise<SearchOutput> {
  const warnings: string[] = [];
  const query = normalizeSearchInput(input, warnings, now);
  const searchDays = buildSearchDays(query.dateWindows, query.weekdays, query.weekendsOnly);
  const searchMonths = discoverMonths(searchDays);
  const provider = getProvider(query.provider);

  let results = await provider.searchAvailability({ ...query, searchDays, searchMonths });
  results = results.filter((result) => overlapsWindows(result, query.dateWindows));
  results = query.requireSameSite
    ? consolidateConsecutiveNights(results, query.nights)
    : filterAcrossSites(results, searchDays, query.nights);
  results = applyCommonFilters(results, query, warnings);
  results = dedupe(results);
  results = results
    .toSorted(
      (a, b) =>
        a.bookingDate.localeCompare(b.bookingDate) ||
        a.facilityName.localeCompare(b.facilityName) ||
        a.campsiteSiteName.localeCompare(b.campsiteSiteName),
    )
    .slice(0, query.limit);

  return {
    provider: query.provider,
    query,
    searchedAt: now.toISOString(),
    resultCount: results.length,
    results,
    warnings,
  };
}

export async function listCampgrounds(input: SearchInput) {
  const providerName = normalizeProvider(input.provider);
  return getProvider(providerName).findCampgrounds({ ...input, provider: providerName });
}

export async function listRecreationAreas(input: SearchInput) {
  const providerName = normalizeProvider(input.provider);
  const provider = getProvider(providerName);
  if (!provider.findRecreationAreas) return [];
  return provider.findRecreationAreas({ ...input, provider: providerName });
}

export async function listCampsites(input: SearchInput) {
  const providerName = normalizeProvider(input.provider);
  const provider = getProvider(providerName);
  if (!provider.listCampsites) return [];
  return provider.listCampsites({ ...input, provider: providerName });
}

function normalizeSearchInput(input: SearchInput, warnings: string[], now: Date): NormalizedSearchInput {
  const provider = normalizeProvider(input.provider);
  const nights = input.nights ?? 1;
  if (!Number.isInteger(nights) || nights < 1) {
    throw new ValidationError("nights must be an integer >= 1");
  }
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const requireSameSite = input.requireSameSite ?? true;
  const dateWindows = buildSearchWindows(input, warnings, now);
  return {
    ...input,
    provider,
    nights,
    requireSameSite,
    limit,
    dateWindows,
  };
}

function normalizeProvider(provider: SearchInput["provider"]): NormalizedSearchInput["provider"] {
  const value = provider ?? "RecreationDotGov";
  if (!isProviderName(value)) {
    throw new ValidationError(`Unsupported provider: ${String(value)}`);
  }
  return value;
}

function applyCommonFilters(results: AvailableCampsite[], query: NormalizedSearchInput, warnings: string[]): AvailableCampsite[] {
  let filtered = results;
  const campsiteIds = new Set((query.campsiteIds ?? []).map(String));
  if (campsiteIds.size > 0) {
    filtered = filtered.filter((result) => campsiteIds.has(result.campsiteId));
  }
  const ignoredNames = new Set(query.ignoreCampsiteNames ?? []);
  if (ignoredNames.size > 0) {
    filtered = filtered.filter((result) => !ignoredNames.has(result.campsiteSiteName));
  }
  const loops = new Set((query.subCampgrounds ?? []).map((loop) => loop.toLowerCase()));
  if (loops.size > 0) {
    filtered = filtered.filter((result) => result.campsiteLoopName && loops.has(result.campsiteLoopName.toLowerCase()));
  }
  if (query.equipment?.length && query.provider !== "RecreationDotGov") {
    warnings.push(`${query.provider} does not support equipment filtering.`);
  } else {
    filtered = filterByEquipment(filtered, query.equipment, warnings);
  }
  return filtered;
}

function dedupe(results: AvailableCampsite[]): AvailableCampsite[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    const key = availabilityKey(result);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
