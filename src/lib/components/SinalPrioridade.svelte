<script lang="ts">
  interface Props {
    // Parado: só identifica o material de prioridade, sem nada em aberto.
    parado?: boolean;
  }

  let { parado = false }: Props = $props();
</script>

<svg class:parado viewBox="0 0 20 20" role="img" aria-label="Prioridade">
  <circle cx="10" cy="10" r="10" />
  <path d="M10 4.6v6.4M10 14.9v.1" />
</svg>

<style>
  svg {
    flex: none;
    width: 22px;
    height: 22px;
    animation: piscar-sinal 700ms ease-in-out infinite alternate both;
  }

  circle {
    fill: var(--falta);
  }

  path {
    fill: none;
    stroke: var(--falta-tinta);
    stroke-width: 2.8;
    stroke-linecap: round;
  }

  .parado {
    animation: none;
  }

  /* Termina aceso: com "menos movimento" ligado no sistema, o sinal fica parado e visível */
  @keyframes piscar-sinal {
    from {
      opacity: 0.25;
      transform: scale(0.88);
    }

    to {
      opacity: 1;
      transform: none;
    }
  }
</style>
