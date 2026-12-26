// Minimal pass-through service worker. Its only job is satisfying the browser's
// PWA installability criteria (a registered SW with a fetch handler). Nothing is
// cached: the game requires network for generation anyway, and caching HTML/JS
// would serve stale builds after each deploy.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

// tapping a turn alert returns to the open game, or opens it
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    const game = windows.find((client) => new URL(client.url).pathname.startsWith("/play"));
    return game ? game.focus() : self.clients.openWindow("/play");
  }));
});
