// tema.js - tema da Jean (Fênix, Reator, Ametista). Carregar no <head>, sem defer: a cor certa
// entra antes da primeira pintura. Preferência deste aparelho (localStorage), não é dado.
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
var TemaJean = (function () {
  var CHAVE = 'jean.tema', ouvintes = [];
  var LISTA = [
    { id: 'fenix', nome: 'Fênix', desc: 'Brasa e ouro. A cara da Jean.' },
    { id: 'reator', nome: 'Reator', desc: 'Azul de reator, o mais Jarvis.' },
    { id: 'ametista', nome: 'Ametista', desc: 'Violeta e rosa, mais noturno.' },
  ];
  // Cores da esfera e dos hologramas (canvas não lê variável do CSS): núcleo claro -> borda escura.
  var CORES = {
    fenix: { particulas: ['255,240,200', '255,205,120', '255,158,70', '255,112,58', '236,72,104', '176,44,104'], brilho: '255,120,50', brilho2: '214,58,110', anel: '255,200,118', ouvindo: '79,216,232', fundo: '#0c090b' },
    reator: { particulas: ['240,252,255', '176,236,255', '104,214,255', '62,180,255', '44,126,255', '34,84,214'], brilho: '62,180,255', brilho2: '42,104,255', anel: '158,228,255', ouvindo: '255,200,118', fundo: '#050a0f' },
    ametista: { particulas: ['255,240,255', '240,200,255', '212,160,255', '178,136,255', '142,92,255', '98,54,214'], brilho: '178,120,255', brilho2: '122,60,255', anel: '236,190,255', ouvindo: '94,230,200', fundo: '#0b0812' },
  };
  function ler() { try { return localStorage.getItem(CHAVE); } catch (e) { return null; } }
  function atual() { var t = ler(); return Object.prototype.hasOwnProperty.call(CORES, t || '') ? t : 'fenix'; }
  function aplicar() {
    document.documentElement.dataset.tema = atual();
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.content = CORES[atual()].fundo;
    ouvintes.forEach(function (f) { f(cores()); });
  }
  function cores() { return CORES[atual()]; }
  function mudar(id) { try { localStorage.setItem(CHAVE, id); } catch (e) { /* vale só agora */ } aplicar(); }
  window.addEventListener('storage', function (e) { if (e.key === CHAVE) aplicar(); });
  aplicar();
  return { lista: LISTA, atual: atual, mudar: mudar, cores: cores, aoMudar: function (f) { ouvintes.push(f); }, coresDe: function (id) { return CORES[id]; } };
})();
