<script lang="ts">
  import { Tween } from "svelte/motion";
  import { cubicOut } from "svelte/easing";
  import { reduzirMovimento } from "../actions/animar";

  interface Props {
    // Itens em aberto como porcentagem dos inspecionados (0 a 100). Define a altura do nível no tubo.
    aberto: number;
    // Dentro do nível, a parte que é faltante (0 a 100). O restante é troca. Faltante fica na base.
    percentualFaltante: number;
    // Porcentagens exibidas ao lado de cada cor, sobre o total de inspecionados.
    rotuloFaltante: number;
    rotuloTroca: number;
    temFaltante: boolean;
    temTroca: boolean;
    descricao: string;
  }

  let { aberto, percentualFaltante, rotuloFaltante, rotuloTroca, temFaltante, temTroca, descricao }: Props = $props();

  // Geometria do desenho (unidades do SVG): o tubo vai da base (y=132) até o topo útil (y=20).
  const BASE = 132;
  const TOPO = 20;
  const ALTURA = BASE - TOPO;

  // O nível sobe de zero até o valor atual ao montar, e acompanha as mudanças depois.
  const nivel = new Tween(0, { duration: 1200, easing: cubicOut });
  $effect(() => {
    nivel.set(aberto, { duration: reduzirMovimento() ? 0 : 1200 });
  });

  const altura = $derived((nivel.current / 100) * ALTURA);
  const alturaFaltante = $derived(altura * (percentualFaltante / 100));
  const yTopo = $derived(BASE - altura);
  const yFaltante = $derived(BASE - alturaFaltante);
  // Rótulos centralizados em cada trecho de cor. Quando o nível é baixo, os dois ficariam sobrepostos:
  // nesse caso o rótulo de troca sobe para continuar legível.
  const ESPACO_ENTRE_ROTULOS = 14;
  const yRotuloFaltante = $derived(BASE - alturaFaltante / 2);
  const yRotuloTroca = $derived(
    Math.min(BASE - (alturaFaltante + altura) / 2, yRotuloFaltante - ESPACO_ENTRE_ROTULOS),
  );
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

  <!-- Líquido: faltante na base, troca por cima -->
  <g clip-path="url(#termometro-interno)">
    <circle class={temFaltante ? "falta" : "troca"} cx="32" cy="146" r="18" />
    <rect class="troca" x="22" width="20" y={yTopo} height={altura - alturaFaltante} />
    <rect class="falta" x="22" width="20" y={yFaltante} height={alturaFaltante} />
  </g>

  <!-- Brilho do vidro -->
  <rect class="brilho" x="25" y="26" width="3" height="96" rx="1.5" />
  <circle class="brilho" cx="26" cy="140" r="3.5" />

  <!-- Percentuais ao lado de cada cor -->
  {#if temFaltante}
    <text class="rotulo falta-texto" x="60" y={yRotuloFaltante} dominant-baseline="central">
      {Math.round(rotuloFaltante)}%
    </text>
  {/if}
  {#if temTroca}
    <text class="rotulo troca-texto" x="60" y={yRotuloTroca} dominant-baseline="central">
      {Math.round(rotuloTroca)}%
    </text>
  {/if}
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

  .brilho {
    fill: #fff;
    opacity: 0.35;
  }

  .rotulo {
    font-family: var(--fonte-codigo);
    font-size: 13px;
    font-weight: 700;
  }

  .falta-texto {
    fill: var(--falta);
  }

  .troca-texto {
    fill: var(--atencao-texto);
  }
</style>
