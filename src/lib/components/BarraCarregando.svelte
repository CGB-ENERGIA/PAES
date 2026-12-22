<script lang="ts">
  import { rede } from "../carregamento.svelte";

  // Só aparece se a chamada demorar: uma resposta rápida não pisca a barra na tela.
  const ATRASO_MS = 250;
  let visivel = $state(false);

  $effect(() => {
    if (rede.pendentes === 0) {
      visivel = false;
      return;
    }
    const espera = setTimeout(() => (visivel = true), ATRASO_MS);
    return () => clearTimeout(espera);
  });
</script>

{#if visivel}
  <div class="barra-carregando" role="progressbar" aria-label="Carregando dados" aria-busy="true">
    <span class="trecho"></span>
  </div>
{/if}

<style>
  .barra-carregando {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 100;
    height: 3px;
    overflow: hidden;
    background: color-mix(in srgb, var(--primaria) 22%, transparent);
    pointer-events: none;
  }

  .trecho {
    display: block;
    width: 40%;
    height: 100%;
    background: var(--primaria);
    border-radius: 2px;
    animation: deslizar 1.1s cubic-bezier(0.45, 0, 0.25, 1) infinite;
  }

  @keyframes deslizar {
    from {
      transform: translateX(-100%);
    }

    to {
      transform: translateX(250%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .trecho {
      width: 100%;
      animation: pulsar 1.4s ease-in-out infinite;
    }

    @keyframes pulsar {
      50% {
        opacity: 0.35;
      }
    }
  }
</style>
