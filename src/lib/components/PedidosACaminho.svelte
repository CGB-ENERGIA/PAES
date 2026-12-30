<script lang="ts">
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import { emEstoque, type AndamentoDoPedido, type DadosEstoque, type PedidoAberto } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { dataHoje, formatarData, moeda, normalizarTexto, numero } from "../format";

  interface Props {
    dados: DadosEstoque;
    pedidos: PedidoAberto[];
  }

  let { dados, pedidos }: Props = $props();

  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;
  const falta = (pedido: PedidoAberto) => pedido.quantidade - pedido.chegou;

  let busca = $state("");
  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));

  const estoques = $derived(new Map(dados.itens.map((item) => [item.codigo, emEstoque(item)])));
  // Quanto o saldo subiu desde o pedido, além do que já foi marcado como recebido. Só um indício: saídas escondem parte.
  const subiu = (pedido: PedidoAberto) => Math.round((estoques.get(pedido.codigo) ?? pedido.saldo) - pedido.saldo - pedido.chegou);

  const grupos = $derived.by(() => {
    const porLote = new Map<string, PedidoAberto[]>();
    for (const pedido of pedidos) {
      const texto = normalizarTexto(`${pedido.descricao} ${pedido.codigo} ${pedido.numero ?? ""}`);
      if (!palavras.every((palavra) => texto.includes(palavra))) continue;
      const doLote = porLote.get(pedido.lote);
      if (doLote) doLote.push(pedido);
      else porLote.set(pedido.lote, [pedido]);
    }
    return [...porLote.values()]
      .map((itens) => ({
        lote: itens[0].lote,
        pedidoEm: itens[0].pedidoEm,
        numero: itens[0].numero,
        // O que parece ter chegado vem primeiro.
        itens: itens.sort((a, b) => Number(subiu(b) > 0) - Number(subiu(a) > 0) || a.descricao.localeCompare(b.descricao, "pt-BR")),
        valor: itens.reduce((soma, pedido) => soma + falta(pedido) * pedido.preco, 0),
      }))
      // O mais antigo primeiro: é o que se cobra do fornecedor.
      .sort((a, b) => a.pedidoEm.localeCompare(b.pedidoEm));
  });

  const quando = (dia: string) => {
    const dias = Math.round((Date.parse(dataHoje()) - Date.parse(dia)) / 86_400_000);
    return dias <= 0 ? "hoje" : dias === 1 ? "ontem" : `há ${numero.format(dias)} dias`;
  };

  // O que está digitado em cada linha. Em branco vale tudo o que falta.
  let digitado = $state<Record<number, number | null>>({});
  let ocupado = $state(false);
  let desfazivel = $state.raw<{ texto: string; itens: AndamentoDoPedido[] } | null>(null);

  async function andar(itens: PedidoAberto[], para: (pedido: PedidoAberto) => AndamentoDoPedido, texto: string) {
    if (ocupado) return;
    ocupado = true;
    const antes = itens.map(({ id, chegou }) => ({ id, chegou, encerrar: false }));
    try {
      estoque.dados = await api.andarPedidos(itens.map(para));
      desfazivel = { texto, itens: antes };
      for (const { id } of itens) delete digitado[id];
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível atualizar o pedido.");
    } finally {
      ocupado = false;
    }
  }

  function chegou(pedido: PedidoAberto) {
    const quanto = digitado[pedido.id] ?? falta(pedido);
    if (!Number.isInteger(quanto) || quanto < 1 || quanto > falta(pedido)) {
      mostrarAviso("erro", `Informe de 1 a ${numero.format(falta(pedido))}, que é o que falta chegar.`);
      return;
    }
    void andar([pedido], ({ id }) => ({ id, chegou: pedido.chegou + quanto, encerrar: false }), `Chegou: ${numero.format(quanto)} de "${pedido.descricao}"`);
  }

  const chegouTudo = (itens: PedidoAberto[]) =>
    andar(itens, ({ id, quantidade }) => ({ id, chegou: quantidade, encerrar: false }), `${plural(itens.length, "material recebido", "materiais recebidos")}`);

  const cancelar = (itens: PedidoAberto[]) =>
    andar(itens, ({ id, chegou }) => ({ id, chegou, encerrar: true }), `${plural(itens.length, "material voltou", "materiais voltaram")} para "A comprar"`);

  async function desfazer() {
    if (!desfazivel || ocupado) return;
    ocupado = true;
    try {
      estoque.dados = await api.andarPedidos(desfazivel.itens);
      desfazivel = null;
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível desfazer.");
    } finally {
      ocupado = false;
    }
  }
</script>

