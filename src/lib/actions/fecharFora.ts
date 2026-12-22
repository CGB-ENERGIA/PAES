// Fecha um menu ou calendário aberto: ao tocar fora, ao sair dele com o Tab ou com Esc (que devolve o foco ao botão).
// O elemento marcado precisa conter o botão que abre e o que foi aberto.
export function fecharFora(node: HTMLElement, fechar: () => void) {
  let atual = fechar;
  const aoTocar = (evento: PointerEvent) => {
    if (!node.contains(evento.target as Node)) atual();
  };
  const aoSair = (evento: FocusEvent) => {
    if (evento.relatedTarget && !node.contains(evento.relatedTarget as Node)) atual();
  };
  const aoTeclar = (evento: KeyboardEvent) => {
    const botao = node.querySelector<HTMLElement>('[aria-expanded="true"]');
    if (evento.key !== "Escape" || !botao) return;
    evento.stopPropagation();
    atual();
    botao.focus();
  };
  document.addEventListener("pointerdown", aoTocar);
  node.addEventListener("focusout", aoSair);
  node.addEventListener("keydown", aoTeclar);
  return {
    update(novo: () => void) {
      atual = novo;
    },
    destroy() {
      document.removeEventListener("pointerdown", aoTocar);
      node.removeEventListener("focusout", aoSair);
      node.removeEventListener("keydown", aoTeclar);
    },
  };
}
