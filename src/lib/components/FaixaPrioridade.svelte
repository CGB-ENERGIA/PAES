<script lang="ts">
  import type { AlertaPrioridade } from "../tipos";
  import { numero } from "../format";
  import SinalPrioridade from "./SinalPrioridade.svelte";

  interface Props {
    alerta: AlertaPrioridade;
    botao: string;
    acao: () => void;
  }

  let { alerta, botao, acao }: Props = $props();

  const MATERIAIS_CITADOS = 3;
  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;
  const materiais = $derived.by(() => {
    const citados = alerta.materiais.slice(0, MATERIAIS_CITADOS).join(", ");
    const resto = alerta.materiais.length - MATERIAIS_CITADOS;
    return resto > 0 ? `${citados} e mais ${numero.format(resto)}` : citados;
  });
</script>

<!-- O que precisa ser resolvido antes de tudo: material de altíssima importância faltando ou para troca. -->
<div class="faixa alerta-prioridade" role="alert">
  <SinalPrioridade />
  <p>
    <strong>
      {plural(alerta.itens, "pendência de prioridade", "pendências de prioridade")} em {plural(alerta.equipes, "equipe", "equipes")}: resolva primeiro
    </strong>
    <span>{materiais}</span>
  </p>
  <button type="button" class="botao" onclick={acao}>{botao}</button>
</div>

<style>
  .faixa {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 14px;
    padding: 12px 12px 12px 18px;
    border: 1px solid var(--falta);
    border-radius: var(--raio);
  }

  .faixa :global(svg) {
    width: 32px;
    height: 32px;
  }

  p {
    flex: 1 1 220px;
    min-width: 0;
    margin: 0;
    line-height: 1.4;
  }

  strong,
  span {
    display: block;
  }

  strong {
    font-weight: 600;
    font-size: 1.05rem;
  }

  @media (max-width: 640px) {
    .faixa {
      flex-wrap: wrap;
      padding: 14px;
    }

    button {
      width: 100%;
    }
  }
</style>
