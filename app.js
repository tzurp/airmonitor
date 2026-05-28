import { AirApiClient, AirApiError, AirQualityService, supportedPollutants } from "./src/index.js";
import { distanceKm, places } from "./src/index.js";

const API_BASE_URL = "https://proud-star-44eb.bedekbyte.workers.dev/v1/envista";
const MAX_AUTO_SELECT_DISTANCE_KM = 20;
const PLACE_CACHE_FRESHNESS_WINDOW_MS = 30 * 60 * 1000;
const PLACE_SUMMARY_CACHE_STORAGE_PREFIX = "airmonitor.placeSummaryCache.";

const elements = {
  placesList: document.getElementById("placesList"),
  placesSelect: document.getElementById("placesSelect"),
  locationStatus: document.getElementById("locationStatus"),
  locationButton: document.getElementById("locationButton"),
  radiusInput: document.getElementById("radiusInput"),
  radiusValue: document.getElementById("radiusValue"),
  installButton: document.getElementById("installButton"),
  loadButton: document.getElementById("loadButton"),
  selectedPlaceName: document.getElementById("selectedPlaceName"),
  selectedPlaceMeta: document.getElementById("selectedPlaceMeta"),
  dominantChip: document.getElementById("dominantChip"),
  stationCount: document.getElementById("stationCount"),
  dominantPsi: document.getElementById("dominantPsi"),
  dominantSeverity: document.getElementById("dominantSeverity"),
  severityWarningWrap: document.getElementById("severityWarningWrap"),
  severityWarning: document.getElementById("severityWarning"),
  psiFill: document.getElementById("psiFill"),
  psiLabel: document.getElementById("psiLabel"),
  pollutantList: document.getElementById("pollutantList"),
  connectionStatus: document.getElementById("connectionStatus"),
  lastUpdated: document.getElementById("lastUpdated")
};

const storageKeys = {
  placeId: "airmonitor.selectedPlaceId",
  radiusKm: "airmonitor.radiusKm",
  summary: "airmonitor.lastSummary"
};

const appState = {
  summary: null,
  loading: false,
  loadingMessage: "Fetching live data...",
  error: null,
  deferredInstallPrompt: null,
  selectedPlaceId: null,
  savedPlaceId: null
};

const mobileSeverityWarningQuery = window.matchMedia("(hover: none) and (pointer: coarse)");

function loadSetting(key, fallback) {
  const value = localStorage.getItem(key);
  return value ?? fallback;
}

function saveSetting(key, value) {
  localStorage.setItem(key, String(value));
}

function initializeUi() {
  const savedPlaceId = loadSetting(storageKeys.placeId, "");
  const savedRadius = Number(loadSetting(storageKeys.radiusKm, 7));

  elements.radiusInput.value = String(Number.isFinite(savedRadius) ? savedRadius : 7);
  appState.savedPlaceId = savedPlaceId && places.some((place) => place.id === savedPlaceId)
    ? savedPlaceId
    : null;
  appState.selectedPlaceId = null;

  syncRadiusLabel();
  bindSeverityWarningInteractions();
  renderPlacesList();
  renderIdleState();
  syncInstallButtonState();
}

function bindSeverityWarningInteractions() {
  const updateWarningState = () => {
    setSeverityWarningOpen(false);
  };

  elements.severityWarning.addEventListener("click", () => {
    if (!mobileSeverityWarningQuery.matches) {
      return;
    }

    const isOpen = elements.severityWarningWrap.classList.toggle("is-open");
    elements.severityWarning.setAttribute("aria-expanded", String(isOpen));
  });

  document.addEventListener("click", (event) => {
    if (!elements.severityWarningWrap.contains(event.target)) {
      updateWarningState();
    }
  });

  if (typeof mobileSeverityWarningQuery.addEventListener === "function") {
    mobileSeverityWarningQuery.addEventListener("change", updateWarningState);
  } else if (typeof mobileSeverityWarningQuery.addListener === "function") {
    mobileSeverityWarningQuery.addListener(updateWarningState);
  }
}

function setSeverityWarningOpen(isOpen) {
  elements.severityWarningWrap.classList.toggle("is-open", isOpen);
  elements.severityWarning.setAttribute("aria-expanded", String(isOpen));
}

