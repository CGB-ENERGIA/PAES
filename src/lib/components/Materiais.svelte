<script lang="ts">
  import { tick } from "svelte";
  import materiaisJson from "../data/materiais.json";
  import { api } from "../api";
  import type { DadosItem, Grupo, ItemCatalogo, Materiais, MateriaisCatalogo } from "../tipos";
  import { moeda, normalizarTexto, numero } from "../format";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";
  import { guardarEstado, lerEstado } from "../estado";
  import FichaMaterial from "./FichaMaterial.svelte";
  import SinalPrioridade from "./SinalPrioridade.svelte";

  interface Props {
    ativo: boolean;
  }

  let { ativo }: Props = $props();

  // À esquerda os tipos de equipe, à direita os materiais do escolhido. Tocar num material abre a ficha dele, que
  // mostra em que tipos ele é usado e, para quem administra, edita tudo num lugar só.

  // A lista começa com a do arquivo do código e passa para a do banco assim que ela chega. Assim a tela abre na hora,
  // e também funciona sem conexão (a resposta da API fica guardada no celular e no navegador).
  const arquivo = materiaisJson as Materiais;
  let catalogo = $state.raw<MateriaisCatalogo>({
    tipos: arquivo.tipos,
    itens: arquivo.itens.map((item) => ({ ...item, ativo: true, prioridade: false })),
    versao: "",
    noBanco: true,
  });
  let carregou = $state(false);

  // Além dos tipos de equipe: o catálogo inteiro e os itens desativados (só para quem administra).
  const TODOS = "todos";
  const PRIORIDADE = "prioridade";
  const DESATIVADOS = "desativados";

  type FiltroGrupo = "" | Grupo;
  type Ordem = "nome" | "preco" | "quantidade" | "tempo";

  const salvo = lerEstado("materiais", {
    vista: "",
    filtroGrupo: "" as FiltroGrupo,
    busca: "",
    ordem: "nome" as Ordem,
  });

  // Vazio = nada escolhido: no computador abre o catálogo inteiro, no celular mostra a lista de tipos.
  let escolhida = $state(salvo.vista);
  let filtroGrupo = $state<FiltroGrupo>(salvo.filtroGrupo);
  let busca = $state(salvo.busca);
  let ordem = $state<Ordem>(salvo.ordem);
  // Dentro de um tipo: os materiais que ele ainda não usa, para adicionar.
  let adicionando = $state(false);

  $effect(() => {
    guardarEstado("materiais", { vista: escolhida, filtroGrupo, busca, ordem });
  });

  async function carregar() {
    try {
      catalogo = await api.materiais();
      carregou = true;
    } catch {
      // Sem conexão ou sem resposta: continua com a lista que já está na tela.
    }
  }

  $effect(() => {
    if (ativo) void carregar();
  });

  const edicaoDisponivel = $derived(podeEditar() && catalogo.noBanco);

  // ---- Textos ----

  const inteiro = (valor: number) => numero.format(valor);
  const plural = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;
  const quantidadeEm = (item: ItemCatalogo, tipoId: string) => item.quantidades[tipoId] ?? 0;
  const tiposDe = (item: ItemCatalogo) => catalogo.tipos.filter((tipo) => quantidadeEm(item, tipo.id) > 0);

  // ---- Tipos ----

  const larguraDupla = matchMedia("(min-width: 1000px)");
  let ladoALado = $state(larguraDupla.matches);
  $effect(() => {
    const mudou = () => (ladoALado = larguraDupla.matches);
    larguraDupla.addEventListener("change", mudou);
    return () => larguraDupla.removeEventListener("change", mudou);
  });

  // Uma vista guardada que não existe mais (tipo removido, ou desativados para quem só consulta) é descartada.
  const vistaValida = $derived(
    escolhida === TODOS || escolhida === PRIORIDADE || (escolhida === DESATIVADOS && podeEditar()) || catalogo.tipos.some((tipo) => tipo.id === escolhida),
  );
  const vista = $derived(vistaValida ? escolhida : ladoALado ? TODOS : "");
  const tipo = $derived(catalogo.tipos.find((t) => t.id === vista) ?? null);
  const mostrarTipos = $derived(ladoALado || vista === "");

  const ativos = $derived(catalogo.itens.filter((item) => item.ativo));
  const prioritarios = $derived(ativos.filter((item) => item.prioridade));
  const desativados = $derived(catalogo.itens.filter((item) => !item.ativo));

  const contas = $derived(
    catalogo.tipos.map((t) => {
      const doTipo = ativos.filter((item) => quantidadeEm(item, t.id) > 0);
      const epi = doTipo.filter((item) => item.grupo === "EPI").length;
      return { ...t, epi, epc: doTipo.length - epi };
    }),
  );

  let rolagemDosTipos = 0;
  let tituloLista: HTMLElement | undefined = $state();
  let painelLista: HTMLElement | undefined = $state();

  async function abrirVista(nova: string) {
    if (!ladoALado) rolagemDosTipos = window.scrollY;
    escolhida = nova;
    adicionando = false;
    await tick();
    tituloLista?.focus({ preventScroll: true });
    if (!ladoALado) window.scrollTo(0, 0);
    // No computador só rola se o começo da lista tiver ficado escondido atrás do cabeçalho.
    else if (painelLista && painelLista.getBoundingClientRect().top < 64) painelLista.scrollIntoView();
  }

  async function voltarParaTipos() {
    escolhida = "";
    adicionando = false;
    await tick();
    window.scrollTo(0, rolagemDosTipos);
  }

  // ---- Lista ----

  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));
  const combina = (item: ItemCatalogo) => {
    const texto = normalizarTexto(item.descricao);
    return palavras.every((palavra) => texto.includes(palavra));
  };

  // Tudo o que a vista aberta tem, antes da busca e do filtro de grupo.
  const daVista = $derived.by(() => {
    if (vista === DESATIVADOS) return desativados;
    if (vista === PRIORIDADE) return prioritarios;
    if (!tipo) return ativos;
    const id = tipo.id;
    return ativos.filter((item) => quantidadeEm(item, id) > 0 !== adicionando);
  });

  const encontrados = $derived(daVista.filter(combina));
  const contarGrupo = (g: FiltroGrupo) => (g ? encontrados.filter((item) => item.grupo === g).length : encontrados.length);

  const blocos = $derived.by(() => {
    const porNome = (a: ItemCatalogo, b: ItemCatalogo) => a.descricao.localeCompare(b.descricao, "pt-BR");
    const quanto = (item: ItemCatalogo) => (tipo && !adicionando ? quantidadeEm(item, tipo.id) : tiposDe(item).length);
    const comparar: Record<Ordem, (a: ItemCatalogo, b: ItemCatalogo) => number> = {
      nome: porNome,
      preco: (a, b) => b.preco - a.preco || porNome(a, b),
      quantidade: (a, b) => quanto(b) - quanto(a) || porNome(a, b),
      tempo: (a, b) => a.tempoUtil - b.tempoUtil || porNome(a, b),
    };
    return (["EPI", "EPC"] as const)
      .filter((g) => !filtroGrupo || filtroGrupo === g)
      .map((g) => ({ grupo: g, itens: encontrados.filter((item) => item.grupo === g).sort(comparar[ordem]) }))
      .filter((bloco) => bloco.itens.length > 0);
  });

  const total = $derived(blocos.reduce((soma, bloco) => soma + bloco.itens.length, 0));

  // Quanto custa equipar, pelo preço do catálogo: o EPI é por colaborador e o EPC, por equipe.
  const custo = $derived.by(() => {
    if (!tipo) return null;
    const id = tipo.id;
    const soma = (g: Grupo) =>
      ativos.reduce((valor, item) => valor + (item.grupo === g ? item.preco * quantidadeEm(item, id) : 0), 0);
    return { epi: soma("EPI"), epc: soma("EPC") };
  });

  // A busca não achou neste tipo, mas o material existe no catálogo.
  const emOutros = $derived(tipo && total === 0 && palavras.length > 0 ? ativos.filter(combina).length : 0);

  const titulo = $derived(tipo ? tipo.nome : vista === DESATIVADOS ? "Desativados" : vista === PRIORIDADE ? "Prioridade" : "Todos os materiais");

  // ---- Ficha e edição ----

  let ficha = $state.raw<{ item: ItemCatalogo | null } | null>(null);

  // A última alteração pode ser desfeita por 15 segundos.
  let ultimaAcao = $state.raw<{ texto: string; desfazer: () => Promise<void> } | null>(null);
  let relogio: ReturnType<typeof setTimeout> | undefined;
  let ocupado = $state(false);

  function avisarComDesfazer(texto: string, desfazer: () => Promise<void>) {
    clearTimeout(relogio);
    ultimaAcao = { texto, desfazer };
    relogio = setTimeout(() => (ultimaAcao = null), 15_000);
  }

  function trocarNaLista(novo: ItemCatalogo) {
    const existe = catalogo.itens.some((item) => item.id === novo.id);
    catalogo = {
      ...catalogo,
      itens: existe ? catalogo.itens.map((item) => (item.id === novo.id ? novo : item)) : [...catalogo.itens, novo],
    };
  }

  // Todos os campos do item, com todos os tipos: é o que a API espera a cada gravação.
  const dadosDe = (item: ItemCatalogo, quantidades: Record<string, number> = {}): DadosItem => ({
    grupo: item.grupo,
    descricao: item.descricao,
    tempoUtil: item.tempoUtil,
    preco: item.preco,
    prioridade: item.prioridade,
    quantidades: Object.fromEntries(catalogo.tipos.map((t) => [t.id, quantidades[t.id] ?? quantidadeEm(item, t.id)])),
  });

  // Volta o item ao que era antes da alteração.
  const voltarPara = (item: ItemCatalogo) => async () => {
    trocarNaLista(await api.atualizarItem(item.id, { ...dadosDe(item), ativo: item.ativo }));
  };

  async function salvarFicha(dados: DadosItem) {
    const item = ficha?.item ?? null;
    if (item) {
      trocarNaLista(await api.atualizarItem(item.id, dados));
      const texto = `"${dados.descricao}" ${item.ativo ? "salvo" : "reativado"}`;
      // A API não grava um item sem nenhum tipo, então não dá para voltar a esse ponto.
      if (tiposDe(item).length > 0) avisarComDesfazer(texto, voltarPara(item));
      else mostrarAviso("ok", `${texto}.`);
    } else {
      trocarNaLista(await api.criarItem(dados));
      mostrarAviso("ok", `"${dados.descricao}" criado.`);
    }
    ficha = null;
  }

  // Sai só do tipo aberto; os outros continuam com ele.
  async function retirarDoTipo() {
    const item = ficha?.item;
    if (!item || !tipo) return;
    trocarNaLista(await api.atualizarItem(item.id, dadosDe(item, { [tipo.id]: 0 })));
    avisarComDesfazer(`"${item.descricao}" saiu de ${tipo.nome}`, voltarPara(item));
    ficha = null;
  }

  // Sai das listas e das próximas blitz de todos os tipos, e continua no histórico e nas pendências.
  async function desativar() {
    const item = ficha?.item;
    if (!item) return;
    trocarNaLista(await api.removerItem(item.id));
    avisarComDesfazer(`"${item.descricao}" desativado em todos os tipos`, async () => trocarNaLista(await api.restaurarItem(item.id)));
    ficha = null;
  }

  async function executar(acao: () => Promise<void>) {
    if (ocupado) return;
    ocupado = true;
    try {
      await acao();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível salvar o material.");
    } finally {
      ocupado = false;
    }
  }

  const adicionar = (item: ItemCatalogo) =>
    executar(async () => {
      if (!tipo) return;
      trocarNaLista(await api.atualizarItem(item.id, dadosDe(item, { [tipo.id]: 1 })));
      avisarComDesfazer(`"${item.descricao}" entrou em ${tipo.nome}, com 1 unidade`, voltarPara(item));
    });

  const desfazer = () =>
    executar(async () => {
      const acao = ultimaAcao;
      if (!acao) return;
      await acao.desfazer();
      clearTimeout(relogio);
      ultimaAcao = null;
      mostrarAviso("ok", "Alteração desfeita.");
    });
