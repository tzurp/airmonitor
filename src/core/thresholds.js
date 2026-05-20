export const pollutantThresholds = {
  Nox: {
    breakpoints: [
      [0, 249],
      [250, 499],
      [500, 600],
      [601, 1200],
      [1201, 1594],
      [1595, 1993]
    ]
  },
  PM10: {
    breakpoints: [
      [0, 59],
      [60, 149],
      [149, 349],
      [349, 419],
      [420, 499],
      [500, 600]
    ]
  },
  O3: {
    breakpoints: [
      [0, 58],
      [59, 116],
      [117, 203],
      [204, 407],
      [408, 508],
      [509, 612]
    ]
  },
  CO: {
    breakpoints: [
      [0, 4.7],
      [4.8, 9.5],
      [9.6, 14.7],
      [14.8, 29.6],
      [29.7, 40.1],
      [40.2, 50.2]
    ]
  },
  SO2: {
    breakpoints: [
      [0, 52],
      [53, 106],
      [107, 305],
      [305, 610],
      [611, 801],
      [802, 1001]
    ]
  },
  "PM2.5": {
    breakpoints: [
      [0, 12],
      [12, 35.4],
      [35.4, 55.4],
      [55.4, 150.4],
      [150.4, 250.4],
      [250.4, 500]
    ]
  }
};

export const severityByBand = [
  { band: 1, label: "טוב", colorClass: "severity-band-1" },
  { band: 2, label: "בינוני", colorClass: "severity-band-2" },
  { band: 3, label: "גבוה", colorClass: "severity-band-3" },
  { band: 4, label: "גבוה", colorClass: "severity-band-4" },
  { band: 5, label: "גבוה מאד", colorClass: "severity-band-5" },
  { band: 6, label: "גבוה מאד", colorClass: "severity-band-6" }
];

export const pollutionLevelByBand = [1, 2, 3.5, 4, 5.5, 6];

export const supportedPollutants = Object.keys(pollutantThresholds);

export function normalizePollutantName(name) {
  if (!name) {
    return "";
  }

  const trimmed = String(name).trim();
  if (/^pm2[\.\-_]?5$/i.test(trimmed)) {
    return "PM2.5";
  }

  if (/^nox$/i.test(trimmed)) {
    return "Nox";
  }

  return trimmed.toUpperCase() === "PM10" ? "PM10" : trimmed;
}

export function calculatePsi(pollutantName, value) {
  const normalizedName = normalizePollutantName(pollutantName);
  const config = pollutantThresholds[normalizedName];

  if (!config || typeof value !== "number" || Number.isNaN(value)) {
    return null;
  }

  for (let bandIndex = 0; bandIndex < config.breakpoints.length; bandIndex += 1) {
    const [low, high] = config.breakpoints[bandIndex];
    if (value >= low && value <= high) {
      const psiLow = [0, 50, 100, 200, 300, 400][bandIndex];
      const psiHigh = [49, 99, 199, 299, 399, 500][bandIndex];
      const ratio = high === low ? 0 : (value - low) / (high - low);

      return {
        psi: psiLow + (psiHigh - psiLow) * ratio,
        severity: severityByBand[bandIndex],
        pollutionLevel: pollutionLevelByBand[bandIndex],
        bandIndex
      };
    }
  }

  return null;
}
