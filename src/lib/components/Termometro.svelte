<script lang="ts">
  import { Tween } from "svelte/motion";
  import { cubicOut } from "svelte/easing";
  import { reduzirMovimento } from "../actions/animar";

  interface Props {
    // Percentuais sobre o total de itens representados (somam 100, ou 0 quando não há itens).
    // Ordem da base para o topo: faltante, troca, resolvidos.
    percentualFaltante: number;
    percentualTroca: number;
    percentualResolvidos: number;
    descricao: string;
  }

  let { percentualFaltante, percentualTroca, percentualResolvidos, descricao }: Props = $props();

  // Geometria do desenho (unidades do SVG): o tubo vai da base (y=132) até o topo útil (y=20).
  const BASE = 132;
  const TOPO = 20;
  const ALTURA = BASE - TOPO;
  // Distância mínima entre rótulos, para não se sobreporem quando uma faixa é fina.
  const ESPACO_ENTRE_ROTULOS = 14;

  const total = $derived(percentualFaltante + percentualTroca + percentualResolvidos);

  // O nível sobe de zero até o total ao montar, e acompanha as mudanças depois.
  const nivel = new Tween(0, { duration: 1200, easing: cubicOut });
  $effect(() => {
    nivel.set(total, { duration: reduzirMovimento() ? 0 : 1200 });
  });

  // Faixas da base para o topo. A altura de cada uma cresce junto com o nível.
  const faixas = $derived.by(() => {
    const altura = (nivel.current / 100) * ALTURA;
    const definicoes = [
      { chave: "falta", percentual: percentualFaltante },
      { chave: "troca", percentual: percentualTroca },
      { chave: "resolvido", percentual: percentualResolvidos },
    ];
    let base = BASE;
    let ultimoRotulo = Infinity;
    return definicoes.map((faixa) => {
      const alturaFaixa = total > 0 ? altura * (faixa.percentual / total) : 0;
      const y = base - alturaFaixa;
      // Rótulo no centro da faixa, empurrado para cima se ficar colado no rótulo de baixo.
      let yRotulo = base - alturaFaixa / 2;
      if (faixa.percentual > 0) {
        yRotulo = Math.min(yRotulo, ultimoRotulo - ESPACO_ENTRE_ROTULOS);
        ultimoRotulo = yRotulo;
      }
      base = y;
      return { ...faixa, y, altura: alturaFaixa, yRotulo };
    });
  });

  // O bulbo tem a cor da primeira faixa com itens, de baixo para cima.
  const corBulbo = $derived(faixas.find((faixa) => faixa.percentual > 0)?.chave ?? "vazio");
  const marcas = [25, 50, 75];
</script>

<svg class="termometro-svg" viewBox="0 0 100 176" role="img" aria-label={descricao}>
  <defs>
    <!-- Área interna do tubo e do bulbo: o líquido é recortado por ela -->
    <clipPath id="termometro-interno">
      <path d="M22 132 V20 A10 10 0 0 1 42 20 V132 Z" />
      <circle cx="32" cy="146" r="18" />
    </clipPath>
  </defs>

  <!-- Vidro: tubo com topo arredondado e bulbo na base -->
  <path class="vidro" d="M18 132 V20 A14 14 0 0 1 46 20 V132" />
  <circle class="vidro" cx="32" cy="146" r="24" />

  <!-- Escala de referência -->
  {#each marcas as marca (marca)}
    <line class="escala" x1="48" x2="53" y1={BASE - (ALTURA * marca) / 100} y2={BASE - (ALTURA * marca) / 100} />
  {/each}

  <!-- Líquido: faltante na base, troca no meio e resolvidos no topo -->
  <g clip-path="url(#termometro-interno)">
    {#if corBulbo !== "vazio"}
      <circle class={corBulbo} cx="32" cy="146" r="18" />
    {/if}
    {#each faixas as faixa (faixa.chave)}
      <rect class={faixa.chave} x="22" width="20" y={faixa.y} height={faixa.altura} />
    {/each}
  </g>

  <!-- Brilho do vidro -->
  <rect class="brilho" x="25" y="26" width="3" height="96" rx="1.5" />
  <circle class="brilho" cx="26" cy="140" r="3.5" />

  <!-- Percentuais ao lado de cada cor -->
  {#each faixas as faixa (faixa.chave)}
    {#if faixa.percentual > 0}
      <text class="rotulo texto-{faixa.chave}" x="60" y={faixa.yRotulo} dominant-baseline="central">
        {Math.round(faixa.percentual)}%
      </text>
    {/if}
  {/each}
</svg>

<style>
  .termometro-svg {
    width: 90px;
    height: auto;
    overflow: visible;
  }

  .vidro {
    fill: var(--fundo);
    stroke: var(--tinta-suave);
    stroke-width: 2;
  }

  .escala {
    stroke: var(--tinta-suave);
    stroke-width: 1.5;
    opacity: 0.6;
  }

  .falta {
    fill: var(--falta);
  }

  .troca {
    fill: var(--atencao);
  }

  .resolvido {
    fill: var(--ok);
  }

  .brilho {
    fill: #fff;
    opacity: 0.35;
  }

  .rotulo {
    font-family: var(--fonte-codigo);
    font-size: 13px;
    font-weight: 700;
  }

  .texto-falta {
    fill: var(--falta);
  }

  .texto-troca {
    fill: var(--atencao-texto);
  }

  .texto-resolvido {
    fill: var(--ok-texto);
  }
</style>
