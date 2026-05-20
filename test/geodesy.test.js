import test from "node:test";
import assert from "node:assert/strict";
import { distanceKm, isWithinRadius } from "../src/core/geodesy.js";

test("distanceKm returns a positive distance for distinct points", () => {
  const distance = distanceKm(
    { latitude: 32.08, longitude: 34.78 },
    { latitude: 31.95, longitude: 34.81 }
  );

  assert.ok(distance > 0);
});

test("isWithinRadius includes nearby points", () => {
  const result = isWithinRadius(
    { latitude: 32.08, longitude: 34.78 },
    { latitude: 32.081, longitude: 34.781 },
    1
  );

  assert.equal(result, true);
});
