<script lang="ts">
  interface Props {
    // O que está sendo carregado, em uma frase: "Carregando blitzes de novembro de 2026...".
    mensagem: string;
    // Quantas linhas de esqueleto aparecem sob a mensagem.
    linhas?: number;
  }

  let { mensagem, linhas = 3 }: Props = $props();
</script>

<div class="carregando-bloco" role="status" aria-live="polite" aria-busy="true">
  <p class="carregando-mensagem">
    <span class="giro" aria-hidden="true"></span>
    {mensagem}
  </p>
  <div class="carregando-linhas" aria-hidden="true">
    {#each Array.from({ length: linhas }, (_, indice) => indice) as indice (indice)}
      <div class="carregando-cartao">
        <span class="esqueleto" style="width: {34 + ((indice * 17) % 30)}%"></span>
        <span class="esqueleto" style="width: {62 - ((indice * 11) % 24)}%"></span>
      </div>
    {/each}
  </div>
</div>

<style>
  .carregando-bloco {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 16px;
  }

  .carregando-mensagem {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    font-family: var(--fonte-titulo);
    font-size: 1.05rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--tinta-suave);
  }

  .giro {
    flex: none;
    width: 18px;
    height: 18px;
    border: 2.5px solid var(--borda-forte);
    border-top-color: var(--primaria-texto);
    border-radius: 50%;
    animation: girar 0.8s linear infinite;
  }

  .carregando-linhas {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .carregando-cartao {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  @keyframes girar {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .giro {
      animation: none;
      border-top-color: var(--borda-forte);
      opacity: 0.7;
    }
  }
</style>