function updatePSI(psi) {
  if (psi == null || Number.isNaN(Number(psi))) {
    elements.psiFill.style.width = "0%";
    elements.psiFill.style.background = "linear-gradient(90deg, #2f8f4e, #6bbf59)";
    elements.psiLabel.textContent = "N/A";
    return;
  }

  const clampedPsi = Math.max(0, Math.min(500, Number(psi)));
  const percent = (clampedPsi / 500) * 100;
  elements.psiFill.style.width = `${percent}%`;
  elements.psiFill.style.background = getPsiColor(clampedPsi);
  elements.psiLabel.textContent = Math.round(clampedPsi).toString();
}

function getPsiColor(psi) {
  if (psi < 50) {
    return "linear-gradient(90deg, #2f8f4e, #6bbf59)";
  }

  if (psi < 100) {
    return "linear-gradient(90deg, #c8b231, #e6cf54)";
  }

  if (psi < 200) {
    return "linear-gradient(90deg, #d97a1f, #ef9c4d)";
  }

  if (psi < 300) {
    return "linear-gradient(90deg, #c8452d, #e06a50)";
  }

  if (psi < 400) {
    return "linear-gradient(90deg, #8e2f7d, #b353a0)";
  }

  return "linear-gradient(90deg, #5b1637, #7b274f)";
}

function isStandaloneMode() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function syncInstallButtonState() {
  if (isStandaloneMode()) {
    elements.installButton.hidden = true;
    elements.installButton.disabled = false;
    return;
  }

  elements.installButton.hidden = false;
  elements.installButton.disabled = !appState.deferredInstallPrompt;
}

async function setDefaultPlaceFromUserLocation() {
  elements.locationButton.disabled = true;

  const resolvedSavedPlace = appState.savedPlaceId
    ? places.find((place) => place.id === appState.savedPlaceId) ?? null
    : null;

  if (!("geolocation" in navigator)) {
    appState.selectedPlaceId = null;
    elements.connectionStatus.textContent = "Location unavailable";
    elements.lastUpdated.textContent = "This browser does not support geolocation.";
    elements.locationStatus.textContent = "This browser does not support geolocation.";
    renderPlacesList();
    elements.locationButton.disabled = false;
    return;
  }

  if (!window.isSecureContext) {
    appState.selectedPlaceId = null;
    elements.connectionStatus.textContent = "Location blocked";
    elements.lastUpdated.textContent = "Geolocation requires localhost or HTTPS.";
    elements.locationStatus.textContent = "Geolocation requires localhost or HTTPS.";
    renderPlacesList();
    elements.locationButton.disabled = false;
    return;
  }

  elements.connectionStatus.textContent = "Locating";
  elements.lastUpdated.textContent = "Finding the nearest place...";
  elements.locationStatus.textContent = "Reading your current location...";

  try {
    const position = await getCurrentPosition();
    const userLocation = {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude
    };

    const nearestMatch = findNearestPlace(userLocation);
    const nearestPlace = nearestMatch?.place ?? null;
    const nearestDistance = nearestMatch?.distance ?? Number.POSITIVE_INFINITY;

    if (resolvedSavedPlace) {
      const savedDistance = distanceKm(userLocation, resolvedSavedPlace);
      if (savedDistance <= MAX_AUTO_SELECT_DISTANCE_KM) {
        appState.selectedPlaceId = resolvedSavedPlace.id;
        saveSetting(storageKeys.placeId, appState.selectedPlaceId);
        elements.locationStatus.textContent = `Using saved place ${resolvedSavedPlace.name} (${formatDistance(savedDistance)} away).`;
        renderPlacesList();
        elements.locationButton.disabled = false;
        return;
      }
    }

    appState.selectedPlaceId =
      nearestPlace && nearestDistance <= MAX_AUTO_SELECT_DISTANCE_KM ? nearestPlace.id : null;

    if (appState.selectedPlaceId) {
      saveSetting(storageKeys.placeId, appState.selectedPlaceId);
      elements.locationStatus.textContent = `Using ${nearestPlace.name} (${formatDistance(nearestDistance)} away).`;
      elements.connectionStatus.textContent = "Location matched";
      elements.lastUpdated.textContent = `Matched ${nearestPlace.name} from your location.`;
    } else if (nearestPlace) {
      elements.connectionStatus.textContent = "No nearby place";
      elements.lastUpdated.textContent = "No monitored place was found within 20 km.";
      elements.locationStatus.textContent = `${nearestPlace.name} is ${formatDistance(nearestDistance)} away, which is outside the 20 km limit.`;
    } else {
      elements.connectionStatus.textContent = "No nearby place";
      elements.lastUpdated.textContent = "No monitored place matched the current location.";
      elements.locationStatus.textContent = "No monitored place matched the current location.";
    }
  } catch (error) {
    appState.selectedPlaceId = null;
    const locationErrorText = describeLocationError(error);
    elements.connectionStatus.textContent = "Location unavailable";
    elements.lastUpdated.textContent = locationErrorText;
    elements.locationStatus.textContent = locationErrorText;
  }

  renderPlacesList();
  elements.locationButton.disabled = false;
}