<div class="caminho">
  {#if pedidos.length > 0}
    <p class="ajuda">
      Quando o material chegar, marque aqui e importe o saldo novo do GPM em Estoque. Sem o saldo novo, ele volta para "A comprar".
    </p>
    <input class="busca" type="search" bind:value={busca} placeholder="Buscar material ou número do pedido" aria-label="Buscar nos pedidos" />
  {/if}

  {#each grupos as grupo (grupo.lote)}
    <section class="cartao" aria-labelledby={`lote-${grupo.lote}`}>
      <header>
        <div>
          <h3 id={`lote-${grupo.lote}`}>{grupo.numero ? `Pedido ${grupo.numero}` : `Pedido de ${formatarData(grupo.pedidoEm)}`}</h3>
          <p class="suave">
            Feito {grupo.numero ? `em ${formatarData(grupo.pedidoEm)}, ` : ""}{quando(grupo.pedidoEm)}. {plural(grupo.itens.length, "material", "materiais")} a caminho, {moeda.format(grupo.valor)}
          </p>
        </div>
        <div class="acoes">
          <button type="button" class="botao-perigo" disabled={ocupado} onclick={() => cancelar(grupo.itens)}>{palavras.length > 0 ? "Cancelar estes" : "Cancelar pedido"}</button>
          <button type="button" class="botao-secundario" disabled={ocupado} onclick={() => chegouTudo(grupo.itens)}>{palavras.length > 0 ? "Chegaram estes" : "Chegou tudo"}</button>
        </div>
      </header>
      <ul>
        {#each grupo.itens as pedido (pedido.id)}
          <li>
            <span class="nome">
              {pedido.descricao}
              <span class="suave"><span class="codigo">{pedido.codigo}</span></span>
              {#if subiu(pedido) > 0}<span class="indicio">O saldo subiu {numero.format(subiu(pedido))} desde o pedido: pode ter chegado</span>{/if}
            </span>
            <span class="falta">
              <strong>{numero.format(falta(pedido))}</strong> a caminho{#if pedido.chegou > 0}<span class="suave">{numero.format(pedido.chegou)} de {numero.format(pedido.quantidade)} já {pedido.chegou === 1 ? "chegou" : "chegaram"}</span>{/if}
            </span>
            <span class="receber">
              <input
                type="number"
                inputmode="numeric"
                min="1"
                max={falta(pedido)}
                step="1"
                placeholder={numero.format(falta(pedido))}
                aria-label={`Quanto chegou de ${pedido.descricao}`}
                bind:value={digitado[pedido.id]}
              />
              <button type="button" class="botao-secundario" disabled={ocupado} aria-label={`Chegou ${pedido.descricao}`} onclick={() => chegou(pedido)}>Chegou</button>
            </span>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <div class="vazio cartao">
      {#if pedidos.length > 0}
        <p>Nada a caminho com "{busca.trim()}".</p>
      {:else}
        <p>Nada a caminho. Depois de fazer o pedido, use <strong>Marcar como pedido</strong> em "A comprar".</p>
      {/if}
    </div>
  {/each}

  {#if desfazivel}
    <div class="desfazer" role="status">
      <p>{desfazivel.texto}</p>
      <button type="button" class="botao-secundario" disabled={ocupado} onclick={desfazer}>Desfazer</button>
      <button type="button" class="botao-texto" onclick={() => (desfazivel = null)}>Fechar</button>
    </div>
  {/if}
</div>

<style>
  .caminho {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  p,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .suave,
  .ajuda {
    color: var(--tinta-suave);
  }

  .ajuda {
    max-width: 75ch;
  }

  .busca {
    width: min(420px, 100%);
    height: 44px;
  }

  .cartao {
    min-width: 0;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 20px;
    padding: 16px;
    border-bottom: 1px solid var(--borda);
  }

  h3 {
    font-size: 1.35rem;
    overflow-wrap: anywhere;
  }

  header p {
    margin-top: 6px;
    font-variant-numeric: tabular-nums;
  }

  .acoes {
    display: flex;
    gap: 8px;
  }

  .acoes button {
    min-height: 44px;
  }

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 190px auto;
    align-items: center;
    gap: 8px 20px;
    padding: 10px 16px;
  }

  li + li {
    border-top: 1px solid var(--borda);
  }

  .nome {
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .nome .suave,
  .falta .suave,
  .indicio {
    display: block;
    font-weight: 400;
    font-size: 0.9rem;
  }

  .indicio {
    margin-top: 2px;
    color: var(--ok-texto);
    font-weight: 500;
  }

  .falta {
    font-variant-numeric: tabular-nums;
  }

  .falta strong {
    font-size: 1.12rem;
  }

  .receber {
    display: flex;
    gap: 8px;
  }

  .receber input {
    width: 88px;
    height: 44px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .receber button {
    min-height: 44px;
  }

  .vazio {
    padding: 44px 20px;
    text-align: center;
  }

  .desfazer {
    position: sticky;
    bottom: 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    background: var(--envio-fundo);
    border-radius: var(--raio);
    color: var(--envio-texto);
  }

  .desfazer p {
    flex: 1 1 240px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .desfazer .botao-texto {
    color: var(--topo-destaque);
  }

  @media (max-width: 860px) {
    .acoes {
      width: 100%;
    }

    .acoes button {
      flex: 1;
    }

    li {
      grid-template-columns: minmax(0, 1fr) auto;
      padding: 12px 16px;
    }

    .nome {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 640px) {
    .desfazer {
      bottom: calc(70px + env(safe-area-inset-bottom));
    }
  }
</style>
