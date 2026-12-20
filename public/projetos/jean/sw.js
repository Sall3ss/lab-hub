// projetos/jean/sw.js - so para a Jean poder ser instalada na tela inicial do tablet (20/12).
// Nao guarda NADA em cache de proposito: a pagina sempre vem do servidor (versao nova
// aparece sozinha, como antes). O Chrome antigo do tablet exige um "fetch" registrado.
// Autoria: Claude (Opus 5.5), Lab Hub, 20/12/2026.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* passa direto para a rede */ });
