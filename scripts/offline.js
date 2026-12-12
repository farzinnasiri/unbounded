// CACHE and FILES are inserted by export-web once Metro finishes hashing assets.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((k) => k.startsWith('unbounded-') && k !== CACHE).map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  const name = url.pathname === '/index.html' ? '/' : url.pathname
  if (!FILES.includes(name)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      // An online navigation can pick up the latest game immediately. The
      // complete previous pack remains usable while a new one installs.
      if (name === '/') {
        try {
          const res = await fetch(event.request)
          if (res.ok) return res
        } catch {}
      }
      return (await cache.match(name)) ?? fetch(event.request)
    })(),
  )
})
