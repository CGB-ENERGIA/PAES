<script lang="ts">
  import { fecharFora } from "../actions/fecharFora";
  import { TODAS_AS_DATAS, formatarMes, mesHoje } from "../format";

  interface Props {
    // Um mês (AAAA-MM) ou TODAS_AS_DATAS.
    periodo: string;
  }

  let { periodo = $bindable() }: Props = $props();

  const todas = $derived(periodo === TODAS_AS_DATAS);
  const noMesAtual = $derived(periodo >= mesHoje());
  const rotulo = $derived.by(() => {
    if (todas) return "Todas as datas";
    const texto = formatarMes(periodo).replace(" de ", " ");
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  });

  let aberto = $state(false);
  // Ano à mostra no calendário, que pode ser outro que não o do mês escolhido.
  let ano = $state(0);
  const anoAtual = $derived(Number(mesHoje().slice(0, 4)));

  const meses = Array.from({ length: 12 }, (_, i) => {
    const data = new Date(2000, i, 1);
    return {
      numero: String(i + 1).padStart(2, "0"),
      curto: data.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
      nome: data.toLocaleDateString("pt-BR", { month: "long" }),
    };
  });

  function alternar() {
    if (!aberto) ano = Number((todas ? mesHoje() : periodo).slice(0, 4));
    aberto = !aberto;
  }

  let botao: HTMLButtonElement | undefined = $state();

  function escolher(novo: string) {
    periodo = novo;
    aberto = false;
    botao?.focus({ preventScroll: true });
  }

  function deslocar(passo: number) {
    const [anoDoMes, numeroMes] = periodo.split("-").map(Number);
    const novo = new Date(anoDoMes, numeroMes - 1 + passo, 1);
    periodo = `${novo.getFullYear()}-${String(novo.getMonth() + 1).padStart(2, "0")}`;
  }
</script>

{#snippet seta(direcao: "anterior" | "proximo")}
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={direcao === "anterior" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} />
  </svg>
{/snippet}

<!-- Mês com setas dos dois lados. O botão do meio abre os meses do ano e "Todas as datas". -->
<div class="periodo" role="group" aria-label="Período" use:fecharFora={() => (aberto = false)}>
  <div class="controle-periodo">
    <button type="button" class="passo" aria-label="Mês anterior" disabled={todas} onclick={() => deslocar(-1)}>
      {@render seta("anterior")}
    </button>
    <button type="button" class="atual" bind:this={botao} aria-expanded={aberto} aria-label={`Período: ${rotulo}. Mudar`} onclick={alternar}>
      <svg class="calendario" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
        <path d="M3.5 10h17M8 2.8V7M16 2.8V7" />
      </svg>
      <span class="nome">{rotulo}</span>
      <svg class="abre" class:virada={aberto} viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 7.5 10 12.5l5-5" />
      </svg>
    </button>
    <button type="button" class="passo" aria-label="Próximo mês" disabled={todas || noMesAtual} onclick={() => deslocar(1)}>
      {@render seta("proximo")}
    </button>
  </div>

  {#if aberto}
    <div class="calendario-aberto">
      <button type="button" class="opcao todas" aria-pressed={todas} onclick={() => escolher(TODAS_AS_DATAS)}>Todas as datas</button>

      <div class="ano">
        <button type="button" class="passo" aria-label="Ano anterior" onclick={() => (ano -= 1)}>{@render seta("anterior")}</button>
        <strong aria-live="polite">{ano}</strong>
        <button type="button" class="passo" aria-label="Próximo ano" disabled={ano >= anoAtual} onclick={() => (ano += 1)}>
          {@render seta("proximo")}
        </button>
      </div>

      <div class="meses">
        {#each meses as item (item.numero)}
          {@const valor = `${ano}-${item.numero}`}
          <button
            type="button"
            class="opcao"
            class:hoje={valor === mesHoje()}
            aria-pressed={periodo === valor}
            aria-label={`${item.nome} de ${ano}`}
            disabled={valor > mesHoje()}
            onclick={() => escolher(valor)}
          >
            {item.curto}
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .periodo {
    position: relative;
  }

  /* Três partes num controle só */
  .controle-periodo {
    display: flex;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: 10px;
    box-shadow: var(--sombra);
  }

  .periodo button {
    background: none;
    border: 0;
    border-radius: 9px;
    transition: background-color 160ms ease, color 160ms ease;
  }

  .periodo button:hover:not(:disabled) {
    background: var(--primaria-suave);
  }

  .periodo button:disabled {
    opacity: 0.3;
  }

  .passo {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    color: var(--tinta-suave);
  }

  .passo:hover:not(:disabled) {
    color: var(--tinta);
  }

  /* Largura do maior nome (setembro): trocar de mês não move as setas */
  .atual {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 212px;
    height: 44px;
    padding: 0 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  .nome {
    flex: 1;
    text-align: left;
    font-variant-numeric: tabular-nums;
  }

  .calendario {
    flex: none;
    width: 19px;
    height: 19px;
    color: var(--primaria-texto);
  }

  .abre {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--tinta-suave);
    transition: transform 220ms var(--ease-saida);
  }

  .abre.virada {
    transform: rotate(180deg);
  }

  .calendario-aberto {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    left: 0;
    z-index: 8;
    padding: 10px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda-forte);
    border-radius: 12px;
    box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.45);
    animation: abrir 220ms var(--ease-saida);
  }

  @keyframes abrir {
    from {
      clip-path: inset(0 0 30% 0 round 12px);
      transform: translateY(-6px);
    }

    to {
      clip-path: inset(-40px -40px -60px -40px round 12px);
      transform: none;
    }
  }

  .opcao {
    min-height: 44px;
    padding: 0 8px;
    font-weight: 600;
  }

  .todas {
    width: 100%;
  }

  .ano {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 8px 0 4px;
    padding-top: 8px;
    border-top: 1px solid var(--borda);
    font-family: var(--fonte-titulo);
    font-size: 1.2rem;
    font-variant-numeric: tabular-nums;
  }

  .meses {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
  }

  .meses .opcao {
    text-transform: capitalize;
  }

  .opcao.hoje {
    box-shadow: inset 0 0 0 1px var(--borda-forte);
  }

  .periodo .opcao[aria-pressed="true"] {
    background: var(--primaria);
    color: var(--primaria-tinta);
  }

  @media (max-width: 640px) {
    .periodo {
      width: 100%;
    }
  }
</style>