function syncRadiusLabel() {
  elements.radiusValue.textContent = `${elements.radiusInput.value} km`;
}

function findNearestPlace(userLocation) {
  return places
    .map((place) => ({
      place,
      distance: distanceKm(userLocation, place)
    }))
    .sort((left, right) => left.distance - right.distance)[0] ?? null;
}

function formatDistance(distanceKmValue) {
  return `${distanceKmValue.toFixed(1)} km`;
}

function renderPlacesList() {
  const currentPlaceId = appState.selectedPlaceId;
  const selectNodes = [
    new Option("Select a place", "", currentPlaceId == null, currentPlaceId == null),
    ...places.map((place) => new Option(place.name, place.id, place.id === currentPlaceId, place.id === currentPlaceId))
  ];

  const nodes = places.map((place) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `place-item${place.id === currentPlaceId ? " active" : ""}`;
    button.dataset.placeId = place.id;
    applyCachedPlaceVisual(button, getFreshCachedPlaceVisual(place.id));
    button.innerHTML = `
      <strong>${place.name}</strong>
      <span>${place.districtName}</span>
    `;

    button.addEventListener("click", () => {
      appState.selectedPlaceId = place.id;
      saveSetting(storageKeys.placeId, place.id);
      elements.locationStatus.textContent = `Manually selected ${place.name}.`;
      renderPlacesList();
      if (!appState.loading) {
        loadAirQuality();
      }
    });

    return button;
  });

  elements.placesSelect.replaceChildren(...selectNodes);
  elements.placesList.replaceChildren(...nodes);
}

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    });
  });
}

function describeLocationError(error) {
  if (!error || typeof error !== "object") {
    return "The browser could not read your location.";
  }

  switch (error.code) {
    case 1:
      return "Location permission was denied in the browser.";
    case 2:
      return "The browser could not determine your location.";
    case 3:
      return "Location request timed out. Try again.";
    default:
      return "The browser could not read your location.";
  }
}

function createClient() {
  return new AirApiClient({ baseUrl: API_BASE_URL });
}

function createService() {
  return new AirQualityService({ apiClient: createClient() });
}

async function loadAirQuality() {
  if (!appState.selectedPlaceId) {
    appState.error = new AirApiError("Select a place first.", { code: "NO_PLACE_SELECTED" });
    renderState();
    return;
  }

  const placeId = appState.selectedPlaceId;
  const radiusKm = Number(elements.radiusInput.value);
  const cachedSummary = loadCachedPlaceSummary(placeId, radiusKm);

  if (cachedSummary) {
    appState.summary = cachedSummary.summary;
    appState.loading = false;
    appState.loadingMessage = "Fetching from cache...";
    appState.error = null;
    saveLastSummary(appState.summary);
    renderPlacesList();
    renderState();
    return;
  }

  const service = createService();

  appState.loading = true;
  appState.loadingMessage = "Fetching live data...";
  appState.error = null;
  renderState();

  try {
    const summary = await service.buildRegionSummary(placeId, radiusKm, {
      onLoadingMessageChange(message) {
        appState.loadingMessage = message;
        renderState();
      }
    });
    appState.summary = summary;
    appState.loading = false;
    saveLastSummary(summary);
    saveCachedPlaceSummary(summary);
    renderPlacesList();
    renderState();
  } catch (error) {
    appState.summary = loadLastSummary();
    appState.loading = false;
    appState.error = normalizeError(error);
    renderState();
  }
}

function normalizeError(error) {
  if (error instanceof AirApiError) {
    return error;
  }

  if (error instanceof Error) {
    return new AirApiError(error.message, { cause: error });
  }

  return new AirApiError(String(error));
}

