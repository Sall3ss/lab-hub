/**
 * Cyberidle: comportamento comum de todas as janelas do jogo (`.modal`), sem mexer em cada uma.
 * - anuncia a janela para leitores de tela (role="dialog", aria-modal, título);
 * - leva o foco para dentro ao abrir e devolve ao botão que abriu ao fechar;
 * - prende o Tab dentro da janela de cima;
 * - Esc fecha a janela de cima (simula o clique no fundo, que já fecha todas elas).
 * Revisão de interface com as skills. Lab Hub, Claude (Opus 5.5), 22/12/2026.
 */
type Aberta = { fundo: HTMLElement; janela: HTMLElement; voltar: HTMLElement | null };

const FOCAVEIS =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let contador = 0;

export function vigiarJanelas(raiz: HTMLElement): void {
  const abertas: Aberta[] = [];

  const preparar = (fundo: HTMLElement) => {
    if (fundo.dataset.janela) return;
    const janela = fundo.firstElementChild as HTMLElement | null;
    if (!janela) return;
    fundo.dataset.janela = '1';
    janela.setAttribute('role', 'dialog');
    janela.setAttribute('aria-modal', 'true');
    const titulo = janela.querySelector<HTMLElement>('.window-head-title, h2, h3');
    if (titulo && !janela.hasAttribute('aria-labelledby')) {
      if (!titulo.id) titulo.id = `janela-titulo-${++contador}`;
      janela.setAttribute('aria-labelledby', titulo.id);
    }
    if (!janela.hasAttribute('tabindex')) janela.tabIndex = -1;
    const ativo = document.activeElement;
    abertas.push({ fundo, janela, voltar: ativo instanceof HTMLElement && ativo !== document.body ? ativo : null });
    requestAnimationFrame(() => {
      if (!janela.contains(document.activeElement)) janela.focus({ preventScroll: true });
    });
  };

  const limpar = () => {
    for (let i = abertas.length - 1; i >= 0; i -= 1) {
      const aberta = abertas[i]!;
      if (aberta.fundo.isConnected) continue;
      abertas.splice(i, 1);
      // Só devolve o foco se ele se perdeu junto com a janela.
      const perdido = !document.activeElement || document.activeElement === document.body;
      if (perdido && aberta.voltar?.isConnected) aberta.voltar.focus({ preventScroll: true });
    }
  };

  const observar = (no: Node) => {
    if (!(no instanceof HTMLElement)) return;
    if (no.classList.contains('modal')) preparar(no);
    no.querySelectorAll<HTMLElement>('.modal').forEach(preparar);
  };

  new MutationObserver((mudancas) => {
    for (const mudanca of mudancas) mudanca.addedNodes.forEach(observar);
    limpar();
  }).observe(raiz, { childList: true, subtree: true });
  raiz.querySelectorAll<HTMLElement>('.modal').forEach(preparar);

  document.addEventListener('keydown', (evento) => {
    limpar();
    const topo = abertas[abertas.length - 1];
    if (!topo || evento.defaultPrevented) return;
    if (evento.key === 'Escape') {
      evento.preventDefault();
      topo.fundo.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return;
    }
    if (evento.key !== 'Tab') return;
    const itens = [...topo.janela.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => el.offsetParent !== null);
    if (!itens.length) {
      evento.preventDefault();
      topo.janela.focus();
      return;
    }
    const primeiro = itens[0]!;
    const ultimo = itens[itens.length - 1]!;
    const ativo = document.activeElement;
    if (evento.shiftKey && (ativo === primeiro || ativo === topo.janela || !topo.janela.contains(ativo))) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && (ativo === ultimo || !topo.janela.contains(ativo))) {
      evento.preventDefault();
      primeiro.focus();
    }
  });
}
