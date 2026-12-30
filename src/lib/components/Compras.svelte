<script lang="ts">
  import { baixarPdf, baixarPlanilha } from "../baixarPdf";
  import { aComprar, disponivel, valorDaCompra } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { guardarEstado, lerEstado } from "../estado";
  import { dataHoje, formatarData, moeda, normalizarTexto, numero } from "../format";
  import { gerarPlanilhaDeCompras, montarCompra, NOME_DO_GRUPO } from "../listaDeCompras";
  import Carregando from "./Carregando.svelte";
  import FichaEstoque from "./FichaEstoque.svelte";
  import MarcarPedido from "./MarcarPedido.svelte";
  import PedidosACaminho from "./PedidosACaminho.svelte";

  interface Props {
    ativo: boolean;
  }

  let { ativo }: Props = $props();

  $effect(() => {
    if (ativo) void estoque.carregar();
  });

  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;
  const dados = $derived(estoque.dados);
  const compra = $derived(montarCompra(dados?.itens ?? []));
  const itens = $derived(compra.flatMap((grupo) => grupo.itens));
  const total = $derived(compra.reduce((soma, grupo) => soma + grupo.valor, 0));
  const unidades = $derived(compra.reduce((soma, grupo) => soma + grupo.unidades, 0));
  const semTotvs = $derived(itens.filter((item) => !item.totvs).length);
  const semPreco = $derived(itens.filter((item) => item.preco <= 0).length);
  const diaDoSaldo = $derived(dados?.saldo ? (dados.saldo.referencia ?? dados.saldo.importadoEm.slice(0, 10)) : null);

  // Nulo enquanto a migração dos pedidos não roda: aí a página é só a lista de compras.
  const pedidos = $derived(dados?.pedidos ?? null);
  const valorACaminho = $derived((pedidos ?? []).reduce((soma, p) => soma + (p.quantidade - p.chegou) * p.preco, 0));
  let vista = $state(lerEstado("compras", { vista: "comprar" }).vista === "caminho" ? "caminho" : "comprar");
  const noCaminho = $derived(pedidos !== null && vista === "caminho");
  $effect(() => guardarEstado("compras", { vista }));
  let marcando = $state(false);

  let busca = $state("");
  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));
  // Com uma busca, os totais dos grupos e os arquivos são só do que está na tela. A frase do topo é da lista inteira.
  const visiveis = $derived(
    montarCompra(
      itens.filter((item) => {
        const texto = normalizarTexto(`${item.descricao} ${item.codigo} ${item.totvs ?? ""}`);
        return palavras.every((palavra) => texto.includes(palavra));
      }),
    ),
  );
  const buscando = $derived(palavras.length > 0);
  const achados = $derived(visiveis.reduce((soma, grupo) => soma + grupo.itens.length, 0));
  const valorAchado = $derived(visiveis.reduce((soma, grupo) => soma + grupo.valor, 0));

  let aberto = $state<number | null>(null);
  const daFicha = $derived(dados?.itens.find((item) => item.codigo === aberto) ?? null);

  let gerando = $state(false);
  async function gerar(acao: () => Promise<void>) {
    if (gerando) return;
    gerando = true;
    await acao();
    gerando = false;
  }
  const emPdf = () => gerar(() => baixarPdf(async () => (await import("../pdfCompras")).gerarPdfDeCompras(visiveis, diaDoSaldo, buscando ? busca.trim() : "")));
  const emExcel = () => gerar(() => baixarPlanilha(() => gerarPlanilhaDeCompras(visiveis, dataHoje())));
</script>