</script>

{#snippet seta(direcao: "avancar" | "voltar")}
  <svg class="icone" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={direcao === "avancar" ? "M7.5 4.5 13 10l-5.5 5.5" : "M12.5 4.5 7 10l5.5 5.5"} />
  </svg>
{/snippet}

{#snippet opcaoDeVista(id: string, nome: string, detalhe: string)}
  <li>
    <button type="button" class="opcao" aria-current={ladoALado && vista === id ? "true" : undefined} onclick={() => abrirVista(id)}>
      <span class="opcao-nome">{nome}</span>
      <span class="opcao-conta">{detalhe}</span>
      <span class="opcao-seta">{@render seta("avancar")}</span>
    </button>
  </li>
{/snippet}

<section class="materiais">
  {#if mostrarTipos}
    <header class="topo-pagina">
      <div>
        <h2>Materiais</h2>
        <p>
          <strong>{plural(ativos.length, "material", "materiais")}</strong> de segurança, com o que cada um dos
          {inteiro(catalogo.tipos.length)} tipos de equipe precisa ter
        </p>
      </div>
      {#if podeEditar()}
        <button type="button" class="botao" disabled={!edicaoDisponivel} onclick={() => (ficha = { item: null })}>Novo material</button>
      {/if}
    </header>
  {/if}

  {#if podeEditar() && carregou && !catalogo.noBanco}
    <p class="mensagem mensagem-erro" role="alert">
      A edição do catálogo ainda não está ativa no banco. Rode a migração 20261108100000_catalogo_materiais.sql no
      Supabase. Enquanto isso, a lista vem do arquivo e não pode ser alterada.
    </p>
  {/if}

  <div class="paineis">
    {#if mostrarTipos}
      <nav class="tipos cartao" aria-label="Tipos de equipe">
        <ul>
          {@render opcaoDeVista(TODOS, "Todos os materiais", inteiro(ativos.length))}
          {@render opcaoDeVista(PRIORIDADE, "Prioridade", inteiro(prioritarios.length))}
        </ul>
        <h3>Por tipo de equipe</h3>
        <ul>
          {#each contas as t (t.id)}
            {@render opcaoDeVista(t.id, t.nome, `${inteiro(t.epi)} EPI, ${inteiro(t.epc)} EPC`)}
          {/each}
        </ul>
        {#if podeEditar() && desativados.length > 0}
          <ul class="fora">
            {@render opcaoDeVista(DESATIVADOS, "Desativados", inteiro(desativados.length))}
          </ul>
        {/if}
      </nav>
    {/if}

    {#if vista !== ""}
      <section class="lista cartao" bind:this={painelLista} aria-labelledby="titulo-materiais-lista">
        {#if !ladoALado}
          <button type="button" class="botao-texto voltar" onclick={voltarParaTipos}>{@render seta("voltar")} Tipos de equipe</button>
        {/if}

        <header class="lista-topo">
          <div>
            <h3 id="titulo-materiais-lista" bind:this={tituloLista} tabindex="-1">{titulo}</h3>
            {#if custo}
              <dl>
                {#if custo.epi > 0}
                  <div>
                    <dt>EPI de cada colaborador</dt>
                    <dd>{moeda.format(custo.epi)}</dd>
                  </div>
                {/if}
                {#if custo.epc > 0}
                  <div>
                    <dt>EPC da equipe</dt>
                    <dd>{moeda.format(custo.epc)}</dd>
                  </div>
                {/if}
              </dl>
            {:else}
              <p>
                {vista === DESATIVADOS
                  ? "Fora das listas e do app de campo. Abra um para reativar."
                  : vista === PRIORIDADE
                    ? `De altíssima importância: se faltar ou precisar de troca, a pendência fica em alerta, no topo.${edicaoDisponivel ? " Para incluir outro, abra a ficha dele." : ""}`
                  : "O catálogo inteiro. Abra um material para ver que tipos de equipe usam."}
              </p>
            {/if}
          </div>
          {#if tipo && edicaoDisponivel}
            <button type="button" class="botao-secundario" onclick={() => (adicionando = !adicionando)}>
              {adicionando ? "Concluir" : "Adicionar materiais"}
            </button>
          {/if}
        </header>

        <div class="ferramentas" role="search">
          <input type="search" bind:value={busca} placeholder={adicionando ? "Buscar o que adicionar" : "Buscar material"} aria-label="Buscar material" />
          <div class="alternador" role="group" aria-label="Grupo">
            {#each [["", "Todos"], ["EPI", "EPI"], ["EPC", "EPC"]] as const as [valor, rotulo] (valor)}
              <button type="button" aria-pressed={filtroGrupo === valor} onclick={() => (filtroGrupo = valor)}>
                {rotulo} <span class="conta">{inteiro(contarGrupo(valor))}</span>
              </button>
            {/each}
          </div>
          <select bind:value={ordem} aria-label="Ordem">
            <option value="nome">Nome (A a Z)</option>
            <option value="preco">Maior preço</option>
            <option value="quantidade">{tipo && !adicionando ? "Maior quantidade" : "Mais tipos usam"}</option>
            <option value="tempo">Menor tempo útil</option>
          </select>
        </div>

        {#if adicionando && tipo}
          <p class="nota">O que {tipo.nome} ainda não usa. Cada material entra com 1 unidade e já vale para as próximas blitzes.</p>
        {/if}

        {#if total === 0}
          <div class="vazio">
            <p>
              {#if palavras.length > 0}
                Nenhum material com "{busca.trim()}"{filtroGrupo ? ` em ${filtroGrupo}` : ""}{tipo ? (adicionando ? " para adicionar" : ` em ${tipo.nome}`) : ""}.
              {:else if adicionando}
                {tipo?.nome} já usa todos os materiais{filtroGrupo ? ` de ${filtroGrupo}` : ""}.
              {:else}
                Nenhum material aqui{filtroGrupo ? ` em ${filtroGrupo}` : ""}.
              {/if}
            </p>
            {#if emOutros > 0 && !adicionando}
              <button type="button" class="botao-secundario" onclick={() => ((filtroGrupo = ""), abrirVista(TODOS))}>
                Ver {plural(emOutros, "resultado", "resultados")} no catálogo inteiro
              </button>
            {/if}
            {#if palavras.length > 0 || filtroGrupo}
              <button type="button" class="botao-texto" onclick={() => ((busca = ""), (filtroGrupo = ""))}>Limpar busca</button>
            {/if}
          </div>
        {/if}

        {#each blocos as bloco (bloco.grupo)}
          <section aria-label={bloco.grupo}>
            <div class="cabeca linha-grade" class:com-botao={adicionando}>
              <h4>{bloco.grupo} <span class="conta">{inteiro(bloco.itens.length)}</span></h4>
              <span class="col-tempo">Tempo útil</span>
              <span class="col-preco">Preço</span>
              <span class="col-quanto">
                {#if adicionando}<span class="sr-only">Adicionar</span>
                {:else if tipo}{bloco.grupo === "EPI" ? "Por pessoa" : "Por equipe"}
                {:else}{vista === DESATIVADOS ? "Era usado em" : "Usado em"}{/if}
              </span>
            </div>
            <ul>
              {#each bloco.itens as item (item.id)}
                {@const usos = tiposDe(item).length}
                <li class="item">
                  <button type="button" class="linha-grade" class:com-botao={adicionando} onclick={() => (ficha = { item })}>
                    <span class="nome">{#if item.prioridade}<SinalPrioridade parado />{/if}{item.descricao}</span>
                    <span class="col-tempo">{plural(item.tempoUtil, "mês", "meses")}</span>
                    <span class="col-preco">{moeda.format(item.preco)}</span>
                    {#if tipo && !adicionando}
                      <strong class="col-quanto">{inteiro(quantidadeEm(item, tipo.id))}</strong>
                    {:else if !adicionando}
                      <span class="col-quanto" class:sem-uso={usos === 0 && item.ativo}>{usos === 0 ? "Nenhum tipo" : plural(usos, "tipo", "tipos")}</span>
                    {/if}
                    {#if !adicionando}<span class="seta">{@render seta("avancar")}</span>{/if}
                  </button>
                  {#if adicionando}
                    <button type="button" class="botao-secundario por" disabled={ocupado} aria-label={`Adicionar ${item.descricao}`} onclick={() => adicionar(item)}>
                      Adicionar
                    </button>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
        {/each}

        {#if ultimaAcao}
          <div class="barra" role="status">
            <p>{ultimaAcao.texto}</p>
            <button type="button" class="botao-secundario" disabled={ocupado} onclick={desfazer}>Desfazer</button>
          </div>
        {/if}
      </section>
    {/if}
  </div>
</section>

{#if ficha}
  {#key ficha}
    <FichaMaterial
      item={ficha.item}
      tipos={catalogo.tipos}
      tipoAberto={tipo}
      grupoInicial={filtroGrupo || "EPC"}
      editavel={edicaoDisponivel}
      salvar={salvarFicha}
      retirar={retirarDoTipo}
      {desativar}
      fechar={() => (ficha = null)}
    />
  {/key}
{/if}

<style>
  .materiais {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .materiais :where(ul, p, dl, dd) {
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

  .icone {
    display: block;
    flex: none;
    width: 18px;
    height: 18px;
  }

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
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
  }

  .topo-pagina strong {
    color: var(--tinta);
    font-weight: 600;
  }

  .paineis {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 18px;
  }

  /* ---------- Tipos de equipe ---------- */
  .tipos h3 {
    padding: 14px 16px 6px;
    border-top: 1px solid var(--borda);
    color: var(--tinta-suave);
    font-family: var(--fonte-texto);
    font-size: 0.9rem;
    font-weight: 600;
    letter-spacing: 0;
  }

  .tipos .fora {
    border-top: 1px solid var(--borda);
  }

  .opcao {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 18px;
    align-items: center;
    gap: 2px 10px;
    width: 100%;
    min-height: 46px;
    padding: 8px 10px 8px 16px;
    background: none;
    border: 0;
    text-align: left;
    transition: background-color 160ms ease;
  }

  .opcao:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  .opcao:focus-visible,
  .item > button:first-child:focus-visible {
    outline-offset: -3px;
  }

  .opcao[aria-current="true"] {
    background: var(--primaria-suave);
  }

  .opcao-nome {
    font-weight: 600;
    line-height: 1.3;
  }

  .opcao-conta {
    color: var(--tinta-suave);
    font-size: 0.86rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .opcao-seta {
    color: var(--tinta-suave);
  }

  .opcao[aria-current="true"] .opcao-seta {
    color: var(--primaria-texto);
  }

  /* ---------- Lista ---------- */
  .lista {
    scroll-margin-top: calc(var(--altura-topo) + 16px);
  }

  .voltar {
    min-height: 44px;
    margin: 8px 8px 0;
  }

  .lista-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 20px;
    padding: 18px 20px 14px;
  }

  .voltar + .lista-topo {
    padding-top: 6px;
  }

  .lista-topo h3 {
    font-size: 1.5rem;
    line-height: 1.2;
  }

  .lista-topo h3:focus {
    outline: none;
  }

  .lista-topo p {
    margin-top: 4px;
    color: var(--tinta-suave);
  }

  .lista-topo dl {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 28px;
    margin-top: 6px;
  }

  .lista-topo dl div {
    display: flex;
    gap: 8px;
  }

  .lista-topo dt {
    color: var(--tinta-suave);
  }

  .lista-topo dd {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .lista-topo button {
    min-height: 44px;
  }

  .ferramentas {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 10px 20px 12px;
    background: var(--superficie-elevada);
  }

  .ferramentas input {
    flex: 1 1 240px;
  }

  .ferramentas input,
  .ferramentas select {
    height: 44px;
  }

  .nota {
    padding: 2px 20px 14px;
    color: var(--tinta-suave);
  }

  .vazio {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 24px 20px;
    border-top: 1px solid var(--borda);
    color: var(--tinta-suave);
  }

  .vazio p {
    flex: 1 1 100%;
  }

  .linha-grade {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 90px 110px 100px 18px;
    align-items: center;
    gap: 4px 16px;
    width: 100%;
    padding: 11px 14px 11px 20px;
    font-variant-numeric: tabular-nums;
  }

  .linha-grade.com-botao {
    grid-template-columns: minmax(0, 1fr) 90px 110px;
  }

  .col-tempo,
  .col-preco,
  .col-quanto {
    text-align: right;
  }

  .cabeca {
    min-height: 44px;
    padding-block: 6px;
    background: var(--superficie);
    border-block: 1px solid var(--borda);
    color: var(--tinta-suave);
    font-size: 0.88rem;
  }

  /* Adicionando, a última coluna do cabeçalho fica por cima do botão de cada linha */
  .cabeca.com-botao {
    grid-template-columns: minmax(0, 1fr) 90px 110px 102px;
  }

  .cabeca h4 {
    margin: 0;
    color: var(--tinta);
    font-size: 1.1rem;
    letter-spacing: 0.02em;
  }

  .item {
    display: flex;
    align-items: center;
  }

  .item + :global(.item) {
    border-top: 1px solid var(--borda);
  }

  .item .linha-grade {
    min-height: 50px;
    background: none;
    border: 0;
    color: var(--tinta-suave);
    text-align: left;
    transition: background-color 160ms ease;
  }

  .item .linha-grade:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  .nome {
    color: var(--tinta);
    font-weight: 500;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .nome :global(svg) {
    width: 18px;
    height: 18px;
    margin-right: 8px;
    vertical-align: -3px;
  }

  .item strong.col-quanto {
    color: var(--tinta);
    font-size: 1.1rem;
    font-weight: 600;
  }

  .sem-uso {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  .por {
    flex: none;
    width: 104px;
    min-height: 44px;
    margin-right: 14px;
  }

  .barra {
    position: sticky;
    bottom: 12px;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin: 12px;
    padding: 10px 10px 10px 16px;
    background: var(--superficie);
    border: 1px solid var(--borda-forte);
    border-radius: var(--raio);
    box-shadow: var(--sombra-envio);
  }

  .barra p {
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .barra button {
    flex: none;
    min-height: 44px;
  }

  @media (min-width: 1000px) {
    .paineis {
      grid-template-columns: 350px minmax(0, 1fr);
    }

    .tipos {
      position: sticky;
      top: calc(var(--altura-topo) + 16px);
      max-height: calc(100dvh - var(--altura-topo) - 32px);
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }

    /* A busca acompanha a rolagem: a lista passa de cem materiais */
    .ferramentas {
      position: sticky;
      top: var(--altura-topo);
      z-index: 3;
    }
  }

  @media (max-width: 640px) {
    .topo-pagina h2 {
      font-size: 1.8rem;
    }

    .topo-pagina .botao,
    .lista-topo .botao-secundario {
      flex: 1 1 100%;
    }

    .opcao {
      min-height: 52px;
    }

    .lista-topo,
    .ferramentas,
    .nota,
    .vazio {
      padding-inline: 16px;
    }

    .ferramentas .alternador {
      flex: 1 1 auto;
    }

    .ferramentas .alternador button {
      flex: 1;
      min-height: 44px;
      padding: 0 8px;
    }

    .ferramentas input {
      flex-basis: 100%;
    }

    .ferramentas select {
      flex: 1 1 130px;
    }

    /* Tempo útil e preço descem para baixo do nome */
    .linha-grade,
    .linha-grade.com-botao {
      grid-template-columns: auto minmax(0, 1fr) auto 18px;
      gap: 2px 12px;
      padding-inline: 16px 10px;
    }

    .item .nome {
      grid-column: 1 / 3;
    }

    .item .col-tempo,
    .item .col-preco {
      grid-row: 2;
      font-size: 0.9rem;
      text-align: left;
    }

    .item .col-quanto {
      grid-column: 3;
      grid-row: 1 / 3;
    }

    .item .seta {
      grid-column: 4;
      grid-row: 1 / 3;
    }

    .cabeca h4 {
      grid-column: 1 / 3;
    }

    .cabeca .col-tempo,
    .cabeca .col-preco {
      display: none;
    }

    .por {
      width: auto;
      margin-right: 12px;
    }

    /* A barra de abas do app fica no rodapé: esta para logo acima */
    .barra {
      bottom: calc(70px + env(safe-area-inset-bottom));
    }
  }
</style>
