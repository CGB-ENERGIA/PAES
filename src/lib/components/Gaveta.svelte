<script lang="ts">
  import { onMount, type Snippet } from "svelte";

  interface Props {
    titulo: string;
    // Selos e dados curtos, abaixo do título.
    detalhes?: Snippet;
    children: Snippet;
    // Botões, sempre à vista no pé. Um deles pode ser do tipo submit.
    rodape?: Snippet;
    // Com algo digitado e não salvo, pergunta antes de fechar.
    alterado?: boolean;
    // Enquanto salva, não fecha.
    ocupado?: boolean;
    enviar?: () => void;
    fechar: () => void;
  }

  let { titulo, detalhes, children, rodape, alterado = false, ocupado = false, enviar, fechar }: Props = $props();

  let caixa: HTMLDialogElement | undefined = $state();

  // Ao fechar, quem usa o teclado volta para a linha de onde abriu.
  onMount(() => {
    const antes = document.activeElement;
    caixa?.showModal();
    return () => setTimeout(() => antes instanceof HTMLElement && antes.isConnected && antes.focus({ preventScroll: true }));
  });

  export function tentarFechar() {
    if (ocupado) return;
    if (alterado && !confirm("Fechar sem salvar? O que você alterou será perdido.")) return;
    fechar();
  }
</script>

<!-- Ficha que abre na lateral, por cima da lista. Fecha com Esc, no X ou tocando fora. -->
<dialog
  bind:this={caixa}
  aria-labelledby="titulo-gaveta"
  oncancel={(evento) => {
    evento.preventDefault();
    tentarFechar();
  }}
  onclick={(evento) => {
    if (evento.target === caixa) tentarFechar();
  }}
>
  <form
    novalidate
    onsubmit={(evento) => {
      evento.preventDefault();
      if (!ocupado) enviar?.();
    }}
  >
    <header>
      <div>
        <h3 id="titulo-gaveta">{titulo}</h3>
        {#if detalhes}<div class="detalhes">{@render detalhes()}</div>{/if}
      </div>
      <button type="button" class="fechar" aria-label="Fechar" onclick={tentarFechar}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
      </button>
    </header>

    <div class="corpo">{@render children()}</div>

    {#if rodape}<footer>{@render rodape()}</footer>{/if}
  </form>
</dialog>

<style>
  dialog {
    width: min(540px, 100vw);
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0 0 0 auto;
    padding: 0;
    background: var(--superficie-elevada);
    border: 0;
    border-left: 1px solid var(--borda-forte);
    color: var(--tinta);
    animation: entrar 320ms var(--ease-saida);
  }

  dialog::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  @keyframes entrar {
    from {
      transform: translateX(48px);
      clip-path: inset(0 0 0 30%);
    }

    to {
      transform: none;
      clip-path: inset(0);
    }
  }

  form {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 18px 12px 16px 22px;
    border-bottom: 1px solid var(--borda);
  }

  h3 {
    font-size: 1.35rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .detalhes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-top: 8px;
    color: var(--tinta-suave);
    font-size: 0.9rem;
  }

  .fechar {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    margin-top: -8px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 10px;
  }

  .fechar:hover {
    background: var(--primaria-suave);
  }

  svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }

  .corpo {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 22px;
    min-height: 0;
    padding: 20px 22px 28px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    padding: 12px 22px calc(12px + env(safe-area-inset-bottom));
    background: var(--superficie);
    border-top: 1px solid var(--borda);
  }

  /* Aviso ou erro ocupa a linha de cima; os botões, a de baixo */
  footer :global(p) {
    flex: 1 1 100%;
    margin: 0;
    color: var(--atencao-texto);
    font-size: 0.92rem;
  }

  footer :global(p[role="alert"]) {
    color: var(--falta-texto);
    font-weight: 600;
  }

  footer :global(button) {
    min-height: 44px;
  }

  @media (max-width: 480px) {
    header,
    .corpo,
    footer {
      padding-left: 16px;
    }

    .corpo,
    footer {
      padding-right: 16px;
    }

    footer :global(button) {
      flex: 1;
    }
  }
</style>
