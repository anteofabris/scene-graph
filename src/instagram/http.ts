import type { GraphApiResponse } from './types.js';

const BASE_DELAY_MS = 1000;
const MAX_RETRIES = 5;
const MAX_DELAY_MS = 60_000;

export class IgApiError extends Error {
  constructor(
    message: string,
    public readonly code: number,
    public readonly subcode?: number,
    public readonly fbtraceId?: string,
  ) {
    super(message);
    this.name = 'IgApiError';
  }
}

function jitter(ms: number): number {
  return ms * (0.5 + Math.random());
}

/**
 * Fetch a Graph API URL with exponential backoff + jitter on 429 / 5xx.
 * Throws IgApiError for non-retryable API errors.
 */
export async function fetchWithRetry<T>(url: string): Promise<GraphApiResponse<T>> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      const delay = Math.min(BASE_DELAY_MS * 2 ** (attempt - 1), MAX_DELAY_MS);
      await sleep(jitter(delay));
    }

    let res: Response;
    try {
      res = await fetch(url);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      continue; // network error — retry
    }

    // Retryable status codes
    if (res.status === 429 || res.status >= 500) {
      lastError = new Error(`HTTP ${res.status}`);
      continue;
    }

    const body = (await res.json()) as GraphApiResponse<T>;

    if (body.error) {
      throw new IgApiError(
        body.error.message,
        body.error.code,
        body.error.error_subcode,
        body.error.fbtrace_id,
      );
    }

    return body;
  }

  throw lastError ?? new Error('fetchWithRetry exhausted retries');
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
