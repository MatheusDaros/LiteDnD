// Minimal pass-through service worker. Its only job is satisfying the browser's
// PWA installability criteria (a registered SW with a fetch handler). Nothing is
// cached: the game requires network for generation anyway, and caching HTML/JS
// would serve stale builds after each deploy.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
