# Campsites Notion Worker TypeScript Port Spec

## Source Baseline

This spec is based on local shallow clones of:

- `ggydush/campsites` at `6b0ada50fd485d956d2fe83aa5b6aa8f51fcd414` (`2026-03-19`, "fix: Remove date because its in log message")
- `juftin/camply` at `8113b707cb2678666db440994fa77d37908fb586` (`2026-03-04`, "camply 0.34.1")

Local reference paths:

- `.refs/campsites`
- `.refs/camply`
- `.refs/ntn-template`

The TypeScript implementation should be a Notion Worker project initialized with:

```sh
ntn workers new . --no-git
npm install
ntn workers deploy
```

The current `ntn` template uses Node `>=22`, TypeScript `>=5.8`, and exports a default `Worker` from `src/index.ts`. Tools are defined with `worker.tool(...)`, inputs use `@notionhq/workers/schema-builder`, and optional Notion databases/syncs use `@notionhq/workers/schema` and `@notionhq/workers/builder`.

## Goal

Build a TypeScript/Node Notion Worker that can search campsite availability, normalize results, and expose those searches to Notion agents.

The port should combine:

- The compact polling/search/notification behavior from `ggydush/campsites`.
- The provider abstraction, richer result model, multi-window searches, consecutive-night handling, equipment filtering, and offline de-duplication concepts from `camply`.
- The Notion Worker runtime shape: tools first, with optional managed database syncs for persisted availability tracking.

## Product Surface

### Primary Notion Tool: `searchCampsites`

Purpose: search campsite availability on demand and return normalized results.

Input schema:

- `provider`: enum string, default `"RecreationDotGov"`.
- `recreationAreaIds`: optional array of strings/numbers.
- `campgroundIds`: optional array of strings/numbers.
- `campgroundNames`: optional array of strings. Supported for the lightweight Recreation.gov search path and ReserveCalifornia facility lookup.
- `campsiteIds`: optional array of strings/numbers.
- `startDate`: ISO date string, required unless `dateWindows` is provided.
- `endDate`: ISO date string, required unless `dateWindows` is provided. This is checkout date and is exclusive.
- `dateWindows`: optional array of `{ startDate, endDate }`.
- `weekdays`: optional array of weekday names or abbreviations. Monday = 0 through Sunday = 6.
- `weekendsOnly`: optional boolean. Adds Friday and Saturday to the weekday filter.
- `nights`: optional integer, default `1`.
- `requireSameSite`: optional boolean, default `true` for camply-style searches and available as a compatibility switch for `ggydush/campsites` behavior.
- `equipment`: optional array of `{ type, length }`, Recreation.gov only. Types: `tent`, `rv`, `trailer`, `vehicle`.
- `subCampgrounds`: optional array of loop/sub-campground names, useful for the `ggydush/campsites` compatibility path.
- `ignoreCampsiteNames`: optional array of exact campsite names to exclude.
- `limit`: optional integer, default `50`, max `200`.

Output schema:

- `provider`
- `query`
- `searchedAt`
- `resultCount`
- `results`: array of `AvailableCampsite`
- `warnings`: array of strings

### Secondary Tool: `listCampgrounds`

Purpose: resolve human searches into campground/facility IDs.

Input:

- `provider`
- `search`: optional string
- `state`: optional string
- `recreationAreaIds`: optional array
- `campgroundIds`: optional array
- `campsiteIds`: optional array

Output:

- array of normalized `CampgroundFacility`

### Secondary Tool: `listRecreationAreas`

Purpose: resolve recreation areas and IDs.

Input:

- `provider`
- `search`: optional string
- `state`: optional string

Output:

- array of normalized `RecreationArea`

### Secondary Tool: `listCampsites`

Purpose: list campsite/unit IDs for a campground or recreation area.

Input:

- `provider`
- `recreationAreaIds`: optional array
- `campgroundIds`: optional array

Output:

- array of `{ id, name, facilityId }`

### Optional Sync: `campsiteAvailabilitySync`

Purpose: persist search results into a managed Notion database on a schedule.

Mode:

- `replace` for a bounded configured search returning the current availability set.
- Schedule default `"30m"`, configurable in code to `"15m"`, `"1h"`, `"manual"`, etc.

Database primary key:

- `Availability Key`

Properties:

