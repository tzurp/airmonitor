const STATION_DATA_FRESHNESS_WINDOW_MS = 30 * 60 * 1000;
const STATION_CACHE_STORAGE_PREFIX = "airmonitor.stationLatestCache.";
const stationLatestCache = new Map();
const stationLatestInFlight = new Map();

hydrateStationCacheFromSessionStorage();

export class AirApiClient {
  constructor({
    baseUrl = "https://proud-star-44eb.bedekbyte.workers.dev/v1/envista",
    token = "71e67c41-8478-4310-9293-196f559493ca",
    fetchImpl = (...args) => globalThis.fetch(...args),
    dataSource = "MANA"
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.token = token;
    this.fetchImpl = fetchImpl;
    this.dataSource = dataSource;
  }

  async getStations() {
    return this.requestJson("/stations");
  }

  async getStationLatestData(stationId) {
    const cached = getStationCacheEntry(stationId);
    if (isFreshStationCache(cached)) {
      return cached.payload;
    }

    const inFlight = stationLatestInFlight.get(stationId);
    if (inFlight) {
      return inFlight;
    }

    const request = this.requestJson(`/stations/${stationId}/data/latest`)
      .then((payload) => {
        const entry = createStationCacheEntry(payload);
        stationLatestCache.set(stationId, entry);
        persistStationCacheEntry(stationId, entry);
        return payload;
      })
      .finally(() => {
        stationLatestInFlight.delete(stationId);
      });

    stationLatestInFlight.set(stationId, request);
    return request;
  }

  isStationLatestDataFresh(stationId) {
    return isFreshStationCache(getStationCacheEntry(stationId));
  }

  async requestJson(path) {
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        headers: this.buildHeaders()
      });
    } catch (error) {
      throw new AirApiError(
        "The browser blocked the air API request. This usually means a CORS or TLS/certificate problem.",
        {
          code: "NETWORK_BLOCKED",
          cause: error
        }
      );
    }

    if (!response.ok) {
      const bodyText = await safeReadText(response);
      if (
        response.status === 503 &&
        /Offline and no cached API response is available/i.test(bodyText)
      ) {
        throw new AirApiError(
          "The app is offline and there is no cached API response yet.",
          {
            code: "OFFLINE_CACHE_MISS",
            status: response.status,
            bodyText
          }
        );
      }

      throw new AirApiError(`Air API request failed with status ${response.status}`, {
        code: "HTTP_ERROR",
        status: response.status,
        bodyText
      });
    }

    return response.json();
  }

  buildHeaders() {
    const headers = {
      Authorization: `ApiToken ${this.token}`,
      "envi-data-source": this.dataSource
    };

    return headers;
  }
}

function createStationCacheEntry(payload) {
  return {
    payload,
    lastReadingAtMs: parseLatestReadingTimestamp(payload)
  };
}

function getStationCacheEntry(stationId) {
  const cached = stationLatestCache.get(stationId);
  if (cached) {
    return cached;
  }

  const persisted = readStationCacheEntry(stationId);
  if (persisted) {
    stationLatestCache.set(stationId, persisted);
    return persisted;
  }

  return null;
}

function isFreshStationCache(entry) {
  if (!entry || !Number.isFinite(entry.lastReadingAtMs)) {
    return false;
  }

  return Date.now() - entry.lastReadingAtMs <= STATION_DATA_FRESHNESS_WINDOW_MS;
}

function hydrateStationCacheFromSessionStorage() {
  for (const { stationId, entry } of readAllPersistedStationCacheEntries()) {
    stationLatestCache.set(stationId, entry);
  }
}

function readAllPersistedStationCacheEntries() {
  if (!hasSessionStorage()) {
    return [];
  }

  const entries = [];
  for (let index = 0; index < sessionStorage.length; index += 1) {
    const key = sessionStorage.key(index);
    if (!key || !key.startsWith(STATION_CACHE_STORAGE_PREFIX)) {
      continue;
    }

    const stationId = key.slice(STATION_CACHE_STORAGE_PREFIX.length);
    const entry = safeParseCacheEntry(sessionStorage.getItem(key));
    if (stationId && entry) {
      entries.push({ stationId, entry });
    }
  }

  return entries;
}

function readStationCacheEntry(stationId) {
  if (!hasSessionStorage()) {
    return null;
  }

  return safeParseCacheEntry(sessionStorage.getItem(getStationCacheStorageKey(stationId)));
}

function persistStationCacheEntry(stationId, entry) {
  if (!hasSessionStorage()) {
    return;
  }

  try {
    sessionStorage.setItem(getStationCacheStorageKey(stationId), JSON.stringify(entry));
  } catch {
    // Ignore storage quota and serialization failures.
  }
}

function getStationCacheStorageKey(stationId) {
  return `${STATION_CACHE_STORAGE_PREFIX}${stationId}`;
}

function safeParseCacheEntry(rawValue) {
  if (!rawValue) {
    return null;
  }

  try {
    const entry = JSON.parse(rawValue);
    if (!entry || typeof entry !== "object") {
      return null;
    }

    return {
      payload: entry.payload ?? null,
      lastReadingAtMs: Number(entry.lastReadingAtMs)
    };
  } catch {
    return null;
  }
}

function hasSessionStorage() {
  try {
    return typeof sessionStorage !== "undefined";
  } catch {
    return false;
  }
}

function parseLatestReadingTimestamp(payload) {
  const latestTimestamp = payload?.data?.[0]?.datetime;
  if (!latestTimestamp) {
    return null;
  }

  const parsedTimestamp = Date.parse(latestTimestamp);
  return Number.isFinite(parsedTimestamp) ? parsedTimestamp : null;
}

export class AirApiError extends Error {
  constructor(message, { code = "UNKNOWN", status = null, bodyText = null, cause = null } = {}) {
    super(message);
    this.name = "AirApiError";
    this.code = code;
    this.status = status;
    this.bodyText = bodyText;
    if (cause) {
      this.cause = cause;
    }
  }
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return "";
  }
}
