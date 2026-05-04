import { Worker } from "@notionhq/workers";
import { j } from "@notionhq/workers/schema-builder";
import { listCampgrounds, listCampsites, listRecreationAreas, searchCampsites } from "./search.js";
import type { SearchInput } from "./models.js";

type JSONValue = string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue };

const worker = new Worker();
export default worker;

const idsSchema = j.array(j.anyOf(j.string(), j.number())).nullable();
const dateWindowSchema = j.object({
  startDate: j.string().describe("Inclusive check-in date as YYYY-MM-DD."),
  endDate: j.string().describe("Exclusive checkout date as YYYY-MM-DD."),
});

const equipmentSchema = j.object({
  type: j.string().describe("tent, rv, trailer, vehicle, or a Recreation.gov equipment name."),
  length: j.number().nullable(),
});

const searchSchema = j.object({
  provider: j.enum("RecreationDotGov", "ReserveCalifornia").nullable(),
  search: j.string().nullable(),
  state: j.string().nullable(),
  recreationAreaIds: idsSchema,
  campgroundIds: idsSchema,
  campgroundNames: j.array(j.string()).nullable(),
  campsiteIds: idsSchema,
  startDate: j.string().nullable(),
  endDate: j.string().nullable(),
  dateWindows: j.array(dateWindowSchema).nullable(),
  weekdays: j.array(j.string()).nullable(),
  weekendsOnly: j.boolean().nullable(),
  nights: j.number().nullable(),
  requireSameSite: j.boolean().nullable(),
  equipment: j.array(equipmentSchema).nullable(),
  subCampgrounds: j.array(j.string()).nullable(),
  ignoreCampsiteNames: j.array(j.string()).nullable(),
  limit: j.number().nullable(),
});

const listSchema = j.object({
  provider: j.enum("RecreationDotGov", "ReserveCalifornia").nullable(),
  search: j.string().nullable(),
  state: j.string().nullable(),
  recreationAreaIds: idsSchema,
  campgroundIds: idsSchema,
  campgroundNames: j.array(j.string()).nullable(),
  campsiteIds: idsSchema,
});

worker.tool("searchCampsites", {
  title: "Search Campsites",
  description: "Search campsite availability and return normalized provider-neutral results.",
  schema: searchSchema,
  execute: async (input) => (await searchCampsites(input as SearchInput)) as unknown as JSONValue,
});

worker.tool("listCampgrounds", {
  title: "List Campgrounds",
  description: "Resolve campground or facility IDs for a campsite provider.",
  schema: listSchema,
  execute: async (input) => (await listCampgrounds(input as SearchInput)) as unknown as JSONValue,
});

worker.tool("listRecreationAreas", {
  title: "List Recreation Areas",
  description: "Resolve recreation area IDs for a campsite provider.",
  schema: listSchema,
  execute: async (input) => (await listRecreationAreas(input as SearchInput)) as unknown as JSONValue,
});

worker.tool("listCampsites", {
  title: "List Campsites",
  description: "List campsite or unit IDs for a campground or recreation area.",
  schema: listSchema,
  execute: async (input) => (await listCampsites(input as SearchInput)) as unknown as JSONValue,
});
