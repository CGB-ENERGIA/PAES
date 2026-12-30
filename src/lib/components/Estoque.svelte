<script lang="ts">
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import {
    aComprar,
    comUmaCasa,
    disponivel,
    duracao,
    emEstoque,
    mediaMensal,
    mesesDaMedia,
    NOME_DO_TIPO,
    situacaoDe,
    textoDaDuracao,
    TIPOS_ESTOQUE,
    valorDaCompra,
    type ItemEstoque,
    type OrigemMinimo,
    type Regras,
    type Situacao,
    type TipoEstoque,
  } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { guardarEstado, lerEstado } from "../estado";
  import { dataHoje, formatarData, moeda, normalizarTexto, numero } from "../format";
  import AtualizarEstoque from "./AtualizarEstoque.svelte";
  import Carregando from "./Carregando.svelte";
  import FichaEstoque from "./FichaEstoque.svelte";
  import NivelEstoque from "./NivelEstoque.svelte";
  import RecalcularMinimos from "./RecalcularMinimos.svelte";

  interface Props {
    ativo: boolean;
  }

  let { ativo }: Props = $props();

  $effect(() => {
    if (ativo) void estoque.carregar();
  });

  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;

  // ---- Filtros ----

  type Ordem = "urgencia" | "valor" | "duracao" | "consumo" | "nome";
  const salvo = lerEstado("estoque", { situacao: "", tipo: "", busca: "", ordem: "urgencia" as string });
  let situacao = $state(salvo.situacao as Situacao | "");
  let tipo = $state(salvo.tipo as TipoEstoque | "");
  let busca = $state(salvo.busca);
  let ordem = $state(salvo.ordem as Ordem);

  $effect(() => {
    guardarEstado("estoque", { situacao, tipo, busca, ordem });
  });

  const dados = $derived(estoque.dados);
  const posicoes = $derived(dados ? mesesDaMedia(dados.meses, dados.regras.janela) : []);

  // As contas de cada material, feitas uma vez só.
  const linhas = $derived(
    (dados?.itens ?? []).map((item) => {
      const media = mediaMensal(item, posicoes);
      return {
        item,
        media,
        situacao: situacaoDe(item),
        tem: disponivel(item),
        comprar: aComprar(item),
        dura: duracao(disponivel(item), media),
        texto: normalizarTexto(`${item.descricao} ${item.codigo} ${item.totvs ?? ""}`),
      };
    }),
  );

  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));
  const daBusca = $derived(linhas.filter((l) => palavras.every((palavra) => l.texto.includes(palavra))));
  const contarTipo = (t: TipoEstoque | "") =>
    daBusca.filter((l) => (!t || l.item.tipo === t) && (!situacao || l.situacao === situacao)).length;
  const contarSituacao = (s: Situacao) => daBusca.filter((l) => l.situacao === s && (!tipo || l.item.tipo === tipo)).length;

  type Linha = (typeof linhas)[number];
  const porNome = (a: Linha, b: Linha) => a.item.descricao.trim().localeCompare(b.item.descricao.trim(), "pt-BR");
  // Quanto do mínimo ainda tem. O que não se compra vai para o fim.
  const parteDoMinimo = (l: Linha) => (l.situacao === "fora" ? Infinity : l.item.minimo > 0 ? l.tem / l.item.minimo : 1000);
  const comparar: Record<Ordem, (a: Linha, b: Linha) => number> = {
    urgencia: (a, b) => (parteDoMinimo(a) === parteDoMinimo(b) ? b.comprar * b.item.preco - a.comprar * a.item.preco : parteDoMinimo(a) - parteDoMinimo(b)) || porNome(a, b),
    valor: (a, b) => valorDaCompra(b.item) - valorDaCompra(a.item) || porNome(a, b),
    duracao: (a, b) => (a.dura ?? 1e9) - (b.dura ?? 1e9) || porNome(a, b),
    consumo: (a, b) => b.media - a.media || porNome(a, b),
    nome: porNome,
  };
  const visiveis = $derived(
    daBusca
      .filter((l) => (!tipo || l.item.tipo === tipo) && (!situacao || l.situacao === situacao))
      .sort(comparar[ordem] ?? comparar.urgencia),
  );

  // ---- Números do topo ----

  const paraComprar = $derived(linhas.filter((l) => l.comprar > 0));
  const valorCompra = $derived(paraComprar.reduce((soma, l) => soma + valorDaCompra(l.item), 0));
  const valorEstoque = $derived(linhas.reduce((soma, l) => soma + emEstoque(l.item) * l.item.preco, 0));

  const SITUACOES: { id: Situacao; nome: string; ajuda: string }[] = [
    { id: "zerado", nome: "Zerados", ajuda: "Sem nenhuma unidade disponível" },
    { id: "abaixo", nome: "Abaixo do mínimo", ajuda: "Têm estoque, mas menos que o mínimo" },
    { id: "ok", nome: "No mínimo ou acima", ajuda: "Não precisam de compra" },
    { id: "fora", nome: "Não comprar", ajuda: "Ficaram fora da lista de compras" },
  ];

  const diasDesde = (dia: string) => Math.round((Date.parse(dataHoje()) - Date.parse(dia)) / 86_400_000);
  const quando = (dia: string) => {
    const dias = diasDesde(dia);
    return dias <= 0 ? "hoje" : dias === 1 ? "ontem" : `há ${numero.format(dias)} dias`;
  };
  const ultimaBaixa = $derived(dados?.meses.at(-1)?.ate ?? null);
  const diaDoSaldo = $derived(dados?.saldo ? (dados.saldo.referencia ?? dados.saldo.importadoEm.slice(0, 10)) : null);
  // O saldo muda todo dia; as baixas só pesam na média, que é por mês.
  const saldoVelho = $derived(diaDoSaldo !== null && diasDesde(diaDoSaldo) > 7);
  const baixasVelhas = $derived(ultimaBaixa !== null && diasDesde(ultimaBaixa) > 35);

  // ---- Janelas ----

  type Aberta = { tipo: "ficha"; codigo: number } | { tipo: "novo"; codigo: number | null } | { tipo: "atualizar" } | { tipo: "recalcular" };
  let aberta = $state.raw<Aberta | null>(null);
  const daFicha = $derived.by(() => {
    const janela = aberta;
    return janela?.tipo === "ficha" ? (dados?.itens.find((item) => item.codigo === janela.codigo) ?? null) : null;
  });

  // Trocar os mínimos muda a compra inteira, então dá para voltar atrás enquanto a página estiver aberta.
  let desfazivel = $state.raw<{ texto: string; regras: Regras; minimos: Record<number, number>; origens: Record<number, OrigemMinimo> } | null>(null);
  let desfazendo = $state(false);

  function minimosTrocados(antes: ItemEstoque[], regras: Regras) {
    aberta = null;
    desfazivel = {
      texto: `${plural(antes.length, "mínimo trocado", "mínimos trocados")} pelo cálculo do consumo`,
      regras,
      minimos: Object.fromEntries(antes.map((item) => [item.codigo, item.minimo])),
      origens: Object.fromEntries(antes.map((item) => [item.codigo, item.minimoOrigem])),
    };
  }

  async function desfazer() {
    if (!desfazivel || desfazendo) return;
    desfazendo = true;
    try {
      estoque.dados = await api.gravarMinimos(desfazivel.regras, desfazivel.minimos, desfazivel.origens);
      desfazivel = null;
      mostrarAviso("ok", "Os mínimos de antes voltaram.");
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível desfazer.");
    } finally {
      desfazendo = false;
    }
  }

  const limpar = () => {
    busca = "";
    tipo = "";
    situacao = "";
  };