- `Name` title: `${facilityName} ${campsiteSiteName} ${bookingDate}`
- `Availability Key` rich text
- `Provider` select
- `Recreation Area` rich text
- `Recreation Area ID` rich text
- `Facility` rich text
- `Facility ID` rich text
- `Campsite` rich text
- `Campsite ID` rich text
- `Loop` rich text
- `Type` rich text
- `Use Type` rich text
- `Status` select
- `Booking Start` date
- `Booking End` date
- `Nights` number
- `Booking URL` url
- `Latitude` number
- `Longitude` number
- `Equipment` multi-select or rich text

## Core Data Models

### `SearchWindow`

- `startDate: DateOnly`
- `endDate: DateOnly`
- Validation:
  - If `startDate` is before today, coerce it to today.
  - If `endDate` is before today, reject it.
  - `endDate` is exclusive checkout date.
- `getDateRange()` returns every booking night from start inclusive to end exclusive.
- `getCurrentStartDate()` returns max(today, startDate).

### `AvailableCampsite`

Provider-neutral output model:

- `provider: ProviderName`
- `campsiteId: string`
- `bookingDate: ISO datetime/date`
- `bookingEndDate: ISO datetime/date`
- `bookingNights: number`
- `campsiteSiteName: string`
- `campsiteLoopName?: string`
- `campsiteType?: string`
- `campsiteOccupancy?: [number, number]`
- `campsiteUseType?: string`
- `availabilityStatus: string`
- `recreationArea: string`
- `recreationAreaId: string`
- `facilityName: string`
- `facilityId: string`
- `bookingUrl: string`
- `location?: { latitude?: number; longitude?: number }`
- `permittedEquipment?: Array<{ equipmentName: string; maxLength?: number }>`
- `campsiteAttributes?: Array<{ attributeName: string; attributeValue?: string }>`

Identity/de-duplication key:

```txt
${provider}:${facilityId}:${campsiteId}:${bookingDate}:${bookingEndDate}:${bookingNights}
```

### `CampgroundFacility`

- `facilityName`
- `recreationArea`
- `facilityId`
- `recreationAreaId`
- `mapId?`
- `coordinates?`

### `RecreationArea`

- `recreationArea`
- `recreationAreaId`
- `recreationAreaLocation?`
- `coordinates?`
- `description?`

## Search Semantics

### Date Filtering

Build a unique set of search days from all windows. Remove days before today. Apply weekday filtering:

- If `weekendsOnly`, include Friday and Saturday.
- If `weekdays` is empty and `weekendsOnly` is false, include all days.
- Accept full weekday names and camply abbreviations: `MON`, `TUE`, `TUES`, `WED`, `THU`, `THUR`, `THURS`, `FRI`, `SAT`, `SUN`.

### Month Discovery

Providers that search by month must search every unique first-of-month represented by the selected search days. Past months are ignored.

### Consecutive Night Consolidation

Provider APIs typically return one-night availability rows. Convert those into stays:

1. Group nightly rows by `provider + facilityId + campsiteId`.
2. Sort each group by `bookingDate`.
3. Split into consecutive date runs.
4. For each run, emit every contiguous subsequence of length `nights`.
5. Set:
   - `bookingDate` to the first night.
   - `bookingEndDate` to first night + `nights`.
   - `bookingNights` to `nights`.
   - `bookingUrl` from the first night.

If `requireSameSite` is false, allow the lightweight `ggydush/campsites` behavior: for each requested start date, require that at least one site is available for each night, but nights may be at different sites. In normalized output, keep the individual nightly site rows rather than pretending a single site is available for the whole stay.

### Result Filtering

Apply filters in this order:

1. Provider availability status filter.
2. Date/window overlap.
3. Consecutive-night consolidation.
4. Specific campsite ID filter.
5. `ignoreCampsiteNames`.
6. `subCampgrounds` / loop filter.
7. Equipment filter.
8. Sort by `bookingDate`, `facilityName`, `campsiteSiteName`.
9. Apply `limit`.

### Equipment Filtering

Recreation.gov supports normalized equipment types:

- `tent`: `"Tent"`, `"Large Tent Over 9X12"`, `"Large Tent Over 9X12`"`, `"Small Tent"`
- `rv`: `"RV"`, `"Pop up"`, `"Caravan/Camper Van"`, `"RV/Motorhome"`, `"Fifth Wheel"`
- `trailer`: `"Trailer"`
- `vehicle`: `"Pickup Camper"`, `"Vehicle"`, `"Car"`

For each requested equipment item:

- Match normalized equipment type case-insensitively.
- If `length` is provided and greater than zero, require `maxLength >= length`.
- A campsite matches if it satisfies at least one requested equipment item.

## Provider Architecture

Define:

