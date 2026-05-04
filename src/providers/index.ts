import { ValidationError } from "../errors.js";
import type { ProviderName } from "../models.js";
import type { CampsiteProvider } from "./base.js";
import { RecreationGovProvider } from "./recreation-gov.js";
import { ReserveCaliforniaProvider } from "./usedirect.js";

export function getProvider(provider: ProviderName): CampsiteProvider {
  switch (provider) {
    case "RecreationDotGov":
      return new RecreationGovProvider();
    case "ReserveCalifornia":
      return new ReserveCaliforniaProvider();
    default:
      throw new ValidationError(`Unsupported provider: ${provider satisfies never}`);
  }
}