</script>

<section class="estoque">
  <header class="topo-pagina">
    <div>
      <h2>Estoque</h2>
      {#if dados?.noBanco && linhas.length > 0}
        <p>
          <strong>{moeda.format(valorCompra)}</strong> para levar {plural(paraComprar.length, "material", "materiais")} de volta ao mínimo.
          Hoje há <strong>{moeda.format(valorEstoque)}</strong> em estoque.
        </p>
      {/if}
    </div>
    {#if dados?.noBanco}
      <div class="barra-acoes">
        <button type="button" class="botao-secundario" onclick={() => (aberta = { tipo: "novo", codigo: null })}>Novo material</button>
        <button type="button" class="botao-secundario" disabled={posicoes.length === 0} onclick={() => (aberta = { tipo: "recalcular" })}>Recalcular mínimos</button>
        <button type="button" class="botao" onclick={() => (aberta = { tipo: "atualizar" })}>Atualizar dados</button>
      </div>
    {/if}
  </header>

  {#if estoque.erro && !dados}
    <div class="vazio cartao">
      <p>{estoque.erro}</p>
      <button type="button" class="botao-secundario" onclick={() => estoque.carregar()}>Tentar de novo</button>
    </div>
  {:else if !dados}
    <Carregando mensagem="Carregando o estoque..." linhas={6} />
  {:else if !dados.noBanco}
    <p class="mensagem mensagem-erro" role="alert">
      O estoque ainda não está ativo no banco. Rode a migração 20261230100000_estoque.sql no Supabase e recarregue a página.
    </p>
  {:else}
    <div class="situacoes cartao" role="group" aria-label="Filtrar por situação">
      {#each SITUACOES as s (s.id)}
        {@const total = contarSituacao(s.id)}
        <button
          type="button"
          class="situacao {s.id}"
          style:--peso={total}
          aria-pressed={situacao === s.id}
          title={s.ajuda}
          onclick={() => (situacao = situacao === s.id ? "" : s.id)}
        >
          <span class="faixa"></span>
          <strong>{numero.format(total)}</strong>
          <span>{s.nome}</span>
        </button>
      {/each}
    </div>

    <section class="lista cartao" aria-label="Materiais do estoque">
      <div class="ferramentas" role="search">
        <input type="search" bind:value={busca} placeholder="Buscar material, código GPM ou TOTVS" aria-label="Buscar material" />
        <div class="alternador" role="group" aria-label="Tipo">
          <button type="button" aria-pressed={tipo === ""} onclick={() => (tipo = "")}>Todos <span class="conta">{numero.format(contarTipo(""))}</span></button>
          {#each TIPOS_ESTOQUE as t (t)}
            <button type="button" aria-pressed={tipo === t} onclick={() => (tipo = t)}>
              {NOME_DO_TIPO[t]} <span class="conta">{numero.format(contarTipo(t))}</span>
            </button>
          {/each}
        </div>
        <select bind:value={ordem} aria-label="Ordem">
          <option value="urgencia">Mais urgente</option>
          <option value="valor">Maior valor de compra</option>
          <option value="duracao">Acaba primeiro</option>
          <option value="consumo">Maior consumo</option>
          <option value="nome">Nome (A a Z)</option>
        </select>
      </div>

      <p class="de-quando">
        {#if diaDoSaldo}<span class:velho={saldoVelho}>Saldo do GPM de {formatarData(diaDoSaldo)}, {quando(diaDoSaldo)}</span>{:else}<span class="velho">Nenhum saldo importado</span>{/if}
        {#if ultimaBaixa}<span class:velho={baixasVelhas}>Baixas até {formatarData(ultimaBaixa)}, {quando(ultimaBaixa)}</span>{:else}<span class="velho">Nenhuma baixa importada</span>{/if}
      </p>

      {#if visiveis.length === 0}
        <div class="vazio">
          <p>{linhas.length === 0 ? "Nenhum material na lista ainda." : "Nenhum material com esses filtros."}</p>
          {#if linhas.length > 0}<button type="button" class="botao-texto" onclick={limpar}>Limpar filtros</button>{/if}
        </div>
      {:else}
        <div class="cabeca grade" aria-hidden="true">
          <span>Material</span>
          <span>Em estoque e mínimo</span>
          <span>Dura</span>
          <span class="direita">Comprar</span>
          <span class="direita">Valor</span>
          <span></span>
        </div>
        <ul>
          {#each visiveis as l (l.item.codigo)}
            <li>
              <button type="button" class="grade" onclick={() => (aberta = { tipo: "ficha", codigo: l.item.codigo })}>
                <span class="nome">
                  {l.item.descricao.trim()}
                  <span class="suave"><span class="codigo">{l.item.codigo}</span> · {NOME_DO_TIPO[l.item.tipo]}</span>
                </span>
                <span class="medidor">
                  <span class="quanto"><strong>{numero.format(l.tem)}</strong> <span class="suave">de {numero.format(l.item.minimo)}</span></span>
                  <NivelEstoque item={l.item} />
                </span>
                <span class="dura" class:suave={l.dura === null || l.dura >= 3} title={`Consumo médio de ${comUmaCasa(l.media)} por mês`}>
                  {#if l.dura}<span class="so-celular">Dura</span>{/if} {textoDaDuracao(l.dura)}
                </span>
                <span class="direita comprar">
                  {#if l.comprar > 0}<span class="so-celular">Comprar</span> <strong>{numero.format(l.comprar)}</strong>
                  {:else if l.situacao === "fora"}<span class="suave">Não comprar</span>
                  {:else}<span class="suave traco">—</span>{/if}
                </span>
                <span class="direita valor">{l.comprar > 0 ? moeda.format(valorDaCompra(l.item)) : ""}</span>
                <svg class="seta" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      {#if desfazivel}
        <div class="desfazer" role="status">
          <p>{desfazivel.texto}</p>
          <button type="button" class="botao-secundario" disabled={desfazendo} onclick={desfazer}>Desfazer</button>
          <button type="button" class="botao-texto" onclick={() => (desfazivel = null)}>Manter</button>
        </div>
      {/if}
    </section>
  {/if}
</section>

{#if dados && aberta}
  {#if aberta.tipo === "ficha" && daFicha}
    <FichaEstoque item={daFicha} {dados} fechar={() => (aberta = null)} />
  {:else if aberta.tipo === "novo"}
    <FichaEstoque item={null} codigoInicial={aberta.codigo} {dados} fechar={() => (aberta = null)} />
  {:else if aberta.tipo === "atualizar"}
    <AtualizarEstoque {dados} acompanhar={(codigo) => (aberta = { tipo: "novo", codigo })} fechar={() => (aberta = null)} />
  {:else if aberta.tipo === "recalcular"}
    <RecalcularMinimos {dados} aplicado={minimosTrocados} fechar={() => (aberta = null)} />
  {/if}
{/if}

<style>
  .estoque {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .estoque :where(ul, p) {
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

  /* ---------- Situações: a largura de cada parte é a fatia dela no estoque ---------- */
  .situacoes {
    display: flex;
    gap: 2px;
    overflow: hidden;
  }

  .situacao {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: baseline;
    align-content: start;
    gap: 0 8px;
    flex: var(--peso) 1 0;
    min-width: 168px;
    padding: 0 16px 12px;
    background: none;
    border: 0;
    text-align: left;
    transition: flex-grow 500ms var(--ease-saida), background-color 160ms ease;
  }

  .situacao:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  .situacao[aria-pressed="true"] {
    background: var(--primaria-suave);
  }

  .situacao:focus-visible {
    outline-offset: -3px;
  }

  .faixa {
    grid-column: 1 / -1;
    height: 10px;
    margin: 0 -16px 12px;
    background: var(--ok);
  }

  .zerado .faixa {
    background: var(--falta);
  }

  .abaixo .faixa {
    background: var(--atencao);
  }

  .fora .faixa {
    background: var(--borda-forte);
  }

  .situacao strong {
    font-family: var(--fonte-titulo);
    font-size: 1.9rem;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .situacao > span:last-child {
    color: var(--tinta-suave);
    font-weight: 500;
  }

  .situacao[aria-pressed="true"] > span:last-child {
    color: var(--tinta);
  }

  /* ---------- Lista ---------- */
  .ferramentas {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    padding: 16px 16px 0;
  }

  .ferramentas input {
    flex: 1 1 260px;
    height: 44px;
  }

  .ferramentas select {
    height: 44px;
  }

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .de-quando {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 22px;
    padding: 12px 16px 14px;
    color: var(--tinta-suave);
    font-size: 0.92rem;
  }

  .velho {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  .grade {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 240px 130px 100px 130px 18px;
    align-items: center;
    gap: 6px 22px;
    width: 100%;
    padding: 0 12px 0 16px;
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
    min-height: 62px;
    padding-block: 9px;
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
    margin-top: 2px;
    font-weight: 400;
    font-size: 0.88rem;
  }

  .medidor {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .comprar,
  .valor {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .comprar strong {
    font-size: 1.12rem;
  }

  .seta {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: var(--tinta-suave);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .vazio {
    display: grid;
    justify-items: center;
    gap: 12px;
    padding: 44px 20px;
    text-align: center;
  }

  .desfazer {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    background: var(--envio-fundo);
    border-radius: 0 0 var(--raio) var(--raio);
    color: var(--envio-texto);
  }

  .desfazer p {
    flex: 1 1 240px;
    font-weight: 600;
  }

  .desfazer .botao-texto {
    color: var(--topo-destaque);
  }

  @media (max-width: 1100px) {
    .grade {
      grid-template-columns: minmax(0, 1fr) 200px 120px 80px 110px 18px;
      gap: 6px 14px;
    }
  }

  @media (max-width: 860px) {
    .situacoes {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }

    .situacao {
      min-width: 0;
    }

    .faixa {
      height: 6px;
    }

    .cabeca {
      display: none;
    }

    ul {
      border-top: 1px solid var(--borda);
    }

    li .grade {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 8px 14px;
      padding: 14px 16px;
    }

    .nome,
    .medidor {
      grid-column: 1 / -1;
    }

    .so-celular {
      display: inline;
      color: var(--tinta-suave);
      font-weight: 400;
    }

    .valor,
    .traco,
    .seta {
      display: none;
    }

    .alternador {
      flex: 1 1 100%;
      overflow-x: auto;
      scrollbar-width: none;
    }

    .alternador button {
      flex: 1 0 auto;
      padding: 0 6px;
    }

    .ferramentas select {
      flex: 1;
    }
  }

  @media (max-width: 640px) {
    .desfazer {
      bottom: calc(62px + env(safe-area-inset-bottom));
    }

    .topo-pagina .barra-acoes {
      width: 100%;
    }

    .barra-acoes button {
      flex: 1 1 auto;
    }
  }
</style>
