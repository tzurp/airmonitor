import { calculatePsi, normalizePollutantName, supportedPollutants } from "./thresholds.js";

function getLatestChannels(station) {
  return station?.data?.[0]?.channels ?? station?.channels ?? [];
}

function getLatestTimestamp(station) {
  return station?.data?.[0]?.datetime ?? null;
}

export function summarizeStations(stations) {
  const summaryByPollutant = new Map();

  for (const station of stations ?? []) {
    const timestamp = getLatestTimestamp(station);
    const channels = getLatestChannels(station);

    for (const channel of channels) {
      const pollutantName = normalizePollutantName(channel?.name);
      if (!pollutantName) {
        continue;
      }

      const currentValue = typeof channel.value === "number" ? channel.value : null;
      if (currentValue === null) {
        continue;
      }

      const existing = summaryByPollutant.get(pollutantName);
      const psiInfo = calculatePsi(pollutantName, currentValue);

      const candidate = {
        pollutantName,
        value: currentValue,
        units: channel.units ?? null,
        psi: psiInfo?.psi ?? null,
        severity: psiInfo?.severity ?? null,
        pollutionLevel: psiInfo?.pollutionLevel ?? 0,
        stationId: station.stationId ?? null,
        stationName: station.name ?? null,
        timestamp
      };

      if (!existing || currentValue > existing.value) {
        summaryByPollutant.set(pollutantName, candidate);
      }
    }
  }

  const discoveredPollutants = [...summaryByPollutant.keys()];
  const orderedPollutants = [
    ...supportedPollutants,
    ...discoveredPollutants.filter((pollutantName) => !supportedPollutants.includes(pollutantName)).sort()
  ];

  return orderedPollutants.map((pollutantName) => summaryByPollutant.get(pollutantName) ?? {
    pollutantName,
    value: null,
    units: null,
    psi: null,
    severity: null,
    pollutionLevel: 0,
    stationId: null,
    stationName: null,
    timestamp: null
  });
}

export function getDominantPollutant(summary) {
  return [...summary]
    .filter((item) => item.psi !== null)
    .sort((left, right) => {
      if (left.pollutionLevel !== right.pollutionLevel) {
        return right.pollutionLevel - left.pollutionLevel;
      }

      return right.psi - left.psi;
    })[0] ?? null;
}
