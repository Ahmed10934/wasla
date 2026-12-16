/* Offline shell. Bump CACHE when you change any cached file. */
const CACHE = "wasla-v3.0.29";
const ASSETS = [
  "./",
  "./index.html",
  "./privacy.html",
  "./terms.html",
  "./manifest.webmanifest",
  "./css/tokens.css",
  "./css/app.css",
  "./js/main.js",
  "./js/ui.js",
  "./js/i18n.js",
  "./js/store.js",
  "./js/config.js",
  "./js/backend.js",
  "./js/verification.js",
  "./js/voice-quality.js",
  "./js/verification-paths.js",
  "./js/views/admin.js",
  "./js/feedback.js",
  "./js/locales/ar.js",
  "./js/locales/en.js",
  "./js/locales/fr.js",
  "./js/locales/es.js",
  "./js/locales/tr.js",
  "./js/locales/hi.js",
  "./js/locales/id.js",
  "./js/views/auth.js",
  "./js/views/pending.js",
  "./js/views/feed.js",
  "./js/views/messages.js",
  "./js/views/assistant.js",
  "./js/views/profile.js",
  "./js/views/settings.js",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/mark-64.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/favicon-32.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    caches.match(request).then((hit) => hit || fetch(request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match("./index.html")))
  );
});
