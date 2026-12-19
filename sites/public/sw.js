// Deliberately cache just the public offline notice. No private pages,
// uploads, API responses, login redirects or chat data are stored here.
const cacheName = 'forge-offline-v1'
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch('/offline', { cache: 'no-store', credentials: 'omit', redirect: 'error' })
    if (!response.ok || !(await response.clone().text()).includes('data-forge-offline')) throw new Error('Offline page unavailable')
    await (await caches.open(cacheName)).put('/offline', response)
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => k.startsWith('forge-offline-') && k !== cacheName).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.mode !== 'navigate') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  event.respondWith(fetch(request).catch(async () => (await caches.match('/offline', { cacheName })) || Response.error()))
})
