import type { ProviderName } from "./models.js";

export const providerNames = ["RecreationDotGov", "ReserveCalifornia"] as const;

export const RIDB_API_KEY_ENV = "RIDB_API_KEY";

export const recreationGovConfig = {
  provider: "RecreationDotGov" as const satisfies ProviderName,
  ridbBaseUrl: "https://ridb.recreation.gov/api/v1",
  bookingBaseUrl: "https://www.recreation.gov",
  maxBookingRequestsPerSecond: 3,
};

export const reserveCaliforniaConfig = {
  provider: "ReserveCalifornia" as const satisfies ProviderName,
  baseUrl: "https://california-rdr.prod.cali.rd12.recreation-management.tylerapp.com",
  campgroundUrl: "https://www.reservecalifornia.com",
  stateCode: "CA",
  maxRequestsPerSecond: 1,
};

export function isProviderName(value: unknown): value is ProviderName {
  return typeof value === "string" && providerNames.includes(value as ProviderName);
}
