const CACHE_VERSION = "airmonitor-pwa-v5";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./src/index.js",
  "./src/data/places.js",
  "./src/core/aggregator.js",
  "./src/core/airApiClient.js",
  "./src/core/airQualityService.js",
  "./src/core/geodesy.js",
  "./src/core/thresholds.js",
  "./icons/icon_192.png",
  "./icons/icon_512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => ![STATIC_CACHE, RUNTIME_CACHE].includes(key))
          .map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET") {
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(handleSameOriginRequest(request));
    return;
  }

  if (url.hostname === "air-api.sviva.gov.il") {
    event.respondWith(handleApiRequest(request));
  }
});

async function handleSameOriginRequest(request) {
  const cached = await caches.match(request);
  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone());
    return response;
  } catch {
    return caches.match("./index.html");
  }
}

async function handleApiRequest(request) {
  const hasAuth = request.headers.has("Authorization");

  if (!hasAuth) {
    const cached = await caches.match(request);
    if (cached) {
      return cached;
    }
  }

  try {
    const response = await fetch(request);
    if (response.ok && !hasAuth) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) {
      return cached;
    }

    return new Response(
      JSON.stringify({ error: "Offline and no cached API response is available." }),
      {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      }
    );
  }
}
