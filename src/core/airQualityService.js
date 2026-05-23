import { getPlaceById, places } from "../data/places.js";
import { distanceKm } from "./geodesy.js";
import { getDominantPollutant, summarizeStations } from "./aggregator.js";

export class AirQualityService {
  constructor({ apiClient, placeList = places } = {}) {
    this.apiClient = apiClient;
    this.placeList = placeList;
  }

  getPlaces() {
    return this.placeList;
  }

  getPlace(placeId) {
    return getPlaceById(placeId) ?? this.placeList.find((place) => place.id === placeId) ?? null;
  }

  findStationsWithinRadius(centerPlace, stations, radiusKm) {
    if (!centerPlace || !Array.isArray(stations)) {
      return [];
    }

    return stations
      .map((station) => {
        if (!station?.active || !station?.location) {
          return null;
        }

        const stationPoint = {
          latitude: Number(station.location.latitude ?? 0),
          longitude: Number(station.location.longitude ?? 0)
        };

        return {
          ...station,
          distanceKm: distanceKm(centerPlace, stationPoint)
        };
      })
      .filter((station) => station && station.distanceKm <= radiusKm)
      .sort((left, right) => left.distanceKm - right.distanceKm);
  }

  async buildRegionSummary(placeId, radiusKm, { onLoadingMessageChange } = {}) {
    const selectedPlace = this.getPlace(placeId);
    if (!selectedPlace) {
      throw new Error(`Unknown place: ${placeId}`);
    }

    const allStations = await this.apiClient.getStations();
    const nearbyStations = this.findStationsWithinRadius(selectedPlace, allStations, radiusKm);

    if (typeof onLoadingMessageChange === "function") {
      const allNearbyStationsCached =
        nearbyStations.length > 0 &&
        nearbyStations.every((station) => this.apiClient.isStationLatestDataFresh(station.stationId));

      onLoadingMessageChange(allNearbyStationsCached ? "Fetching from cache..." : "Fetching live data...");
    }

    const detailedStations = await Promise.all(
      nearbyStations.map(async (station) => {
        const latest = await this.apiClient.getStationLatestData(station.stationId);
        return {
          ...station,
          data: latest?.data ?? station.data ?? [],
          channels: latest?.channels ?? station.channels ?? []
        };
      })
    );

    const pollutantSummary = summarizeStations(detailedStations);
    const dominantPollutant = getDominantPollutant(pollutantSummary);

    return {
      selectedPlace,
      radiusKm,
      nearbyStations,
      stationCount: nearbyStations.length,
      pollutantSummary,
      dominantPollutant,
      lastUpdatedAt:
        detailedStations
          .map((station) => station?.data?.[0]?.datetime ?? null)
          .filter(Boolean)
          .sort()
          .slice(-1)[0] ?? null
    };
  }
}