<section class="compras">
  <header class="topo-pagina">
    <div>
      <h2>Compras</h2>
      {#if itens.length > 0}
        <p>
          <strong>{moeda.format(total)}</strong> em {plural(itens.length, "material", "materiais")} e {plural(unidades, "unidade", "unidades")}, o que
          falta para chegar ao mínimo{diaDoSaldo ? ` com o saldo de ${formatarData(diaDoSaldo)}` : ""}.
          {#if valorACaminho > 0}Mais <strong>{moeda.format(valorACaminho)}</strong> já a caminho.{/if}
        </p>
      {:else if valorACaminho > 0}
        <p>Nada mais para comprar. <strong>{moeda.format(valorACaminho)}</strong> a caminho.</p>
      {/if}
    </div>
    {#if itens.length > 0 && !noCaminho}
      <div class="barra-acoes">
        <button type="button" class="botao-secundario" disabled={gerando || achados === 0} onclick={emPdf}>{buscando ? "PDF da busca" : "Lista em PDF"}</button>
        <button type="button" class={pedidos ? "botao-secundario" : "botao"} disabled={gerando || achados === 0} onclick={emExcel}>{buscando ? "Excel da busca" : "Baixar em Excel"}</button>
        {#if pedidos}
          <button type="button" class="botao" disabled={achados === 0} onclick={() => (marcando = true)}>Marcar como pedido</button>
        {/if}
      </div>
    {/if}
  </header>

  {#if estoque.erro && !dados}
    <div class="vazio cartao">
      <p>{estoque.erro}</p>
      <button type="button" class="botao-secundario" onclick={() => estoque.carregar()}>Tentar de novo</button>
    </div>
  {:else if !dados}
    <Carregando mensagem="Carregando a lista de compras..." linhas={6} />
  {:else if !dados.noBanco}
    <p class="mensagem mensagem-erro" role="alert">
      O estoque ainda não está ativo no banco. Rode a migração 20261230100000_estoque.sql no Supabase e recarregue a página.
    </p>
  {:else}
    {#if pedidos}
      <div class="alternador vistas" role="group" aria-label="O que mostrar">
        <button type="button" aria-pressed={!noCaminho} onclick={() => (vista = "comprar")}>A comprar <span class="conta">{numero.format(itens.length)}</span></button>
        <button type="button" aria-pressed={noCaminho} onclick={() => (vista = "caminho")}>A caminho <span class="conta">{numero.format(pedidos.length)}</span></button>
      </div>
    {/if}
    {#if pedidos && noCaminho}
      <PedidosACaminho {dados} {pedidos} />
    {:else if itens.length === 0}
      <div class="vazio cartao">
        <p>
          {dados.itens.length === 0
            ? "Nenhum material na lista do estoque ainda."
            : pedidos && pedidos.length > 0
              ? "Nada mais para comprar: o que falta já está a caminho."
              : "Nada para comprar: todos os materiais estão no mínimo ou acima."}
        </p>
      </div>
    {:else}
      {#if semTotvs > 0 || semPreco > 0}
        <p class="aviso">
          {[semTotvs > 0 ? `${plural(semTotvs, "material está", "materiais estão")} sem código TOTVS` : "", semPreco > 0 ? `${plural(semPreco, "está", "estão")} sem preço` : ""].filter(Boolean).join(" e ")}. Abra o material para completar.
        </p>
      {/if}
      <div class="linha-busca">
        <input class="busca" type="search" bind:value={busca} placeholder="Buscar na lista" aria-label="Buscar na lista de compras" />
        {#if buscando && achados > 0}
          <p role="status">
            Mostrando {numero.format(achados)} de {numero.format(itens.length)}, <strong>{moeda.format(valorAchado)}</strong>. O Excel e o PDF saem só com
            {achados === 1 ? "ele" : "eles"}.
            <button type="button" class="botao-texto" onclick={() => (busca = "")}>Limpar busca</button>
          </p>
        {/if}
      </div>

      {#if visiveis.length === 0}
        <div class="vazio cartao"><p>Nada na lista com "{busca.trim()}".</p></div>
      {/if}
      {#each visiveis as grupo (grupo.tipo)}
        <section class="cartao" aria-labelledby={`compra-${grupo.tipo}`}>
          <header class="grupo-topo">
            <h3 id={`compra-${grupo.tipo}`}>{NOME_DO_GRUPO[grupo.tipo]} <span class="suave">{plural(grupo.itens.length, "material", "materiais")}</span></h3>
            <strong>{moeda.format(grupo.valor)}</strong>
          </header>
          <div class="cabeca grade" aria-hidden="true">
            <span>TOTVS</span>
            <span>Material</span>
            <span class="direita">Em estoque</span>
            <span class="direita">Comprar</span>
            <span class="direita">Unitário</span>
            <span class="direita">Total</span>
          </div>
          <ul>
            {#each grupo.itens as item (item.codigo)}
              <li>
                <button type="button" class="grade" onclick={() => (aberto = item.codigo)}>
                  <span class="codigo totvs" class:falta={!item.totvs}>{item.totvs ?? "Sem código"}</span>
                  <span class="nome">{item.descricao.trim()}{#if item.observacao}<span class="suave">{item.observacao}</span>{/if}</span>
                  <span class="direita tem"><strong>{numero.format(disponivel(item))}</strong> <span class="suave">· mínimo {numero.format(item.minimo)}</span>{#if item.aCaminho > 0}<span class="caminho">{numero.format(item.aCaminho)} a caminho</span>{/if}</span>
                  <span class="direita"><span class="so-celular">Comprar</span> <strong>{numero.format(aComprar(item))}</strong></span>
                  <span class="direita suave unitario">{item.preco > 0 ? moeda.format(item.preco) : "Sem preço"}</span>
                  <span class="direita">{moeda.format(valorDaCompra(item))}</span>
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    {/if}
  {/if}
</section>

{#if marcando}
  <MarcarPedido itens={visiveis.flatMap((grupo) => grupo.itens)} fechar={() => (marcando = false)} />
{/if}

{#if dados && daFicha}
  <FichaEstoque item={daFicha} {dados} fechar={() => (aberto = null)} />
{/if}

<style>
  .compras {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .compras :where(ul, p) {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .cartao {
    min-width: 0;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .suave {
    color: var(--tinta-suave);
  }

  .direita {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .so-celular {
    display: none;
  }

  .topo-pagina {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px 20px;
  }

  .topo-pagina h2 {
    font-size: 2.1rem;
    line-height: 1;
  }

  .topo-pagina p {
    margin-top: 8px;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  .topo-pagina strong {
    color: var(--tinta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .aviso {
    padding: 12px 14px;
    background: var(--atencao-suave);
    border-radius: var(--raio);
    color: var(--atencao-texto);
  }

  .aviso {
    margin: 0;
  }

  .vistas {
    align-self: flex-start;
  }

  .vistas button {
    min-height: 42px;
  }

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
  }

  .caminho {
    display: block;
    color: var(--ok-texto);
    font-size: 0.88rem;
    font-weight: 500;
  }

  .linha-busca {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 18px;
  }

  .busca {
    width: min(420px, 100%);
    height: 44px;
  }

  .tem strong {
    font-weight: 500;
  }

  .grupo-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 20px;
    padding: 16px;
  }

  .grupo-topo h3 {
    font-size: 1.35rem;
  }

  .grupo-topo .suave {
    margin-left: 6px;
    font-family: var(--fonte-texto);
    font-size: 0.95rem;
    font-weight: 400;
    letter-spacing: 0;
  }

  .grupo-topo strong {
    font-family: var(--fonte-titulo);
    font-size: 1.35rem;
    font-variant-numeric: tabular-nums;
  }

  .grade {
    display: grid;
    grid-template-columns: 118px minmax(0, 1fr) 160px 84px 120px 130px;
    align-items: center;
    gap: 6px 20px;
    width: 100%;
    padding: 0 16px;
  }

  .cabeca {
    position: sticky;
    top: var(--altura-topo);
    z-index: 2;
    min-height: 38px;
    background: var(--superficie);
    border-block: 1px solid var(--borda);
    color: var(--tinta-suave);
    font-size: 0.88rem;
    font-weight: 600;
  }

  li + li {
    border-top: 1px solid var(--borda);
  }

  li .grade {
    min-height: 50px;
    padding-block: 8px;
    background: none;
    border: 0;
    text-align: left;
    transition: background-color 160ms ease;
  }

  li .grade:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  li .grade:focus-visible {
    outline-offset: -3px;
  }

  .nome {
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .nome .suave {
    display: block;
    font-weight: 400;
    font-size: 0.88rem;
  }

  .falta {
    color: var(--atencao-texto);
  }

  .vazio {
    display: grid;
    justify-items: center;
    gap: 12px;
    padding: 44px 20px;
    text-align: center;
  }

  @media (max-width: 860px) {
    .cabeca {
      display: none;
    }

    ul {
      border-top: 1px solid var(--borda);
    }

    li .grade {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 4px 14px;
      padding-block: 12px;
    }

    .nome {
      grid-column: 1 / -1;
      order: -1;
    }

    .unitario,
    .tem {
      display: none;
    }

    .totvs {
      grid-column: 1 / -1;
      color: var(--tinta-suave);
    }

    li .grade > .direita:nth-child(4) {
      text-align: left;
    }

    .so-celular {
      display: inline;
      color: var(--tinta-suave);
    }

    .barra-acoes {
      width: 100%;
    }

    .barra-acoes button {
      flex: 1;
    }
  }
</style>
