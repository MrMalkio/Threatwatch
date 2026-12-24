self.addEventListener("install", event => {
  event.waitUntil(caches.open("fixture-v1").then(cache => cache.put("/cached", new Response("Cached locally"))));
});
self.addEventListener("fetch", event => {
  if (new URL(event.request.url).pathname === "/cached") event.respondWith(caches.match("/cached"));
});