```ts
interface CampsiteProvider {
  name: ProviderName;
  findRecreationAreas?(input): Promise<RecreationArea[]>;
  findCampgrounds(input): Promise<CampgroundFacility[]>;
  listCampsites?(input): Promise<ListedCampsite[]>;
  searchAvailability(input): Promise<AvailableCampsite[]>;
}
```

Common provider behavior:

- Use `fetch` on Node 22.
- Add browser-like headers and random/user-configurable User-Agent.
- Use JSON parsing with runtime validation. Prefer `zod` or local type guards.
- Retry transient failures:
  - Retry 5xx and network errors.
  - Exponential backoff for metadata/API calls.
  - Provider-specific rate limits where known.
- Throw typed errors: `ProviderError`, `ProviderSearchError`, `ValidationError`, `NoResultsError`.

## Provider: Recreation.gov

### Scope

Initial implementation must support campsite searches. Camply also includes tickets/tours/timed entry variants; design should leave room for those as future providers but they are not required for the first implementation.

### APIs

RIDB API:

- Base: `https://ridb.recreation.gov/api/v1/`
- `GET /recareas`
- `GET /recareas/{recAreaId}/facilities`
- `GET /facilities`
- `GET /facilities/{facilityId}`
- `GET /campsites/{campsiteId}`
- Requires `apikey` header.
- Environment variable: `RIDB_API_KEY`.
- If no key is configured, the Python camply repo embeds a public service key; for the TypeScript port, prefer requiring `RIDB_API_KEY` and return a clear error if missing.

Booking/search API:

- Base: `https://www.recreation.gov`
- Search by name compatibility path from `ggydush/campsites`: `GET /api/search?q={query}` and use `entity_id`.
- Monthly availability: `GET /api/camps/availability/campground/{campgroundId}/month?start_date=YYYY-MM-01T00:00:00.000Z`
- Campsite metadata: `GET /api/search/campsites?start=0&size=1000&fq=asset_id:{facilityId}&include_non_site_specific_campsites=true`
- Booking URL: `https://www.recreation.gov/camping/campsites/{campsiteId}`
- Campground URL: `https://www.recreation.gov/camping/campgrounds/{campgroundId}`

Headers:

- Standard browser headers.
- `Referer: https://www.recreation.gov/`
- Random or configured Chrome-like `User-Agent`.

Rate limiting:

- Booking API: no more than 3 requests/second.
- Between campground monthly searches, sleep/jitter around 1.01 to 1.51 seconds when searching multiple campgrounds.

Availability parsing:

- Unavailable statuses:
  - `Reserved`
  - `Not Available`
  - `Not Reservable`
  - `Not Reservable Management`
  - `Not Available Cutoff`
  - `Lottery`
  - `Open`
  - `NYR`
  - `Closed`
- Anything not in that unavailable list is treated as available.
- The lightweight repo only treats `"Available"` as available and excludes `type_of_use === "Day"` picnic/day sites. Preserve day-use exclusion for campsite searches.

Campground lookup:

- If `campgroundIds` provided, retrieve facility metadata through RIDB and validate:
  - `FacilityTypeDescription === "Campground"`
  - `Enabled === true`
  - `Reservable === true`
- If `recreationAreaIds` provided, use `/recareas/{id}/facilities`, filter as above.
- If `campsiteIds` provided, call `/campsites/{id}`, map to `FacilityID`, then search those facilities.
- If `campgroundNames` provided, use `/api/search?q=...` for compatibility, but prefer ID-based RIDB flows when possible.

Metadata parsing:

- `permitted_equipment`, attributes, latitude, and longitude come from `/api/search/campsites`.
- Store metadata in a map keyed by campsite ID.

## Provider: ReserveCalifornia / UseDirect

### Scope

Initial implementation must support ReserveCalifornia. The provider should be generic enough to add the other UseDirect variants from camply:

- AlabamaStateParks
- ArizonaStateParks
- FairfaxCountyParks
- FloridaStateParks
- MaricopaCountyParks
- MinnesotaStateParks
- MissouriStateParks
- NorthernTerritory
- OhioStateParks
- OregonMetro
- VirginiaStateParks

### ReserveCalifornia Config

- `baseUrl`: `https://california-rdr.prod.cali.rd12.recreation-management.tylerapp.com`
- `campgroundUrl`: `https://www.reservecalifornia.com`
- `stateCode`: `CA`
- `rdrPath`: empty string
- Date format for availability requests: `MM-DD-YYYY`

### APIs

Metadata:

