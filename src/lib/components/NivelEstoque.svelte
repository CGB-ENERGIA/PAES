<script lang="ts">
  import { disponivel, situacaoDe, type ItemEstoque } from "../estoque";

  interface Props {
    item: ItemEstoque;
    grande?: boolean;
  }

  let { item, grande = false }: Props = $props();

  // O traço do mínimo fica sempre no mesmo lugar, para comparar um material com outro. A barra vai até 1,5 mínimo.
  const LIMITE = 1.5;
  const tem = $derived(Math.max(0, disponivel(item)));
  const parte = $derived(item.minimo > 0 ? Math.min(LIMITE, tem / item.minimo) / LIMITE : tem > 0 ? 1 : 0);
</script>

<span class="nivel {situacaoDe(item)}" class:grande aria-hidden="true">
  <span class="cheio" style:width={`${parte * 100}%`}></span>
  {#if item.minimo > 0}<span class="minimo"></span>{/if}
</span>

<style>
  .nivel {
    position: relative;
    display: block;
    height: 8px;
    background: color-mix(in srgb, var(--borda) 60%, transparent);
    border-radius: 4px;
  }

  .grande {
    height: 14px;
  }

  .cheio {
    position: absolute;
    inset: 0 auto 0 0;
    min-width: 0;
    border-radius: 4px;
    background: var(--ok);
    transition: width 500ms var(--ease-saida);
  }

  .abaixo .cheio {
    background: var(--atencao);
  }

  .zerado .cheio {
    background: var(--falta);
  }

  .fora .cheio {
    background: var(--borda-forte);
  }

  /* Traço do estoque mínimo, com um respiro da cor do fundo dos dois lados */
  .minimo {
    position: absolute;
    top: -4px;
    bottom: -4px;
    left: calc(100% / 1.5);
    width: 2px;
    margin-left: -1px;
    background: var(--tinta);
    box-shadow: 0 0 0 1.5px var(--fundo-do-nivel, var(--superficie-elevada));
  }
</style>
