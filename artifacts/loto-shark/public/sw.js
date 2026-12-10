// Loto-Shark Service Worker
//
// Estratégia (v3): a v1 era cache-first para tudo com nome de cache fixo —
// quem abria o app uma vez ficava preso naquela versão para sempre. A v2
// corrigiu o HTML, mas manifest.json e ícones (nomes fixos, sem hash)
// continuavam cache-first: o celular servia o manifesto e o ícone velhos
// para sempre, e a tela de abertura nunca atualizava. Agora:
// - Navegações (HTML): network-first — deploy novo entra na hora; sem rede,
//   usa a última versão guardada.
// - Arquivos de nome fixo (manifest.json, ícones, logo, imagens):
//   network-first — mudança de ícone/manifesto chega na hora; sem rede,
//   usa a cópia guardada.
// - Assets com hash (/assets/*): cache-first — o nome muda a cada build.
// - /api/ e origens externas: nunca cacheia.
const CACHE_NAME = 'shark-loterias-v4';
const ASSETS_TO_CACHE = ['/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS_TO_CACHE).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Assets com hash no nome: cache primeiro (imutáveis por build).
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Todo o resto (HTML, manifesto, ícones, logo): rede primeiro,
  // cache só como reserva offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request)
          .then((cached) => cached || caches.match('/index.html'))
      )
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