- `GET /rdr/search/filters`
- `GET /rdr/fd/citypark`
- `GET /rdr/fd/places`
- `GET /rdr/fd/facilities`

Search/facility compatibility path from `ggydush/campsites`:

- `GET /rdr/fd/citypark/namecontains/{urlEncodedQuery}`
- `POST /rdr/search/place` with `{ PlaceId, StartDate }`
- Use `SelectedPlace.Facilities` to return facility IDs.

Availability:

- `POST /rdr/search/grid`
- Body:
  - `FacilityId`
  - `StartDate`
  - `EndDate`
  - `WebOnly: true`
  - `UnitSort: "orderby"`
  - `InSeasonOnly: true`
  - Optional fields: `IsADA`, `MinVehicleLength`, `UnitCategoryId`, `UnitTypesGroupIds`, `SleepingUnitId`

Rate limiting:

- 1 availability request/second.

Availability parsing:

- Response path: `Facility.Units[*].Slices[*]`.
- A slice is available when `IsFree === true`.
- `bookingDate` is `slice.Date`.
- `bookingEndDate` is `slice.Date + 1 day` before consolidation.
- `availabilityStatus`: `"Available"` or `"Unavailable"`.
- `campsiteId`: `unit.UnitId`.
- `campsiteSiteName`: `unit.Name`.
- `facilityName`: metadata facility name.
- `recreationArea`: metadata place name.
- `bookingUrl`: `${campgroundUrl}/Web/Default.aspx#!park/{recreationAreaId}/{facilityId}` for ReserveCalifornia.
- `campsiteType`: `UnitCategoryName`.
- `campsiteUseType`: `UnitTypesGroupName`.
- `location`: facility latitude/longitude.

Metadata cache:

- Camply caches UseDirect metadata JSON for one day. In a hosted worker, prefer in-memory cache with timestamp per provider. If later a durable Notion database or KV store is available, persist metadata there.
- During active search, do not invalidate metadata mid-run.

Specific campsite validation:

- If `campsiteIds` are provided for UseDirect, fetch campsite metadata for the selected facility IDs and reject unknown campsite IDs.

## Provider: GoingToCamp

Camply supports GoingToCamp, but it is not required for the first build unless explicitly prioritized. The architecture must leave a provider slot for it.

Important semantics to preserve when implemented:

- Requires exactly one recreation area ID.
- Requires campground IDs for campsite search.
- Uses provider-specific equipment IDs, not normalized equipment names.
- Searches a whole date window per campground rather than efficient multi-campground filtering.
- Skips zero-capacity sites.

## Notification and Persistence Semantics

Notion Worker tools are request/response and should not sleep indefinitely. Therefore, do not port infinite CLI loops directly into a tool.

Port behavior as follows:

- `searchCampsites`: one-shot search, returns results.
- `campsiteAvailabilitySync`: scheduled search, persists results in Notion.
- Optional future `checkAndNotifyCampsites`: one-shot search plus notification/webhook delivery.

Deduplication:

- For a single invocation, de-dupe by `Availability Key`.
- For syncs, the Notion database primary key provides persistence.
- For notification-style tools, accept an optional `previousKeys` array and return `newResults` plus `seenKeys`.

Notification channels:

- Initial TypeScript worker should support `"silent"` by returning/logging.
- Optional channels, compatible with both projects:
  - Email via SMTP or API provider
  - Twilio SMS
  - Webhook
  - Slack
  - Telegram
  - Ntfy
  - Pushbullet
  - Pushover
  - Apprise-compatible webhook if feasible

First-try notification behavior from camply:

- If non-silent notifications are used and more than 5 results are found on the first attempt, send only the first 5 unless `notifyFirstTry` is true.
- For later attempts, cap batches at 20.

## Error Handling

Return structured warnings for recoverable problems:

- Unknown equipment type ignored.
- Provider does not support equipment filtering.
- Search date was coerced to today.
- No campgrounds found.
- Name lookup produced ambiguous or no results.

Throw tool errors for invalid input:

- No search target supplied for providers requiring one.
- Missing date windows.
- Mismatched multiple start/end dates.
- `nights < 1`.
- `searchOnce` combined with continuous/search-forever concepts in any future notification tool.
- Missing required provider API key if required.
- Unsupported provider.

For HTTP:

- Include provider, endpoint class, status code, and short response body snippet.
- Do not expose secret headers or tokens.
- Retry 5xx and network errors.
- Do not retry 4xx except documented provider transient statuses.

## Suggested TypeScript File Layout