function renderIdleState() {
  elements.selectedPlaceName.textContent = "No place selected";
  elements.selectedPlaceMeta.textContent = "Pick a place within 20 km of your location.";
  elements.dominantChip.textContent = "Dominant pollutant";
  elements.stationCount.textContent = "-";
  elements.dominantPsi.textContent = "-";
  elements.dominantSeverity.textContent = "-";
  updatePSI(null);
  elements.severityWarningWrap.hidden = true;
  elements.severityWarningWrap.classList.remove("has-warning");
  setSeverityWarningOpen(false);
  elements.dominantSeverity.className = "";
  elements.pollutantList.innerHTML = "";
  elements.connectionStatus.textContent = "Ready";
  elements.lastUpdated.textContent = "Not loaded yet";
  if (!elements.locationStatus.textContent) {
    elements.locationStatus.textContent = "Location has not been checked yet.";
  }
}

function saveLastSummary(summary) {
  localStorage.setItem(storageKeys.summary, JSON.stringify(summary));
}

function saveCachedPlaceSummary(summary) {
  const placeId = summary?.selectedPlace?.id;
  if (!placeId) {
    return;
  }

  if (!hasSessionStorage()) {
    return;
  }

  const cachedPlaceVisual = {
    cachedAtMs: Date.now(),
    radiusKm: summary?.radiusKm ?? null,
    lastUpdatedAt: summary?.lastUpdatedAt ?? null,
    summary,
    dominantColorClass: summary?.dominantPollutant?.severity?.colorClass ?? null
  };

  try {
    sessionStorage.setItem(getPlaceSummaryCacheKey(placeId), JSON.stringify(cachedPlaceVisual));
  } catch {
    // Ignore storage quota or browser session storage issues.
  }
}

