import test from "node:test";
import assert from "node:assert/strict";
import { AirApiClient, AirApiError } from "../src/core/airApiClient.js";

test("wraps fetch failures as browser-blocked errors", async () => {
  const client = new AirApiClient({
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    }
  });

  await assert.rejects(async () => {
    await client.getStations();
  }, (error) => {
    assert.equal(error instanceof AirApiError, true);
    assert.equal(error.code, "NETWORK_BLOCKED");
    return true;
  });
});

test("classifies offline fallback 503 responses", async () => {
  const client = new AirApiClient({
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: "Offline and no cached API response is available." }), {
        status: 503,
        headers: { "Content-Type": "application/json" }
      })
  });

  await assert.rejects(async () => {
    await client.getStations();
  }, (error) => {
    assert.equal(error instanceof AirApiError, true);
    assert.equal(error.code, "OFFLINE_CACHE_MISS");
    return true;
  });
});
