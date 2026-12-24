const CACHE = "pizza-v2";
const SHELL = ["./", "style.css", "app.js", "config.js", "manifest.webmanifest", "icons/icon-192.png"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim())));
// Réseau d'abord, toujours la dernière version ; la copie gardée ne sert que sans connexion.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: "no-cache" }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* message vide : texte par défaut */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "Pizza Raphaël", { body: d.body || "", tag: d.tag, renotify: Boolean(d.tag), icon: "icons/icon-192.png", data: { url: d.url || "#/" } }),
    clients.matchAll({ type: "window" }).then((w) => w.forEach((c) => c.postMessage("refresh"))),
  ]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (w) => {
    if (!w[0]) return clients.openWindow(url);
    await w[0].focus(); w[0].postMessage({ go: new URL(url).hash });
  }));
});