function loadLastSummary() {
  const raw = localStorage.getItem(storageKeys.summary);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getFreshCachedPlaceVisual(placeId) {
  const cached = loadCachedPlaceVisual(placeId);
  if (!cached) {
    return null;
  }

  return Date.now() - cached.cachedAtMs <= PLACE_CACHE_FRESHNESS_WINDOW_MS ? cached : null;
}

function loadCachedPlaceVisual(placeId) {
  if (!hasSessionStorage()) {
    return null;
  }

  try {
    const raw = sessionStorage.getItem(getPlaceSummaryCacheKey(placeId));
    if (!raw) {
      return null;
    }

    const cached = JSON.parse(raw);
    if (!cached || typeof cached !== "object") {
      return null;
    }

    const cachedAtMs = Number(cached.cachedAtMs);
    const dominantColorClass = typeof cached.dominantColorClass === "string"
      ? cached.dominantColorClass
      : null;

    if (!Number.isFinite(cachedAtMs)) {
      return null;
    }

    return {
      cachedAtMs,
      dominantColorClass
    };
  } catch {
    return null;
  }
}

function loadCachedPlaceSummary(placeId, radiusKm) {
  if (!hasSessionStorage()) {
    return null;
  }

  try {
    const raw = sessionStorage.getItem(getPlaceSummaryCacheKey(placeId));
    if (!raw) {
      return null;
    }

    const cached = JSON.parse(raw);
    if (!cached || typeof cached !== "object") {
      return null;
    }

    if (Number(cached.radiusKm) !== Number(radiusKm)) {
      return null;
    }

    const summary = cached.summary;
    const lastUpdatedAt = summary?.lastUpdatedAt;
    const lastUpdatedAtMs = lastUpdatedAt ? Date.parse(lastUpdatedAt) : null;
    if (!Number.isFinite(lastUpdatedAtMs)) {
      return null;
    }

    if (Date.now() - lastUpdatedAtMs > PLACE_CACHE_FRESHNESS_WINDOW_MS) {
      return null;
    }

    return {
      summary
    };
  } catch {
    return null;
  }
}

function applyCachedPlaceVisual(button, cachedPlaceVisual) {
  if (!cachedPlaceVisual?.dominantColorClass) {
    button.style.removeProperty("--place-bg");
    button.style.removeProperty("--place-text");
    button.style.removeProperty("--place-muted");
    button.style.removeProperty("--place-border");
    return;
  }

  const visual = getSeverityColorTokens(cachedPlaceVisual.dominantColorClass);
  if (!visual) {
    return;
  }

  button.style.setProperty("--place-bg", visual.background);
  button.style.setProperty("--place-text", visual.text);
  button.style.setProperty("--place-muted", visual.mutedText);
  button.style.setProperty("--place-border", visual.border);
}

function getSeverityColorTokens(colorClass) {
  switch (colorClass) {
    case "severity-band-1":
      return {
        background: "#2f8f4e",
        text: "#ffffff",
        mutedText: "rgba(255, 255, 255, 0.84)",
        border: "rgba(47, 143, 78, 0.45)"
      };
    case "severity-band-2":
      return {
        background: "#c8b231",
        text: "#1f1d18",
        mutedText: "rgba(31, 29, 24, 0.72)",
        border: "rgba(200, 178, 49, 0.55)"
      };
    case "severity-band-3":
      return {
        background: "#d97a1f",
        text: "#ffffff",
        mutedText: "rgba(255, 255, 255, 0.84)",
        border: "rgba(217, 122, 31, 0.55)"
      };
    case "severity-band-4":
      return {
        background: "#c8452d",
        text: "#ffffff",
        mutedText: "rgba(255, 255, 255, 0.84)",
        border: "rgba(200, 69, 45, 0.55)"
      };
    case "severity-band-5":
      return {
        background: "#8e2f7d",
        text: "#ffffff",
        mutedText: "rgba(255, 255, 255, 0.84)",
        border: "rgba(142, 47, 125, 0.55)"
      };
    case "severity-band-6":
      return {
        background: "#5b1637",
        text: "#ffffff",
        mutedText: "rgba(255, 255, 255, 0.84)",
        border: "rgba(91, 22, 55, 0.55)"
      };
    default:
      return null;
  }
}

function getPlaceSummaryCacheKey(placeId) {
  return `${PLACE_SUMMARY_CACHE_STORAGE_PREFIX}${placeId}`;
}

function hasSessionStorage() {
  try {
    return typeof sessionStorage !== "undefined";
  } catch {
    return false;
  }
}

function renderState() {
  syncRadiusLabel();

  if (appState.loading) {
    elements.connectionStatus.textContent = "Loading";
    elements.lastUpdated.textContent = appState.loadingMessage;
    return;
  }

  if (appState.error) {
    elements.connectionStatus.textContent = "Error";
    elements.lastUpdated.textContent = appState.error.message;

    if (!appState.summary) {
      elements.selectedPlaceName.textContent = "Unable to load data";
      elements.selectedPlaceMeta.textContent = errorSummary(appState.error);
      elements.dominantChip.textContent = "Unavailable";
      elements.stationCount.textContent = "-";
      elements.dominantPsi.textContent = "-";
      elements.dominantSeverity.textContent = "-";
      updatePSI(null);
      elements.severityWarningWrap.hidden = true;
      elements.severityWarningWrap.classList.remove("has-warning");
      setSeverityWarningOpen(false);
      elements.dominantSeverity.className = "";
      elements.pollutantList.innerHTML = "";
      return;
    }
  }

  if (!appState.summary) {
    renderIdleState();
    return;
  }

  const { selectedPlace, radiusKm, stationCount, dominantPollutant, pollutantSummary, lastUpdatedAt } = appState.summary;

  elements.connectionStatus.textContent = navigator.onLine ? "Loaded" : "Offline cache";
  elements.selectedPlaceName.textContent = selectedPlace.name;
  elements.selectedPlaceMeta.textContent = `${selectedPlace.districtName} • radius ${radiusKm} km`;
  elements.stationCount.textContent = String(stationCount);
  elements.dominantPsi.textContent = dominantPollutant?.psi != null ? Math.round(dominantPollutant.psi).toString() : "-";
  elements.dominantSeverity.textContent = dominantPollutant?.severity?.label ?? "-";
  elements.dominantSeverity.className = `metric-value dominant-severity ${dominantPollutant?.severity?.colorClass ?? ""}`.trim();
  updatePSI(dominantPollutant?.psi ?? null);
  const shouldShowSeverityWarning = hasMissingFineDustData(pollutantSummary);
  elements.severityWarningWrap.hidden = !shouldShowSeverityWarning;
  elements.severityWarningWrap.classList.toggle("has-warning", shouldShowSeverityWarning);
  if (!shouldShowSeverityWarning) {
    setSeverityWarningOpen(false);
  }
  elements.dominantChip.textContent = dominantPollutant
    ? `${dominantPollutant.pollutantName} • ${formatPollutantValue(dominantPollutant)}`
    : "No dominant pollutant";
  elements.lastUpdated.textContent = lastUpdatedAt
    ? `Last reading: ${new Date(lastUpdatedAt).toLocaleString()}`
    : "No timestamp available";

  renderPollutantList(pollutantSummary, dominantPollutant?.pollutantName ?? null);
}

function errorSummary(error) {
  if (!error) {
    return "Unknown error";
  }

  if (error.code === "NO_PLACE_SELECTED") {
    return "Choose a place manually or enable location.";
  }

  if (error.code === "NETWORK_BLOCKED") {
    return "Browser blocked the request. Check CORS and TLS/certificate validity.";
  }

  if (error.code === "OFFLINE_CACHE_MISS") {
    return "Offline and no cached response is available yet.";
  }

  if (error.code === "HTTP_ERROR" && error.status != null) {
    return `Air API returned HTTP ${error.status}.`;
  }

  return error.message || "Unknown error";
}

function formatPollutantValue(item) {
  if (item?.value == null) {
    return "N/A";
  }

  const value = Number.isInteger(item.value) ? String(item.value) : item.value.toFixed(1);
  return item.units ? `${value} ${item.units}` : value;
}

function hasMissingFineDustData(summary) {
  let pm10Missing = true;
  let pm25Missing = true;

  for (const item of summary ?? []) {
    if (item?.pollutantName === "PM10" && item.value != null) {
      pm10Missing = false;
    }

    if (item?.pollutantName === "PM2.5" && item.value != null) {
      pm25Missing = false;
    }
  }

  return pm10Missing && pm25Missing;
}

function renderPollutantList(summary, dominantName) {
  const rows = summary.map((item) => {
      const value = item.value ?? "N/A";
      const psi = item.psi != null ? Math.round(item.psi) : "N/A";
      const severity = item.severity?.label ?? "N/A";
      const isDominant = item.pollutantName === dominantName;
      const row = document.createElement("article");
      row.className = `pollutant-row${isDominant ? " dominant" : ""}`;

      row.innerHTML = `
      <div>
        <strong>${item.pollutantName}</strong>
        <div><small>${isDominant ? "Dominant pollutant" : item.stationName ?? "No station data"}</small></div>
      </div>
      <div><small>Value</small><br /><strong>${value}</strong></div>
      <div><small>PSI</small><br /><strong>${psi}</strong></div>
      <div><small>Severity</small><br /><strong>${severity}</strong></div>
    `;

      return row;
    });

  elements.pollutantList.replaceChildren(...rows);
}

elements.radiusInput.addEventListener("input", syncRadiusLabel);
elements.radiusInput.addEventListener("change", () => {
  saveSetting(storageKeys.radiusKm, elements.radiusInput.value);
});
elements.placesSelect.addEventListener("change", (event) => {
  const placeId = event.target.value;
  if (!placeId) {
    return;
  }

  appState.selectedPlaceId = placeId;
  saveSetting(storageKeys.placeId, placeId);
  const place = places.find((item) => item.id === placeId);
  if (place) {
    elements.locationStatus.textContent = `Manually selected ${place.name}.`;
  }
  renderPlacesList();
  if (!appState.loading) {
    loadAirQuality();
  }
});
elements.loadButton.addEventListener("click", () => {
  saveSetting(storageKeys.placeId, appState.selectedPlaceId || "");
  saveSetting(storageKeys.radiusKm, elements.radiusInput.value);
  loadAirQuality();
});
elements.locationButton.addEventListener("click", async () => {
  await setDefaultPlaceFromUserLocation();
  if (appState.selectedPlaceId) {
    await loadAirQuality();
  }
});

elements.installButton.addEventListener("click", async () => {
  const promptEvent = appState.deferredInstallPrompt;
  if (!promptEvent) {
    return;
  }

  promptEvent.prompt();
  await promptEvent.userChoice;
  appState.deferredInstallPrompt = null;
  elements.installButton.hidden = true;
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  appState.deferredInstallPrompt = event;
  syncInstallButtonState();
});

window.addEventListener("appinstalled", () => {
  appState.deferredInstallPrompt = null;
  syncInstallButtonState();
  elements.connectionStatus.textContent = "Installed";
});

window.addEventListener("online", () => {
  renderState();
});

window.addEventListener("offline", () => {
  renderState();
});

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  try {
    await navigator.serviceWorker.register("./sw.js");
  } catch {
    elements.connectionStatus.textContent = "PWA unavailable";
  }
}

async function bootstrap() {
  initializeUi();
  registerServiceWorker();
  await setDefaultPlaceFromUserLocation();

  if (appState.selectedPlaceId) {
    await loadAirQuality();
  } else {
    renderState();
  }
}

bootstrap();
