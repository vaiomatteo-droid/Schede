// Service worker di Plank Check.
// Serve a rendere l'app installabile e a farla aprire anche con rete scarsa.
// Strategia: prima la rete (così vedi sempre l'ultima versione caricata su GitHub),
// se la rete non c'è usa la copia salvata.
// MediaPipe e il modello arrivano da altri siti: non li tocca, li gestisce il browser.

const CACHE = "plank-check-v1"; // cambia il numero se vuoi forzare una pulizia
const FILES = [
  "./plank-check.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return; // CDN esterni: lasciali stare

  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./plank-check.html"))
      )
  );
});
