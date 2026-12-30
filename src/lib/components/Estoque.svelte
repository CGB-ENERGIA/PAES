<script lang="ts">
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import {
    aComprar,
    BASES,
    basesEmFalta,
    disponivel,
    duracao,
    emEstoque,
    estaEm,
    mediaMensal,
    mesesDaMedia,
    NOME_DO_TIPO,
    nomeDaBase,
    situacaoDe,
    textoDaDuracao,
    textoDaMedia,
    TIPOS_ESTOQUE,
    valorDaCompra,
    vistoDaBase,
    type Base,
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

  type Ordem = "acaba" | "minimo" | "valor" | "consumo" | "nome";
  const salvo = lerEstado("estoque", { situacao: "", tipo: "", base: "", busca: "", ordem: "acaba" as string });
  let situacao = $state(salvo.situacao as Situacao | "");
  let tipo = $state(salvo.tipo as TipoEstoque | "");
  let base = $state<Base | "">((BASES as readonly string[]).includes(salvo.base) ? (salvo.base as Base) : "");
  let busca = $state(salvo.busca);
  let ordem = $state(salvo.ordem as Ordem);

  $effect(() => {
    guardarEstado("estoque", { situacao, tipo, base, busca, ordem });
  });

  const dados = $derived(estoque.dados);
  const posicoes = $derived(dados ? mesesDaMedia(dados.meses, dados.regras.janela) : []);

  // As contas de cada material, feitas uma vez só. Com uma base escolhida, tudo na linha é dela.
  const linhas = $derived(
    (dados?.itens ?? []).flatMap((inteiro) => {
      const item = base ? vistoDaBase(inteiro, base, posicoes) : inteiro;
      if (!item) return [];
      const media = mediaMensal(item, posicoes);
      return {
        item,
        // De onde dá para transferir, em vez de comprar.
        nasOutras: emEstoque(inteiro) - emEstoque(item),
        faltaEm: base || disponivel(inteiro) <= 0 ? [] : basesEmFalta(inteiro, posicoes),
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
    daBusca.filter((l) => (!t || l.item.tipo === t) && (!situacao || estaEm(l.item, situacao))).length;
  const doTipo = $derived(daBusca.filter((l) => !tipo || l.item.tipo === tipo));

  type Linha = (typeof linhas)[number];
  const porNome = (a: Linha, b: Linha) => a.item.descricao.trim().localeCompare(b.item.descricao.trim(), "pt-BR");
  const porConsumo = (a: Linha, b: Linha) => b.media - a.media || porNome(a, b);
  // Quanto do mínimo ainda tem. O que não se compra vai para o fim.
  const parteDoMinimo = (l: Linha) => (l.item.comprar ? 0 : 1e6) + (l.item.minimo > 0 ? Math.max(0, l.tem) / l.item.minimo : 1000);
  const comparar: Record<Ordem, (a: Linha, b: Linha) => number> = {
    // Entre os que já acabaram, primeiro os que se compram e, deles, os de maior consumo.
    acaba: (a, b) => (a.dura ?? 1e9) - (b.dura ?? 1e9) || Number(b.item.comprar) - Number(a.item.comprar) || porConsumo(a, b),
    minimo: (a, b) => parteDoMinimo(a) - parteDoMinimo(b) || porConsumo(a, b),
    valor: (a, b) => valorDaCompra(b.item) - valorDaCompra(a.item) || porNome(a, b),
    consumo: porConsumo,
    nome: porNome,
  };
  const ORDENS: [Ordem, string][] = [
    ["acaba", "Acaba primeiro"],
    ["minimo", "Mais longe do mínimo"],
    ["valor", "Maior valor de compra"],
    ["consumo", "Maior consumo"],
    ["nome", "Nome (A a Z)"],
  ];
  if (!ORDENS.some(([id]) => id === ordem)) ordem = "acaba";
  const visiveis = $derived(doTipo.filter((l) => !situacao || estaEm(l.item, situacao)).sort(comparar[ordem]));

  // ---- Números do topo ----

  // A frase do topo é sempre da empresa toda.
  const paraComprar = $derived((dados?.itens ?? []).filter((item) => aComprar(item) > 0));
  const valorCompra = $derived(paraComprar.reduce((soma, item) => soma + valorDaCompra(item), 0));
  const valorEstoque = $derived((dados?.itens ?? []).reduce((soma, item) => soma + emEstoque(item) * item.preco, 0));

  // O total de cada uma é o que o clique mostra. A largura conta cada material uma vez só, e a nota liga os dois grupos
  // que se cruzam: o que está sem estoque por decisão de não comprar.
  const situacoes = $derived.by(() => {
    const contar = (s: Situacao) => doTipo.filter((l) => estaEm(l.item, s)).length;
    const cruzados = doTipo.filter((l) => l.situacao === "zerado" && !l.item.comprar).length;
    const lista: { id: Situacao; nome: string; nota: string }[] = [
      { id: "zerado", nome: "Sem estoque", nota: cruzados > 0 ? `${numero.format(cruzados)} fora da compra` : "" },
      { id: "abaixo", nome: "Abaixo do mínimo", nota: "" },
      { id: "ok", nome: "No mínimo ou acima", nota: "" },
      { id: "fora", nome: "Não comprar", nota: cruzados > 0 ? `${numero.format(cruzados)} sem estoque` : "" },
    ];
    return lista.map((s) => ({ ...s, total: contar(s.id), peso: doTipo.filter((l) => l.situacao === s.id).length }));
  });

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
    base = "";
    tipo = "";
    situacao = "";
  };
</script>

<section class="estoque">
  <header class="topo-pagina">
    <div>
      <h2>Estoque</h2>
      {#if dados?.noBanco && dados.itens.length > 0}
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
      {#each situacoes as s (s.id)}
        <button
          type="button"
          class="situacao {s.id}"
          style:--peso={s.peso}
          aria-pressed={situacao === s.id}
          onclick={() => (situacao = situacao === s.id ? "" : s.id)}
        >
          <span class="faixa"></span>
          <strong>{numero.format(s.total)}</strong>
          <span class="rotulo-situacao">{s.nome}{#if s.nota}<small>{s.nota}</small>{/if}</span>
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
        <select bind:value={base} aria-label="Base">
          <option value="">Todas as bases</option>
          {#each BASES as b (b)}<option value={b}>Base {nomeDaBase(b)}</option>{/each}
        </select>
        <select bind:value={ordem} aria-label="Ordem">
          {#each ORDENS as [id, nome] (id)}<option value={id}>{nome}</option>{/each}
        </select>
      </div>

      {#if base}
        <p class="nota-base">
          Só o que a base {nomeDaBase(base)} tem ou usa. O mínimo aqui é a parte dela no consumo, e "Outras bases" mostra de onde dá para
          transferir antes de comprar.
        </p>
      {/if}

      <p class="de-quando">
        {#if diaDoSaldo}<span class:velho={saldoVelho}>Saldo do GPM de {formatarData(diaDoSaldo)}, {quando(diaDoSaldo)}</span>{:else}<span class="velho">Nenhum saldo importado</span>{/if}
        {#if ultimaBaixa}<span class:velho={baixasVelhas}>Baixas até {formatarData(ultimaBaixa)}, {quando(ultimaBaixa)}</span>{:else}<span class="velho">Nenhuma baixa importada</span>{/if}
      </p>

      {#if visiveis.length === 0}
        <div class="vazio">
          <p>{dados.itens.length === 0 ? "Nenhum material na lista ainda." : "Nenhum material com esses filtros."}</p>
          {#if dados.itens.length > 0}<button type="button" class="botao-texto" onclick={limpar}>Limpar filtros</button>{/if}
        </div>
      {:else}
        <div class="cabeca grade" aria-hidden="true">
          <span>Material</span>
          <span class="medidor"><span>{base ? `Na base ${nomeDaBase(base)}` : "Em estoque"}</span><span class="legenda"><i></i> mínimo</span></span>
          <span>Dura</span>
          <span class="direita">{base ? "Outras bases" : "Comprar"}</span>
          <span class="direita">{base ? "" : "Valor"}</span>
          <span></span>
        </div>
        <ul>
          {#each visiveis as l (l.item.codigo)}
            <li>
              <button type="button" class="grade" class:nao-comprar={!l.item.comprar} onclick={() => (aberta = { tipo: "ficha", codigo: l.item.codigo })}>
                <span class="nome">
                  {l.item.descricao.trim()}
                  <span class="suave"><span class="codigo">{l.item.codigo}</span> · {NOME_DO_TIPO[l.item.tipo]}</span>
                  {#if l.faltaEm.length > 0}<span class="falta-em">Sem estoque em {l.faltaEm.map(nomeDaBase).join(", ")}</span>{/if}
                </span>
                <span class="medidor">
                  <span class="quanto"><strong>{numero.format(l.tem)}</strong> <span class="suave">· mínimo {numero.format(l.item.minimo)}</span></span>
                  <NivelEstoque item={l.item} />
                </span>
                <span class="dura" class:suave={l.dura === null || l.dura >= 3} title={`Consumo médio de ${textoDaMedia(l.media)} por mês`}>
                  {#if l.dura}<span class="so-celular">Dura</span>{/if} {textoDaDuracao(l.dura)}
                </span>
                <span class="direita comprar">
                  {#if base}<span class="so-celular">Outras bases</span> <strong class:suave={l.nasOutras === 0}>{numero.format(l.nasOutras)}</strong>
                  {:else if l.comprar > 0}<span class="so-celular">Comprar</span> <strong>{numero.format(l.comprar)}</strong>{#if l.item.aCaminho > 0}<span class="caminho">{numero.format(l.item.aCaminho)} a caminho</span>{/if}
                  {:else if l.item.aCaminho > 0}<span class="caminho">{numero.format(l.item.aCaminho)} a caminho</span>
                  {:else if !l.item.comprar}<span class="recusado">Não comprar</span>
                  {:else}<span class="suave traco">—</span>{/if}
                </span>
                <span class="direita valor">{!base && l.comprar > 0 ? moeda.format(valorDaCompra(l.item)) : ""}</span>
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
    min-width: 192px;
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

  .rotulo-situacao {
    color: var(--tinta-suave);
    font-weight: 500;
  }

  .rotulo-situacao small {
    display: block;
    font-size: 0.88rem;
    font-weight: 400;
  }

  .situacao[aria-pressed="true"] > .rotulo-situacao {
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
    opacity: 0.8;
  }

  [aria-pressed="true"] > .conta {
    opacity: 1;
  }

  .de-quando {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 22px;
    padding: 12px 16px 14px;
    color: var(--tinta-suave);
    font-size: 0.92rem;
  }

  .nota-base {
    max-width: 75ch;
    padding: 12px 16px 0;
  }

  .velho {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  .grade {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 290px 130px 100px 130px 18px;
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

  /* Fora da compra: a linha inteira em vermelho, para a decisão aparecer em qualquer filtro */
  li .nao-comprar {
    --fundo-do-nivel: var(--falta-suave);
    background: var(--falta-suave);
  }

  li .nao-comprar:hover {
    background: color-mix(in srgb, var(--falta) 14%, var(--falta-suave));
  }

  .recusado {
    color: var(--falta-texto);
    font-weight: 600;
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

  .falta-em {
    display: block;
    margin-top: 2px;
    color: var(--atencao-texto);
    font-weight: 500;
    font-size: 0.88rem;
  }

  /* No cabeçalho, o traço da barra com o nome dele */
  .legenda {
    display: flex;
    align-items: center;
    padding-left: calc(100% / 1.5 - 1px);
    gap: 6px;
    font-weight: 400;
  }

  .legenda i {
    flex: none;
    width: 2px;
    height: 14px;
    background: var(--tinta);
  }

  .medidor {
    display: grid;
    grid-template-columns: 146px minmax(0, 1fr);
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

  .caminho {
    display: block;
    color: var(--ok-texto);
    font-size: 0.92rem;
    font-weight: 500;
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
      grid-template-columns: minmax(0, 1fr) 250px 120px 90px 110px 18px;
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
      min-height: 44px;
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
