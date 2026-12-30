<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import { aComprar, mediaMensal, mesCurto, mesesDaMedia, minimoCalculado, valorDaCompra, type DadosEstoque, type ItemEstoque, type Regras } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { moeda, numero } from "../format";
  import Gaveta from "./Gaveta.svelte";

  interface Props {
    dados: DadosEstoque;
    // Recebe os itens como estavam e a regra de antes, para poder desfazer.
    aplicado: (antes: ItemEstoque[], regras: Regras) => void;
    fechar: () => void;
  }

  let { dados, aplicado, fechar }: Props = $props();

  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;

  const inicial = untrack(() => dados.regras);
  let cobertura = $state<number | null>(inicial.cobertura);
  let margem = $state<number | null>(inicial.margem);
  let janela = $state<number | null>(inicial.janela);
  let manterManuais = $state(true);

  const completos = $derived(dados.meses.filter((mes) => mes.completo));
  const incompletos = $derived(dados.meses.filter((mes) => !mes.completo));
  const posicoes = $derived(mesesDaMedia(dados.meses, janela));
  const valida = $derived((cobertura ?? 0) > 0 && (cobertura ?? 0) <= 24 && (margem ?? -1) >= 0 && (margem ?? 0) <= 300);
  const manuais = $derived(dados.itens.filter((item) => item.minimoOrigem === "manual").length);

  const mudancas = $derived(
    dados.itens.flatMap((item) => {
      if (!valida || (manterManuais && item.minimoOrigem === "manual")) return [];
      const minimo = minimoCalculado(mediaMensal(item, posicoes), { cobertura: cobertura!, margem: margem! });
      if (minimo === item.minimo) return [];
      const novo = { ...item, minimo };
      return [{ item, minimo, diferenca: valorDaCompra(novo) - valorDaCompra(item) }];
    }),
  );
  const sobem = $derived(mudancas.filter((m) => m.minimo > m.item.minimo).length);
  const zeram = $derived(mudancas.filter((m) => m.minimo === 0).length);

  const compraAntes = $derived(dados.itens.reduce((soma, item) => soma + valorDaCompra(item), 0));
  const compraDepois = $derived(compraAntes + mudancas.reduce((soma, m) => soma + m.diferenca, 0));
  const itensAntes = $derived(dados.itens.filter((item) => aComprar(item) > 0).length);
  const itensDepois = $derived.by(() => {
    const novos = new Map(mudancas.map((m) => [m.item.codigo, m.minimo]));
    return dados.itens.filter((item) => aComprar({ ...item, minimo: novos.get(item.codigo) ?? item.minimo }) > 0).length;
  });
  const maiores = $derived([...mudancas].sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca)).slice(0, 8));

  let ocupado = $state(false);
  let erro = $state<string | null>(null);

  async function aplicar() {
    if (ocupado || mudancas.length === 0) return;
    ocupado = true;
    erro = null;
    const antes = mudancas.map((m) => m.item);
    try {
      estoque.dados = await api.gravarMinimos(
        { cobertura: cobertura!, margem: margem!, janela },
        Object.fromEntries(mudancas.map((m) => [m.item.codigo, m.minimo])),
      );
      mostrarAviso("ok", "Mínimos atualizados.");
      aplicado(antes, inicial);
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível gravar os mínimos.";
      ocupado = false;
    }
  }
</script>