```txt
src/index.ts
src/models.ts
src/date-utils.ts
src/search.ts
src/providers/base.ts
src/providers/recreation-gov.ts
src/providers/usedirect.ts
src/providers/index.ts
src/equipment.ts
src/http.ts
src/notion-sync.ts
src/errors.ts
src/config.ts
src/__tests__/
```

Responsibilities:

- `index.ts`: Notion Worker registration only.
- `models.ts`: interfaces/types and runtime validators.
- `date-utils.ts`: date parsing, windows, weekdays, month calculation, consecutive-night grouping.
- `search.ts`: provider-independent orchestration and filters.
- `providers/base.ts`: provider interface and shared HTTP helpers.
- `providers/recreation-gov.ts`: RIDB and booking API.
- `providers/usedirect.ts`: ReserveCalifornia plus configurable UseDirect variants.
- `equipment.ts`: normalized equipment mapping/filtering.
- `http.ts`: fetch wrapper, retry, rate limit/pacer helpers.
- `notion-sync.ts`: database schema and sync mapping.
- `config.ts`: provider constants and env var names.

## Notion Worker Implementation Requirements

`src/index.ts` must:

- `import { Worker } from "@notionhq/workers";`
- `import { j } from "@notionhq/workers/schema-builder";`
- Create `const worker = new Worker();`
- `export default worker;`
- Register tools with stable keys:
  - `searchCampsites`
  - `listCampgrounds`
  - `listRecreationAreas`
  - `listCampsites`
- Optionally register `campsiteAvailabilitySync`.

Local checks:

```sh
npm run check
npm run build
ntn workers exec searchCampsites --local -d '{"provider":"RecreationDotGov",...}'
```

Deployment:

```sh
ntn workers deploy --name campsite-search
```

Secrets:

```sh
ntn workers env set RIDB_API_KEY=...
ntn workers env pull
```

## Acceptance Tests

Unit tests:

- Date windows coerce past start date to today and reject past end date.
- Weekday parsing handles full names and abbreviations.
- Month discovery returns unique first-of-month dates.
- Consecutive-night consolidation emits all valid subsequences.
- `requireSameSite=false` can satisfy multi-night availability across different sites.
- Equipment filtering maps Recreation.gov raw names to normalized equipment names.
- De-dupe key is stable.
- ReserveCalifornia grid slices parse into one-night rows.
- Recreation.gov availability statuses exclude the unavailable list and day-use sites.

Integration tests with recorded fixtures:

- Recreation.gov campground search by campground ID.
- Recreation.gov search by recreation area ID.
- Recreation.gov search by campsite ID.
- Recreation.gov equipment filter.
- ReserveCalifornia list recreation areas/campgrounds from cached metadata.
- ReserveCalifornia availability grid parsing.

Worker tests:

- `ntn workers exec searchCampsites --local` returns JSON matching output schema.
- Invalid input returns a clear worker error.
- `listCampgrounds` and `listRecreationAreas` return normalized IDs.
- Sync preview returns upsert changes with expected Notion properties.

## Implementation Phases

### Phase 1: Worker Scaffold and Core Search

- Initialize worker with `ntn workers new`.
- Add models, date utilities, errors, HTTP retry/rate limit helpers.
- Implement `searchCampsites` one-shot flow.
- Implement Recreation.gov by campground ID and name.
- Implement ReserveCalifornia by facility ID and facility lookup.

### Phase 2: Camply Parity for Core Providers

- Add RIDB recreation area/campground/campsite resolution.
- Add Recreation.gov campsite metadata and equipment filtering.
- Add UseDirect metadata cache and list tools.
- Add consecutive-night consolidation and multi-window support.
- Add local tests and fixture tests.

### Phase 3: Notion Persistence

- Add managed database and `campsiteAvailabilitySync`.
- Map normalized campsite results to Notion properties.
- Add sync preview tests.

### Phase 4: Notifications and Provider Expansion

- Add webhook/Twilio/email notification tool if needed.
- Add GoingToCamp.
- Add more UseDirect provider configs.
- Add Recreation.gov ticket/timed-entry variants if needed.

## Known Differences from Python Projects

- No infinite polling loop inside a Notion tool. Polling becomes a Notion scheduled sync or repeated tool execution.
- No pickle persistence. Use JSON-compatible keys/results and Notion database primary keys.
- Runtime validation should replace Python Pydantic with TypeScript validators.
- The TypeScript port should require explicit secrets rather than embedding API keys.
- Logs should be plain structured logs; Notion tool results should carry human-readable summaries and machine-readable results.

