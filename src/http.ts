import { ProviderError } from "./errors.js";

export interface JsonRequestOptions {
  method?: "GET" | "POST";
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  provider: string;
  endpointName: string;
  retries?: number;
}

const defaultHeaders = {
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent":
    process.env.CAMPSITES_USER_AGENT ??
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
};

export function withQuery(url: string, query?: JsonRequestOptions["query"]): string {
  if (!query) return url;
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) parsed.searchParams.set(key, String(value));
  }
  return parsed.toString();
}

export async function fetchJson<T>(url: string, options: JsonRequestOptions): Promise<T> {
  const requestUrl = withQuery(url, options.query);
  const retries = options.retries ?? 2;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(requestUrl, {
        method: options.method ?? "GET",
        headers: {
          ...defaultHeaders,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });

      if (!response.ok) {
        const snippet = (await response.text()).slice(0, 240);
        if (response.status >= 500 && attempt < retries) {
          await sleep(backoffMs(attempt));
          continue;
        }
        throw new ProviderError(
          `${options.provider} ${options.endpointName} failed with ${response.status}: ${snippet}`,
          options.provider,
          response.status,
        );
      }
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      if (error instanceof ProviderError || attempt >= retries) break;
      await sleep(backoffMs(attempt));
    }
  }

  if (lastError instanceof ProviderError) throw lastError;
  throw new ProviderError(`${options.provider} ${options.endpointName} request failed: ${String(lastError)}`, options.provider);
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  return 250 * 2 ** attempt + Math.floor(Math.random() * 100);
}

export class Pacer {
  private nextAt = 0;

  constructor(private readonly minIntervalMs: number) {}

  async wait(): Promise<void> {
    const now = Date.now();
    if (now < this.nextAt) {
      await sleep(this.nextAt - now);
    }
    this.nextAt = Date.now() + this.minIntervalMs;
  }
}
