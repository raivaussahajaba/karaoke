'use strict';
/* Pitää sivun käytettävissä myös silloin, kun verkko pätkii, ja ottaa vastaan YouTubesta jaetut linkit. */

const CACHE = 'karaoke';
const FILES = ['./', 'style.css', 'timing.js', 'base.js', 'lyrics.js', 'player.js', 'library.js', 'app.js', 'manifest.webmanifest', 'icons/192.png', 'fonts/lava.woff2', 'fonts/teksti.woff2'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Uusin versio verkosta. Jos verkko ei vastaa, käytetään tallennettua. */
async function fresh(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const answer = await fetch(request);
    if (answer.ok) cache.put(key, answer.clone());
    return answer;
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw error;
  }
}

/** Linkki jaettiin YouTubesta. Jos sovellus on jo auki, linkki annetaan sille eikä sivua ladata uudelleen: laulu ei katkea. */
async function shared(request, url) {
  const open = (await self.clients.matchAll({ type: 'window' })).filter((client) => new URL(client.url).pathname === url.pathname);
  if (!open.length) return fresh(request, './');
  open[0].postMessage({ shared: [url.searchParams.get('jaettu'), url.searchParams.get('linkki')].filter(Boolean).join(' ') });
  return new Response(null, { status: 204 });
}

self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    const link = url.searchParams.has('jaettu') || url.searchParams.has('linkki');
    event.respondWith(link ? shared(request, url) : fresh(request, './'));
  } else event.respondWith(fresh(request, request));
});
