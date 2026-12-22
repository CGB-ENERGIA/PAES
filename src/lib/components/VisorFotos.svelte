<script lang="ts">
  export interface FotoDoVisor {
    url: string;
    legenda: string;
  }

  interface Props {
    fotos: FotoDoVisor[];
    // Foto aberta; nulo = fechado.
    indice: number | null;
  }

  let { fotos, indice = $bindable() }: Props = $props();

  const foto = $derived(indice === null ? undefined : fotos[indice]);
  let caixa: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!caixa) return;
    if (foto && !caixa.open) caixa.showModal();
    else if (!foto && caixa.open) caixa.close();
  });

  function andar(passo: number) {
    if (indice === null) return;
    indice = (indice + passo + fotos.length) % fotos.length;
  }

  function teclar(evento: KeyboardEvent) {
    if (evento.key === "ArrowRight") andar(1);
    else if (evento.key === "ArrowLeft") andar(-1);
    else return;
    evento.preventDefault();
  }
</script>

<!-- Fotos em tamanho grande, uma de cada vez. Fecha com Esc, no X ou tocando fora da foto. -->
<dialog
  bind:this={caixa}
  aria-label="Fotos da inspeção"
  onclose={() => (indice = null)}
  onkeydown={teclar}
  onclick={(evento) => {
    if (evento.target === caixa) indice = null;
  }}
>
  {#if foto}
    <div class="topo-visor">
      <p aria-live="polite">{foto.legenda}{fotos.length > 1 ? ` (${(indice ?? 0) + 1} de ${fotos.length})` : ""}</p>
      <a href={foto.url} target="_blank" rel="noopener">Abrir original</a>
      <button type="button" aria-label="Fechar" onclick={() => (indice = null)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
      </button>
    </div>
    <div class="quadro">
      {#if fotos.length > 1}
        <button type="button" aria-label="Foto anterior" onclick={() => andar(-1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
        </button>
      {/if}
      <img src={foto.url} alt={foto.legenda} />
      {#if fotos.length > 1}
        <button type="button" aria-label="Próxima foto" onclick={() => andar(1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
        </button>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  /* Escuro nos dois temas, para a foto ser o que se vê */
  dialog {
    width: min(1100px, calc(100vw - 24px));
    max-width: none;
    max-height: none;
    padding: 0;
    background: #0d1116;
    border: 0;
    border-radius: 12px;
    color: #e8edf3;
    overflow: hidden;
  }

  dialog::backdrop {
    background: rgba(0, 0, 0, 0.78);
  }

  .topo-visor {
    display: flex;
    align-items: center;
    gap: 6px 14px;
    padding: 8px 8px 8px 18px;
  }

  .topo-visor p {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-weight: 500;
    line-height: 1.35;
  }

  .topo-visor a {
    color: inherit;
    font-size: 0.92rem;
    text-underline-offset: 3px;
    white-space: nowrap;
  }

  button {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 10px;
    transition: background-color 160ms ease;
  }

  button:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  dialog button:focus-visible,
  a:focus-visible {
    outline: 3px solid var(--topo-destaque);
    outline-offset: -3px;
  }

  svg {
    width: 22px;
    height: 22px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .quadro {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: min(78dvh, 860px);
    padding: 0 6px 12px;
  }

  .quadro img {
    flex: 1;
    min-width: 0;
    height: 100%;
    object-fit: contain;
  }

  @media (max-width: 640px) {
    .quadro {
      position: relative;
      padding: 0 0 12px;
    }

    .quadro button {
      position: absolute;
      top: 50%;
      left: 6px;
      margin-top: -22px;
      background: rgba(13, 17, 22, 0.7);
    }

    .quadro button:last-child {
      right: 6px;
      left: auto;
    }
  }
</style>
