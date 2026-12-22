<script lang="ts">
  import { tick } from "svelte";
  import { TODAS_AS_DATAS, dataHoje, mesHoje, numero } from "../format";

  interface Props {
    // Um mês (AAAA-MM) ou TODAS_AS_DATAS.
    periodo: string;
    // Datas (AAAA-MM-DD) das blitzes a contar, uma por blitz.
    datas: string[];
    // Dia escolhido (AAAA-MM-DD); vazio = todos.
    dia: string;
  }

  let { periodo = $bindable(), datas, dia = $bindable() }: Props = $props();

  const porMes = $derived(periodo === TODAS_AS_DATAS);

  interface Coluna {
    chave: string;
    total: number;
    cima: string;
    baixo: string;
    nome: string;
    folga: boolean;
  }

  // Num mês, uma coluna por dia. Com todas as datas, uma por mês, que abre os dias dele.
  const colunas = $derived.by((): Coluna[] => {
    const total = new Map<string, number>();
    for (const data of datas) {
      const chave = porMes ? data.slice(0, 7) : data.slice(0, 10);
      total.set(chave, (total.get(chave) ?? 0) + 1);
    }
    const coluna = (chave: string, data: Date): Coluna => ({
      chave,
      total: total.get(chave) ?? 0,
      cima: porMes ? data.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") : String(data.getDate()),
      baixo: porMes ? String(data.getFullYear()) : data.toLocaleDateString("pt-BR", { weekday: "short" }).slice(0, 3),
      nome: data.toLocaleDateString("pt-BR", porMes ? { month: "long", year: "numeric" } : { day: "numeric", month: "long" }),
      folga: !porMes && (data.getDay() === 0 || data.getDay() === 6),
    });
    if (porMes) {
      const primeiro = [...total.keys()].sort()[0];
      const lista: Coluna[] = [];
      if (!primeiro) return lista;
      const [ano, mes] = primeiro.split("-").map(Number);
      for (let i = 0; ; i += 1) {
        const data = new Date(ano, mes - 1 + i, 1);
        const chave = `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
        if (chave > mesHoje()) return lista;
        lista.push(coluna(chave, data));
      }
    }
    const [ano, mes] = periodo.split("-").map(Number);
    return Array.from({ length: new Date(ano, mes, 0).getDate() }, (_, i) =>
      coluna(`${periodo}-${String(i + 1).padStart(2, "0")}`, new Date(ano, mes - 1, i + 1)),
    );
  });

  const maior = $derived(Math.max(1, ...colunas.map((c) => c.total)));

  function escolher(chave: string) {
    if (porMes) periodo = chave;
    else dia = dia === chave ? "" : chave;
  }

  // Quando os dias não cabem na tela, a faixa começa no dia escolhido ou no último com blitz.
  let faixa: HTMLElement | undefined = $state();
  $effect(() => {
    void periodo;
    void tick().then(() => {
      if (!faixa || faixa.scrollWidth <= faixa.clientWidth) return;
      const comBlitz = faixa.querySelectorAll<HTMLElement>("button:not(:disabled)");
      const alvo = faixa.querySelector<HTMLElement>('[aria-pressed="true"]') ?? comBlitz[comBlitz.length - 1];
      if (alvo) faixa.scrollLeft = alvo.offsetLeft - faixa.clientWidth / 2;
    });
  });
</script>

<div class="faixa" class:meses={porMes} role="group" aria-label={porMes ? "Blitzes por mês" : "Blitzes por dia"} bind:this={faixa}>
  {#each colunas as c (c.chave)}
    <button
      type="button"
      class:folga={c.folga}
      class:hoje={c.chave === dataHoje()}
      aria-pressed={porMes ? undefined : dia === c.chave}
      aria-label={`${c.nome}: ${c.total === 0 ? "nenhuma blitz" : c.total === 1 ? "1 blitz" : `${numero.format(c.total)} blitzes`}`}
      disabled={c.total === 0 && dia !== c.chave}
      onclick={() => escolher(c.chave)}
    >
      <span class="coluna">
        {#if c.total > 0}
          <span class="total">{numero.format(c.total)}</span>
          <span class="barra" style:height={`${Math.max(4, Math.round((c.total / maior) * 38))}px`}></span>
        {/if}
      </span>
      <strong>{c.cima}</strong>
      <span class="baixo">{c.baixo}</span>
    </button>
  {/each}
</div>

<style>
  .faixa {
    position: relative;
    display: flex;
    gap: 2px;
    padding: 12px;
    overflow-x: auto;
    scrollbar-width: thin;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  button {
    display: flex;
    flex: 1 0 40px;
    flex-direction: column;
    align-items: center;
    padding: 6px 2px;
    background: none;
    border: 0;
    border-radius: 8px;
    line-height: 1.25;
    transition: background-color 160ms ease;
  }

  .meses button {
    flex: 0 1 110px;
    min-width: 64px;
    text-transform: capitalize;
  }

  button:hover:not(:disabled) {
    background: var(--primaria-suave);
  }

  button:focus-visible {
    outline-offset: -3px;
  }

  button:disabled {
    cursor: default;
    opacity: 0.5;
  }

  /* A barra cresce de baixo; o número fica logo acima dela */
  .coluna {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    width: 100%;
    height: 58px;
    margin-bottom: 6px;
  }

  .total {
    font-size: 0.82rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .barra {
    flex: none;
    width: min(22px, 70%);
    background: var(--primaria-forte);
    border-radius: 3px;
    transition: height 240ms var(--ease-saida);
  }

  strong {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .baixo {
    color: var(--tinta-suave);
    font-size: 0.78rem;
  }

  .hoje strong {
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
  }

  button[aria-pressed="true"] {
    background: var(--primaria);
    color: var(--primaria-tinta);
  }

  button[aria-pressed="true"]:hover:not(:disabled) {
    background: var(--primaria);
  }

  button[aria-pressed="true"] .barra {
    background: currentColor;
  }

  button[aria-pressed="true"] .baixo {
    color: inherit;
  }
</style>