{#snippet botoes()}
  {#if erro}<p role="alert">{erro}</p>{:else if !valida}<p>Use de 0,1 a 24 meses e folga de 0 a 300%.</p>{/if}
  <button type="button" class="botao-secundario" disabled={ocupado} onclick={fechar}>Cancelar</button>
  <button type="submit" class="botao" disabled={ocupado || mudancas.length === 0}>
    {ocupado ? "Gravando..." : mudancas.length === 0 ? "Nada muda" : `Trocar ${plural(mudancas.length, "mínimo", "mínimos")}`}
  </button>
{/snippet}

<Gaveta titulo="Recalcular mínimos" rodape={botoes} {ocupado} enviar={aplicar} {fechar}>
  <p class="suave">O mínimo passa a ser o consumo médio de um mês, mais a folga, vezes os meses de cobertura. Nada muda até você confirmar.</p>

  <div class="regras">
    <label class="campo">
      <span>Cobertura (meses)</span>
      <input type="number" inputmode="decimal" min="0.1" max="24" step="0.1" bind:value={cobertura} />
    </label>
    <label class="campo">
      <span>Folga (%)</span>
      <input type="number" inputmode="decimal" min="0" max="300" step="1" bind:value={margem} />
    </label>
    <label class="campo">
      <span>Média de</span>
      <select bind:value={janela}>
        <option value={null}>Todos os meses</option>
        {#each [12, 6, 3] as n (n)}{#if n < completos.length}<option value={n}>Últimos {n}</option>{/if}{/each}
      </select>
    </label>
  </div>

  {#if manuais > 0}
    <label class="opcao">
      <input type="checkbox" bind:checked={manterManuais} />
      <span>Manter {manuais === 1 ? "o mínimo ajustado" : `os ${numero.format(manuais)} mínimos ajustados`} à mão</span>
    </label>
  {/if}

  <section aria-live="polite">
    <h4>A compra</h4>
    <p class="compra">
      <span>{moeda.format(compraAntes)}<small>{plural(itensAntes, "material", "materiais")}, hoje</small></span>
      <svg viewBox="0 0 20 20" aria-label="passa para"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
      <strong>{moeda.format(compraDepois)}<small>{plural(itensDepois, "material", "materiais")}</small></strong>
    </p>
    <p class="suave">
      {numero.format(sobem)} {sobem === 1 ? "mínimo sobe" : "mínimos sobem"} e {numero.format(mudancas.length - sobem)} {mudancas.length - sobem === 1 ? "desce" : "descem"}{zeram > 0 ? `. ${plural(zeram, "fica", "ficam")} em zero, por não ter consumo` : ""}.
      {plural(posicoes.length, "mês completo entra", "meses completos entram")} na média{incompletos.length > 0 ? `; ${incompletos.map((mes) => mesCurto(mes.mes)).join(" e ")} ${incompletos.length === 1 ? "fica" : "ficam"} de fora, por estar${incompletos.length === 1 ? "" : "em"} incompleto${incompletos.length === 1 ? "" : "s"}` : ""}.
    </p>
  </section>

  {#if maiores.length > 0}
    <section>
      <h4>Onde a compra mais muda</h4>
      <ul>
        {#each maiores as m (m.item.codigo)}
          <li>
            <span>{m.item.descricao.trim()}<span class="suave">Mínimo de {numero.format(m.item.minimo)} para {numero.format(m.minimo)}</span></span>
            <strong>{m.diferenca > 0 ? "+" : m.diferenca < 0 ? "−" : ""}{moeda.format(Math.abs(m.diferenca))}</strong>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</Gaveta>

<style>
  p,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  h4 {
    margin: 0 0 8px;
    font-size: 1.1rem;
  }

  .suave {
    color: var(--tinta-suave);
  }

  .regras {
    display: grid;
    grid-template-columns: 1fr 1fr 1.3fr;
    gap: 14px;
  }

  .campo {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  .campo span {
    font-weight: 600;
    font-size: 0.92rem;
  }

  .campo input,
  .campo select {
    width: 100%;
    height: 44px;
  }

  .opcao {
    display: flex;
    align-items: center;
    gap: 12px;
    cursor: pointer;
  }

  .opcao input {
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--primaria);
  }

  .compra {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 10px 14px;
    margin-bottom: 12px;
    font-family: var(--fonte-titulo);
    font-size: 1.6rem;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }

  .compra small {
    display: block;
    color: var(--tinta-suave);
    font-family: var(--fonte-texto);
    font-size: 0.9rem;
    font-weight: 400;
  }

  svg {
    width: 20px;
    height: 20px;
    margin-top: 6px;
    fill: none;
    stroke: var(--tinta-suave);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 10px 0;
  }

  li + li {
    border-top: 1px solid var(--borda);
  }

  li strong {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  li > span {
    min-width: 0;
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  li .suave {
    display: block;
    font-weight: 400;
    font-size: 0.9rem;
  }

  @media (max-width: 480px) {
    .regras {
      grid-template-columns: 1fr 1fr;
    }

    .regras > :last-child {
      grid-column: 1 / -1;
    }
  }
</style>
