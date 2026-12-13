interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class ExpiringSessionCache<T> {
  private entry: CacheEntry<T> | null = null;
  private inFlight: Promise<T | null> | null = null;

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(loader: () => Promise<T | null>): Promise<T | null> {
    if (this.entry && this.entry.expiresAt > this.now()) {
      return Promise.resolve(this.entry.value);
    }
    this.entry = null;
    if (this.inFlight) return this.inFlight;

    const request = loader()
      .then((value) => {
        if (value) this.entry = { value, expiresAt: this.now() + this.ttlMs };
        return value;
      })
      .finally(() => {
        if (this.inFlight === request) this.inFlight = null;
      });
    this.inFlight = request;
    return request;
  }

  invalidate(expectedValue?: T): void {
    if (expectedValue === undefined || this.entry?.value === expectedValue) {
      this.entry = null;
    }
  }
}

export async function fetchWithSessionRetry<TSession>(
  getSession: () => Promise<TSession | null>,
  invalidateSession: (session: TSession) => void,
  send: (session: TSession | null) => Promise<Response>,
): Promise<Response> {
  const session = await getSession();
  const response = await send(session);
  if (response.status !== 401 && response.status !== 403) return response;

  if (session) invalidateSession(session);
  const refreshedSession = await getSession();
  if (!refreshedSession) return response;

  const retryResponse = await send(refreshedSession);
  if (retryResponse.status === 401 || retryResponse.status === 403) {
    invalidateSession(refreshedSession);
  }
  return retryResponse;
}
