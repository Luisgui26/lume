// O Vite injeta apenas URLs de arquivos da distribuição, nunca livros.
const cacheName = 'lume-shell-__VERSION__'
const assets = new Set('__ASSETS__')

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    // O PDF.js inclui muitos mapas pequenos. Limita requisições simultâneas no WebKit.
    const paths = [...assets]
    for (let i = 0; i < paths.length; i += 12) {
      const batch = paths.slice(i, i + 12)
      await cache.addAll(batch.map(path => new Request(path, { cache: 'reload' })))
    }
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (/^lume-shell-[a-f0-9]{20}$/.test(name) && name !== cacheName) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

// Aguarda o fechamento das janelas ou uma solicitação explícita da única biblioteca aberta.
self.addEventListener('message', event => {
  if (event.data !== 'UPDATE_LUME') return
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.some(client => client.id !== event.source.id)) {
      event.ports[0].postMessage('busy')
      return
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = url.pathname === '/index.html' ? '/' : url.pathname
  if (!assets.has(path)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    return await cache.match(path) ?? fetch(request)
  })())
})
