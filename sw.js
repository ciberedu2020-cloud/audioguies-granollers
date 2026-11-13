// Service worker d'Audioguies de Granollers.
// - Web (index, dades, icones): primer la xarxa, i si no n'hi ha, la còpia guardada. Així els canvis surten sols.
// - Àudios i fotos (/audio/, /fotos/): només es guarden quan l'usuari prem «Descarregar la ruta»
//   (la memòria "ag-media" la gestiona index.html). Aquí només se serveixen des d'allà, amb suport de Range (Safari ho exigeix).
// - Leaflet (cdnjs): es guarda en la primera visita perquè l'app s'obri sense connexió.
// - Mosaics del mapa: mai es guarden (política d'ús d'OpenStreetMap).
const SHELL = "ag-shell-v1";   // només cal canviar-lo si s'eliminen fitxers de la llista
const MEDIA = "ag-media";      // ha de coincidir amb MEDIA_CACHE d'index.html; no s'esborra mai aquí
const CDN = "ag-cdn";
const PRE = ["./", "index.html", "manifest.json", "data/rutes.json", "icon-192.png", "icon-512.png", "img/fons-granulat.jpg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(PRE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("ag-shell-") && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function rangeResponse(req, res) {
  const range = req.headers.get("range");
  if (!range) return res;
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const size = buf.byteLength;
  const start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
  if (start >= size) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  end = Math.min(end, size - 1);
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": res.headers.get("Content-Type") || "audio/mpeg",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes"
    }
  });
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    if (/\/(audio|fotos)\//.test(url.pathname)) {
      e.respondWith((async () => {
        const hit = await (await caches.open(MEDIA)).match(url.origin + url.pathname);
        if (hit) return rangeResponse(req, hit);
        return fetch(req);
      })());
      return;
    }
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const res = await fetch(req);
        if (res.ok && res.status === 200) cache.put(req, res.clone());
        return res;
      } catch (err) {
        return (await cache.match(req, { ignoreSearch: true }))
          || (req.mode === "navigate" ? await cache.match("index.html") : null)
          || Response.error();
      }
    })());
    return;
  }

  if (url.hostname === "cdnjs.cloudflare.com") {
    e.respondWith((async () => {
      const cache = await caches.open(CDN);
      const hit = await cache.match(req);
      const net = fetch(req).then(res => { cache.put(req, res.clone()); return res; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
  // la resta (mosaics del mapa, etc.): res a fer, va per la xarxa
});
