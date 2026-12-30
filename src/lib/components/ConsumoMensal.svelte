<script lang="ts">
  import { consumoNoMes, mesCurto, textoDaMedia, type ItemEstoque, type MesDeConsumo } from "../estoque";
  import { numero } from "../format";

  interface Props {
    item: ItemEstoque;
    meses: MesDeConsumo[];
    // Os meses que entram na média.
    posicoes: number[];
    media: number;
  }

  let { item, meses, posicoes, media }: Props = $props();

  const barras = $derived(meses.map((mes, posicao) => ({ ...mes, total: consumoNoMes(item, posicao), conta: posicoes.includes(posicao) })));
  const teto = $derived(Math.max(1, media, ...barras.map((barra) => barra.total)));

  // O mês em destaque: o do mouse, do toque ou das setas do teclado.
  let marcado = $state<number | null>(null);
  const leitura = $derived.by(() => {
    if (marcado === null) return null;
    const barra = barras[marcado];
    return { mes: mesCurto(barra.mes), total: barra.total, nota: barra.completo ? (barra.conta ? "" : "fora da média") : "mês incompleto, fora da média" };
  });

  function navegar(evento: KeyboardEvent) {
    const passo = evento.key === "ArrowRight" ? 1 : evento.key === "ArrowLeft" ? -1 : 0;
    if (!passo) return;
    evento.preventDefault();
    marcado = Math.min(barras.length - 1, Math.max(0, (marcado ?? barras.length) + passo));
  }

  function apontar(evento: PointerEvent) {
    const area = (evento.currentTarget as HTMLElement).getBoundingClientRect();
    const posicao = Math.floor(((evento.clientX - area.left) / area.width) * barras.length);
    marcado = Math.min(barras.length - 1, Math.max(0, posicao));
  }
</script>

<figure>
  <figcaption aria-live="polite">
    {#if leitura}
      <strong>{numero.format(leitura.total)}</strong> em {leitura.mes}{#if leitura.nota}<span>, {leitura.nota}</span>{/if}
    {:else}
      Em média, <strong>{textoDaMedia(media)}</strong> por mês, em {posicoes.length} {posicoes.length === 1 ? "mês completo" : "meses completos"}
    {/if}
  </figcaption>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="grafico"
    role="img"
    aria-label={`Consumo por mês, de ${mesCurto(meses[0].mes)} a ${mesCurto(meses[meses.length - 1].mes)}. Use as setas para ler mês a mês.`}
    tabindex="0"
    onpointermove={apontar}
    onpointerdown={apontar}
    onpointerleave={() => (marcado = null)}
    onkeydown={navegar}
    onblur={() => (marcado = null)}
  >
    {#each barras as barra, posicao (barra.mes)}
      <span class="coluna" class:marcada={marcado === posicao}>
        <span class="barra" class:fora={!barra.conta} style:height={`${(barra.total / teto) * 100}%`}></span>
      </span>
    {/each}
    <span class="media" style:bottom={`${(media / teto) * 100}%`}></span>
  </div>
  <div class="eixo" aria-hidden="true">
    <span>{mesCurto(meses[0].mes)}</span>
    <span>{mesCurto(meses[meses.length - 1].mes)}</span>
  </div>

  <table class="sr-only">
    <caption>Consumo por mês</caption>
    <tbody>
      {#each barras as barra (barra.mes)}<tr><th scope="row">{mesCurto(barra.mes)}</th><td>{barra.total}</td></tr>{/each}
    </tbody>
  </table>
</figure>

<style>
  figure {
    margin: 0;
  }

  figcaption {
    min-height: 1.6em;
    color: var(--tinta-suave);
  }

  strong {
    color: var(--tinta);
    font-variant-numeric: tabular-nums;
  }

  .grafico {
    position: relative;
    display: flex;
    height: 128px;
    margin-top: 10px;
    border-bottom: 1px solid var(--borda-forte);
    touch-action: pan-y;
  }

  .grafico:focus-visible {
    outline: 3px solid var(--primaria-texto);
    outline-offset: 4px;
    border-radius: 2px;
  }

  .coluna {
    display: flex;
    flex: 1;
    align-items: flex-end;
    padding: 0 1px;
  }

  .marcada {
    background: color-mix(in srgb, var(--primaria) 12%, transparent);
  }

  .barra {
    width: 100%;
    max-width: 24px;
    margin: 0 auto;
    background: var(--primaria);
    border-radius: 3px 3px 0 0;
  }

  /* Fora da média: só o contorno */
  .barra.fora {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--borda-forte);
  }

  .media {
    position: absolute;
    right: 0;
    left: 0;
    height: 0;
    border-top: 1.5px dashed var(--tinta);
    opacity: 0.7;
    pointer-events: none;
  }

  .eixo {
    display: flex;
    justify-content: space-between;
    margin-top: 6px;
    color: var(--tinta-suave);
    font-size: 0.86rem;
  }
</style>
