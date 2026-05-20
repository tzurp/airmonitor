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
    return this.requestJson(`/stations/${stationId}/data/latest`);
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
