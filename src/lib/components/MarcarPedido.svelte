<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import { aComprar, type ItemEstoque } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { dataHoje, moeda, numero } from "../format";
  import Gaveta from "./Gaveta.svelte";

  interface Props {
    // O que está na tela de Compras, na mesma ordem.
    itens: ItemEstoque[];
    fechar: () => void;
  }

  let { itens, fechar }: Props = $props();

  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;

  // A lista é a de quando a janela abriu; a quantidade pode ser outra, se o pedido não foi do total.
  const lista = untrack(() => itens);
  let linhas = $state(lista.map((item) => ({ marcado: true, quantidade: aComprar(item) as number | null })));
  let pedidoEm = $state(dataHoje());
  let numeroDoPedido = $state("");

  const marcadas = $derived(linhas.flatMap((linha, posicao) => (linha.marcado ? [{ ...linha, item: lista[posicao] }] : [])));
  const invalida = $derived(marcadas.find((linha) => !linha.quantidade || !Number.isInteger(linha.quantidade) || linha.quantidade < 1));
  const valor = $derived(marcadas.reduce((soma, linha) => soma + (linha.quantidade ?? 0) * linha.item.preco, 0));
  const todas = $derived(marcadas.length === linhas.length);

  function marcarTodos() {
    const marcar = !todas;
    for (const linha of linhas) linha.marcado = marcar;
  }

  let ocupado = $state(false);
  let erro = $state<string | null>(null);

  async function gravar() {
    if (ocupado || marcadas.length === 0) return;
    erro = null;
    if (invalida) return void (erro = `Informe a quantidade pedida de "${invalida.item.descricao.trim()}".`);
    ocupado = true;
    try {
      const quantos = marcadas.length;
      estoque.dados = await api.registrarPedido({
        numero: numeroDoPedido.trim() || null,
        pedidoEm,
        itens: marcadas.map((linha) => ({ codigo: linha.item.codigo, quantidade: linha.quantidade! })),
      });
      mostrarAviso("ok", `${plural(quantos, "material foi", "materiais foram")} para "A caminho".`);
      fechar();
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível registrar o pedido.";
      ocupado = false;
    }
  }
</script>

{#snippet botoes()}
  {#if erro}<p role="alert">{erro}</p>{/if}
  <button type="button" class="botao-secundario" disabled={ocupado} onclick={fechar}>Cancelar</button>
  <button type="submit" class="botao" disabled={ocupado || marcadas.length === 0}>
    {ocupado ? "Gravando..." : marcadas.length === 0 ? "Nada marcado" : `Marcar ${plural(marcadas.length, "material", "materiais")}`}
  </button>
{/snippet}

<Gaveta titulo="Marcar como pedido" rodape={botoes} {ocupado} enviar={gravar} {fechar}>
  <p class="suave">Marque o que já foi pedido ao fornecedor. Esses materiais saem da compra e ficam em "A caminho" até chegar.</p>

  <div class="dupla">
    <label class="campo">
      <span>Data do pedido</span>
      <input type="date" bind:value={pedidoEm} max={dataHoje()} required />
    </label>
    <label class="campo">
      <span>Número do pedido (opcional)</span>
      <input maxlength="40" bind:value={numeroDoPedido} />
    </label>
  </div>

  <section aria-labelledby="titulo-pedido">
    <div class="topo">
      <h4 id="titulo-pedido">{plural(marcadas.length, "material", "materiais")}, {moeda.format(valor)}</h4>
      <button type="button" class="botao-texto" onclick={marcarTodos}>
        {todas ? "Desmarcar todos" : "Marcar todos"}
      </button>
    </div>
    <ul>
      {#each lista as item, posicao (item.codigo)}
        <li class:fora={!linhas[posicao].marcado}>
          <label>
            <input type="checkbox" bind:checked={linhas[posicao].marcado} />
            <span>{item.descricao.trim()}<span class="suave">Faltam {numero.format(aComprar(item))}</span></span>
          </label>
          <input
            class="quantidade"
            type="number"
            inputmode="numeric"
            min="1"
            step="1"
            aria-label={`Quantidade pedida de ${item.descricao.trim()}`}
            disabled={!linhas[posicao].marcado}
            bind:value={linhas[posicao].quantidade}
          />
        </li>
      {/each}
    </ul>
  </section>
</Gaveta>

<style>
  p,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  h4 {
    margin: 0;
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
  }

  .suave {
    color: var(--tinta-suave);
  }

  .dupla {
    display: grid;
    grid-template-columns: 1fr 1.3fr;
    align-items: end;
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

  .campo input {
    width: 100%;
    height: 44px;
  }

  .topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 14px;
  }

  li {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 8px 0;
  }

  li + li {
    border-top: 1px solid var(--borda);
  }

  label {
    cursor: pointer;
  }

  li label {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 44px;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  li label input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--primaria);
  }

  li .suave {
    display: block;
    font-weight: 400;
    font-size: 0.9rem;
  }

  .fora label > span {
    color: var(--tinta-suave);
    font-weight: 400;
  }

  .quantidade {
    flex: none;
    width: 88px;
    height: 44px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
</style>
