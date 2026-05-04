import { Worker } from "@notionhq/workers";
import { j, type SchemaBuilder } from "@notionhq/workers/schema-builder";
import { listCampgrounds, listCampsites, listRecreationAreas, searchCampsites } from "./search.js";
import type { SearchInput } from "./models.js";

type JSONValue = string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue };

const worker = new Worker();
export default worker;

const looseObjectSchema = makeUnsafeSchema<Record<string, JSONValue>>({
  type: "object",
  additionalProperties: true,
});

worker.tool("searchCampsites", {
  title: "Search Campsites",
  description: "Search campsite availability and return normalized provider-neutral results.",
  schema: looseObjectSchema,
  execute: async (input) => (await searchCampsites(input as SearchInput)) as unknown as JSONValue,
});

worker.tool("listCampgrounds", {
  title: "List Campgrounds",
  description: "Resolve campground or facility IDs for a campsite provider.",
  schema: looseObjectSchema,
  execute: async (input) => (await listCampgrounds(input as SearchInput)) as unknown as JSONValue,
});

worker.tool("listRecreationAreas", {
  title: "List Recreation Areas",
  description: "Resolve recreation area IDs for a campsite provider.",
  schema: looseObjectSchema,
  execute: async (input) => (await listRecreationAreas(input as SearchInput)) as unknown as JSONValue,
});

worker.tool("listCampsites", {
  title: "List Campsites",
  description: "List campsite or unit IDs for a campground or recreation area.",
  schema: looseObjectSchema,
  execute: async (input) => (await listCampsites(input as SearchInput)) as unknown as JSONValue,
});

function makeUnsafeSchema<T>(schema: Record<string, unknown>): SchemaBuilder<T> {
  const base = j.object({});
  const schemaSymbol = Object.getOwnPropertySymbols(base)[0];
  if (!schemaSymbol) {
    throw new Error("Unable to construct worker schema");
  }
  const make = (nextSchema: Record<string, unknown>): SchemaBuilder<T> =>
    ({
      [schemaSymbol]: nextSchema,
      describe(text: string) {
        return make({ ...nextSchema, description: text });
      },
      nullable() {
        return make({ anyOf: [nextSchema, { type: "null" }] });
      },
    }) as unknown as SchemaBuilder<T>;
  return make(schema);
}
