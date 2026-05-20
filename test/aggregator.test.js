import test from "node:test";
import assert from "node:assert/strict";
import { summarizeStations, getDominantPollutant } from "../src/core/aggregator.js";

test("summarizeStations keeps the maximum value per pollutant", () => {
  const summary = summarizeStations([
    {
      stationId: "1",
      name: "Station A",
      data: [
        {
          datetime: new Date("2026-05-20T00:00:00Z"),
          channels: [
            { name: "PM10", value: 40, valid: true },
            { name: "O3", value: 55, valid: true }
          ]
        }
      ]
    },
    {
      stationId: "2",
      name: "Station B",
      data: [
        {
          datetime: new Date("2026-05-20T00:10:00Z"),
          channels: [
            { name: "PM10", value: 60, valid: true },
            { name: "O3", value: 50, valid: true }
          ]
        }
      ]
    }
  ]);

  const pm10 = summary.find((item) => item.pollutantName === "PM10");
  assert.equal(pm10.value, 60);
  assert.equal(pm10.stationId, "2");
});

test("summarizeStations includes non-PSI pollutants", () => {
  const summary = summarizeStations([
    {
      stationId: "3",
      name: "Station C",
      data: [
        {
          datetime: new Date("2026-05-20T00:20:00Z"),
          channels: [
            { name: "RH", value: 77, valid: true },
            { name: "GSR", value: 12, valid: true }
          ]
        }
      ]
    }
  ]);

  const rh = summary.find((item) => item.pollutantName === "RH");
  assert.equal(rh.value, 77);
  assert.equal(rh.psi, null);
});

test("getDominantPollutant returns the highest severity item", () => {
  const dominant = getDominantPollutant([
    { pollutantName: "PM10", value: 60, psi: 40, severity: { band: 1 }, pollutionLevel: 1 },
    { pollutantName: "O3", value: 200, psi: 180, severity: { band: 3 }, pollutionLevel: 3.5 }
  ]);

  assert.equal(dominant.pollutantName, "O3");
});
