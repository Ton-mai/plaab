/**
 * เก็บเกมไว้ในเครื่อง เปิดได้แม้ไม่มีเน็ต
 * vite.config.ts แทน __FILES__ ด้วยรายชื่อไฟล์จริงตอน build: { path: [แฮช, เก็บตั้งแต่ติดตั้งไหม] }
 * ทุกไฟล์ถูกเทียบกับแฮช จึงไม่มีทางได้ไฟล์คนละเวอร์ชันปนกัน และอัปเดตโหลดเฉพาะไฟล์ที่เปลี่ยน
 */
const FILES = __FILES__;
const SCOPE = self.registration.scope;
// github.io ใช้โดเมนเดียวกันทุก repo ชื่อแคชจึงต้องรวม path ไว้ด้วย
const CACHE = `plaab ${SCOPE}`;

const keyOf = (path) => `${new URL(path, SCOPE).href}?v=${encodeURIComponent(FILES[path][0])}`;

async function download(cache, path) {
  const response = await fetch(new URL(path, SCOPE), { cache: 'no-cache', integrity: FILES[path][0] });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  await cache.put(keyOf(path), response.clone());
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const needed = Object.keys(FILES).filter((path) => FILES[path][1]);
      await Promise.all(needed.map(async (path) => (await cache.match(keyOf(path))) ?? download(cache, path)));
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const current = new Set(Object.keys(FILES).map(keyOf));
      for (const request of await cache.keys()) if (!current.has(request.url)) await cache.delete(request);
      await self.clients.claim();
    })(),
  );
});

// หน้าเว็บสั่งให้เริ่มใช้เวอร์ชันใหม่ ไม่สลับเองระหว่างที่เล่นอยู่
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const scope = new URL(SCOPE);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length) || 'index.html';
  if (Object.hasOwn(FILES, path)) event.respondWith(serve(path, request));
});

async function serve(path, request) {
  try {
    const cache = await caches.open(CACHE);
    return (await cache.match(keyOf(path))) ?? (await download(cache, path));
  } catch {
    // แคชเต็มหรือใช้ไม่ได้ เล่นออนไลน์ตามปกติ
    return fetch(request);
  }
}
