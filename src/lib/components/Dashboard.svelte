<script lang="ts">
  import materiaisJson from "../data/materiais.json";
  import { api } from "../api";
  import { ROTULO_ESCOPO } from "../compartilhado";
  import type { Dashboard, Materiais, RankingEquipe } from "../tipos";
  import { formatarMes, formatarData, formatarPercentual, mesHoje, normalizarTexto, numero } from "../format";
  import { barra, cascata, numeroAnimado } from "../actions/animar";
  import { guardarEstado, lerEstado } from "../estado";
  import Carregando from "./Carregando.svelte";
  import SeletorMes from "./SeletorMes.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";

  interface Props {
    ativo: boolean;
    // Abre a aba Controle, para quem quer ver as pendências em aberto.
    abrirControle?: () => void;
  }

  let { ativo, abrirControle }: Props = $props();

  const materiais = materiaisJson as Materiais;

  // Situação da equipe pela última blitz e pelo que já foi resolvido no Controle.
  type FiltroSituacaoEquipe = "todas" | "abertas" | "regularizadas" | "ok";

  // Mês, filtros e tabela expandida voltam como o usuário deixou ao recarregar a página.
  const salvo = lerEstado("dashboard", {
    mes: mesHoje(),
    filtroProcesso: null as string | null,
    filtroSituacao: "todas" as FiltroSituacaoEquipe,
    busca: "",
    mostrarTodas: false,
  });

  let mes = $state(salvo.mes);
  let dados = $state<Dashboard | null>(null);
  let erro = $state<string | null>(null);
  let carregando = $state(false);

  // Filtros da página: o processo vale para a tabela e para a lista de equipes sem blitz.
  // Nulo mostra todos; texto vazio é "Sem processo".
  let filtroProcesso = $state<string | null>(salvo.filtroProcesso);
  let filtroSituacao = $state<FiltroSituacaoEquipe>(salvo.filtroSituacao);
  let busca = $state(salvo.busca);

  $effect(() => {
    guardarEstado("dashboard", { mes, filtroProcesso, filtroSituacao, busca, mostrarTodas });
  });

  const maxBlitzes = $derived(Math.max(1, ...(dados?.participantes.map((equipe) => equipe.blitzes) ?? [])));
  const maxPendencias = $derived(Math.max(1, ...(dados?.itensPendentes.map((item) => item.total) ?? [])));
  const termoBusca = $derived(normalizarTexto(busca).trim());

  $effect(() => {
    const mesSelecionado = mes;
    if (ativo) carregar(mesSelecionado);
  });

  // Mês cujos números estão na tela. Ao mudar de mês os números anteriores saem e entra a tela de carregamento.
  let mesCarregado: string | null = null;

  async function carregar(mesSelecionado: string) {
    if (mesCarregado !== mesSelecionado) dados = null;
    carregando = true;
    erro = null;
    try {
      const resultado = await api.dashboard(mesSelecionado);
      if (mesSelecionado === mes) {
        dados = resultado;
        mesCarregado = mesSelecionado;
      }
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível carregar o dashboard.";
    } finally {
      carregando = false;
    }
  }

  function nomeTipo(id: string | null): string {
    if (!id) return "Sem tipo";
    return materiais.tipos.find((tipo) => tipo.id === id)?.nome ?? id;
  }

  // Agrupa as equipes pelo processo (GSTC, GOMAN, GERE...). Equipes sem processo ficam à parte.
  function agruparPorProcesso(equipes: RankingEquipe[]): { rotulo: string; equipes: RankingEquipe[] }[] {
    const grupos = new Map<string, RankingEquipe[]>();
    for (const equipe of equipes) {
      const rotulo = equipe.processo ?? "Sem processo";
      grupos.set(rotulo, [...(grupos.get(rotulo) ?? []), equipe]);
    }
    return [...grupos]
      .map(([rotulo, lista]) => ({ rotulo, equipes: lista }))
      .sort((a, b) => a.rotulo.localeCompare(b.rotulo));
  }

  function percentualDe(valor: number, maximo: number): number {
    return maximo > 0 ? (valor / maximo) * 100 : 0;
  }

  const inteiro = (valor: number) => numero.format(Math.round(valor));

  // Quantas equipes de cada processo já tiveram blitz no mês.
  interface Cobertura {
    chave: string;
    rotulo: string;
    total: number;
    participaram: number;
  }

  const cobertura = $derived.by((): Cobertura[] => {
    if (!dados) return [];
    const mapa = new Map<string, Cobertura>();
    const contar = (equipe: RankingEquipe, participou: boolean) => {
      const chave = equipe.processo ?? "";
      const item = mapa.get(chave) ?? { chave, rotulo: equipe.processo ?? "Sem processo", total: 0, participaram: 0 };
      item.total += 1;
      if (participou) item.participaram += 1;
      mapa.set(chave, item);
    };
    for (const equipe of dados.participantes) contar(equipe, true);
    for (const equipe of dados.naoParticipantes) contar(equipe, false);
    return [...mapa.values()].sort(
      (a, b) => Number(a.chave === "") - Number(b.chave === "") || a.rotulo.localeCompare(b.rotulo),
    );
  });

  const coberturaGeral = $derived(dados ? percentualDe(dados.equipesParticipantes, dados.equipesTotais) : 0);

  const passaFiltro = (equipe: RankingEquipe) => filtroProcesso === null || (equipe.processo ?? "") === filtroProcesso;

  // A tabela mostra as primeiras equipes; o resto abre sob demanda para a página não ficar longa.
  const LINHAS_INICIAIS = 10;
  let mostrarTodas = $state(salvo.mostrarTodas);

  // Equipe com Troca ou Faltante na última blitz: "regularizada" quando o Controle não tem mais nada em aberto dela.
  // Sem o controle ativo (contagem nula) não dá para saber, e ela segue como em aberto.
  function situacaoDa(equipe: RankingEquipe): "ok" | "abertas" | "regularizadas" | "sem-dados" {
    if (equipe.conforme === true) return "ok";
    if (equipe.conforme === null) return "sem-dados";
    return equipe.pendenciasAbertas === 0 ? "regularizadas" : "abertas";
  }

  const doProcesso = $derived((dados?.participantes ?? []).filter(passaFiltro));
  const contagemSituacao = $derived({
    abertas: doProcesso.filter((equipe) => situacaoDa(equipe) === "abertas").length,
    regularizadas: doProcesso.filter((equipe) => situacaoDa(equipe) === "regularizadas").length,
    ok: doProcesso.filter((equipe) => situacaoDa(equipe) === "ok").length,
  });
  const regularizadasNoMes = $derived(
    (dados?.participantes ?? []).filter((equipe) => situacaoDa(equipe) === "regularizadas").length,
  );
  const participantesFiltrados = $derived(
    doProcesso.filter((equipe) => filtroSituacao === "todas" || situacaoDa(equipe) === filtroSituacao),
  );
  const participantesVisiveis = $derived(
    mostrarTodas ? participantesFiltrados : participantesFiltrados.slice(0, LINHAS_INICIAIS),
  );
  const naoParticipantesVisiveis = $derived(
    (dados?.naoParticipantes ?? []).filter(
      (equipe) =>
        passaFiltro(equipe) &&
        (termoBusca === "" || normalizarTexto(`${equipe.prefixo} ${equipe.base ?? ""}`).includes(termoBusca)),
    ),
  );

  function alternarProcesso(chave: string) {
    filtroProcesso = filtroProcesso === chave ? null : chave;
  }

  // O ranking de itens mostra os primeiros; o resto abre sob demanda.
  const ITENS_INICIAIS = 8;
  let mostrarTodosItens = $state(false);
  const itensVisiveis = $derived(
    mostrarTodosItens ? (dados?.itensPendentes ?? []) : (dados?.itensPendentes ?? []).slice(0, ITENS_INICIAIS),
  );

  // Cobertura total, no mesmo desenho dos processos: "Todos" é o primeiro filtro.
  const totalEquipes = $derived((dados?.participantes.length ?? 0) + (dados?.naoParticipantes.length ?? 0));

  const rotuloFiltro = $derived(
    filtroProcesso === null ? "" : filtroProcesso === "" ? "Sem processo" : filtroProcesso,
  );
</script>

{#snippet icone(nome: "blitz" | "equipes" | "ok" | "alerta")}
  <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if nome === "blitz"}
      <rect x="6" y="4.5" width="12" height="16" rx="2" />
      <path d="M9.5 4.5V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v.5" />
      <path d="m9.5 13 2 2 3.5-4" />
    {:else if nome === "equipes"}
      <circle cx="9" cy="9" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <circle cx="17" cy="9.5" r="2.4" />
      <path d="M16 14.2A4.6 4.6 0 0 1 20.5 19" />
    {:else if nome === "ok"}
      <path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.2 7 8.5 4.1-1.3 7-4.3 7-8.5V6z" />
      <path d="m9 12 2.2 2.2L15 10.5" />
    {:else}
      <path d="M12 4 3.5 19h17z" />
      <path d="M12 10v4.2M12 16.8v.2" />
    {/if}
  </svg>
{/snippet}

{#snippet conteudoPendencias(abertas: number)}
  <span class="celula-rotulo">{@render icone("alerta")} Pendências em aberto</span>
  <div class="celula-valor" class:atencao={abertas > 0} class:em-dia={abertas === 0} use:numeroAnimado={{ valor: abertas, formatar: inteiro }}></div>
  <span class="celula-nota">Trocas e Faltantes sem solução, de todos os meses.</span>
  {#if abertas > 0 && abrirControle}
    <span class="celula-acao">Abrir o Controle {@render seta()}</span>
  {/if}
{/snippet}

{#snippet seta()}
  <svg class="seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
{/snippet}

<section class="dash">
  <header class="dash-topo">
    <div>
      <h2>Dashboard</h2>
      <p>Resumo de {formatarMes(mes)}: participação, conformidade e itens que mais faltam.</p>
    </div>
    <SeletorMes bind:mes />
  </header>

  {#if erro}
    <p class="mensagem mensagem-erro" role="alert">{erro}</p>
  {/if}

  {#if dados}
    <!-- Faixa de indicadores: uma superfície só, quatro células separadas por fios; a de pendências lidera -->
    <div class="faixa" role="group" aria-label="Indicadores do mês">
      {#if dados.pendenciasAbertas !== null}
        {#if abrirControle && dados.pendenciasAbertas > 0}
          <button type="button" class="celula celula-destaque celula-acao-toda" onclick={abrirControle}>
            {@render conteudoPendencias(dados.pendenciasAbertas)}
          </button>
        {:else}
          <div class="celula celula-destaque">
            {@render conteudoPendencias(dados.pendenciasAbertas)}
          </div>
        {/if}
      {/if}

      <div class="celula">
        <span class="celula-rotulo">{@render icone("ok")} Equipes com todos OK</span>
        <div class="celula-valor" use:numeroAnimado={{ valor: dados.percentualConformes, formatar: formatarPercentual }}></div>
        <span class="celula-nota">
          {dados.percentualConformes === null
            ? "Nenhuma equipe foi blitzada neste mês."
            : "Pela última blitz de cada equipe."}{regularizadasNoMes > 0
            ? ` Mais ${numero.format(regularizadasNoMes)} ${regularizadasNoMes === 1 ? "equipe regularizada" : "equipes regularizadas"} depois da blitz.`
            : ""}
        </span>
      </div>

      <div class="celula">
        <span class="celula-rotulo">{@render icone("equipes")} Equipes que participaram</span>
        <div class="celula-valor" use:numeroAnimado={{ valor: dados.equipesParticipantes, formatar: inteiro }}></div>
        <div class="trilho-fino" aria-hidden="true">
          <div class="trilho-preenchido" use:barra={coberturaGeral}></div>
        </div>
        <span class="celula-nota">de {numero.format(dados.equipesTotais)} cadastradas ({formatarPercentual(coberturaGeral)})</span>
      </div>

      <div class="celula">
        <span class="celula-rotulo">{@render icone("blitz")} Blitzes no mês</span>
        <div class="celula-valor" use:numeroAnimado={{ valor: dados.totalBlitzes, formatar: inteiro }}></div>
        <span class="celula-nota">registradas pelo app de campo.</span>
      </div>
    </div>

    <div class="corpo">
      <!-- Coluna principal: o filtro por processo e as equipes que participaram -->
      <section class="bloco principal" aria-labelledby="titulo-equipes">
        <div class="bloco-topo">
          <h3 id="titulo-equipes">Equipes que participaram <span class="contador-secao">{participantesFiltrados.length}</span></h3>
          {#if dados.participantes.length > 0}
            <label class="filtro-situacao">
              <span class="sr-only">Situação das equipes</span>
              <select bind:value={filtroSituacao}>
                <option value="todas">Todas as situações</option>
                <option value="abertas">Com pendência em aberto ({contagemSituacao.abertas})</option>
                <option value="regularizadas">Regularizadas ({contagemSituacao.regularizadas})</option>
                <option value="ok">Todos OK ({contagemSituacao.ok})</option>
              </select>
            </label>
          {/if}
        </div>

        {#if cobertura.length > 0}
          <ul class="processos" aria-label="Cobertura por processo. Escolha um para filtrar a página" use:cascata={`${mes}|${cobertura.length}`}>
            <li>
              <button type="button" class="processo" aria-pressed={filtroProcesso === null} onclick={() => (filtroProcesso = null)}>
                <span class="processo-nome">Todos</span>
                <span class="processo-valor codigo">{dados.participantes.length}/{totalEquipes}</span>
                <span class="trilho-fino" aria-hidden="true">
                  <span class="trilho-preenchido" use:barra={percentualDe(dados.participantes.length, totalEquipes)}></span>
                </span>
              </button>
            </li>
            {#each cobertura as item (item.chave)}
              {@const percentual = percentualDe(item.participaram, item.total)}
              <li>
                <button
                  type="button"
                  class="processo"
                  aria-pressed={filtroProcesso === item.chave}
                  onclick={() => alternarProcesso(item.chave)}
                >
                  <span class="processo-nome">{item.rotulo}</span>
                  <span class="processo-valor codigo">{item.participaram}/{item.total}</span>
                  <span class="trilho-fino" aria-hidden="true">
                    <span class="trilho-preenchido" class:completo={percentual >= 100} use:barra={percentual}></span>
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}

        {#if participantesFiltrados.length === 0}
          <p class="vazio">
            {#if dados.participantes.length === 0}
              Nenhuma equipe foi blitzada neste mês.
            {:else if filtroSituacao !== "todas"}
              Nenhuma equipe{filtroProcesso !== null ? ` de ${rotuloFiltro}` : ""} nesta situação.
            {:else}
              Nenhuma equipe de {rotuloFiltro} foi blitzada neste mês.
            {/if}
          </p>
        {:else}
          <div class="tabela-wrap">
            <table class="tabela tabela-responsiva tabela-equipes">
              <thead>
                <tr>
                  <th class="col-posicao">#</th>
                  <th>Equipe</th>
                  <th>Blitzes</th>
                  <th>Última blitz</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody use:cascata={`${mes}|${filtroProcesso}|${filtroSituacao}|${participantesVisiveis.length}`}>
                {#each participantesVisiveis as equipe, posicao (equipe.prefixo)}
                  <tr>
                    <td class="col-posicao codigo sem-rotulo">{String(posicao + 1).padStart(2, "0")}</td>
                    <td class="titulo-cartao">
                      <span class="equipe-linha">
                        <strong class="codigo">{equipe.prefixo}</strong>
                        <SeloGrupo prefixo={equipe.prefixo} />
                      </span>
                      <span class="equipe-tipo">{nomeTipo(equipe.tipoId)}</span>
                    </td>
                    <td class="contagem-barra" data-rotulo="Blitzes">
                      <span class="codigo contagem">{equipe.blitzes}</span>
                      <span class="trilho-fino" aria-hidden="true">
                        <span class="trilho-preenchido" use:barra={percentualDe(equipe.blitzes, maxBlitzes)}></span>
                      </span>
                    </td>
                    <td class="codigo" data-rotulo="Última blitz">{equipe.ultimaData ? formatarData(equipe.ultimaData) : "—"}</td>
                    <td data-rotulo="Situação">
                      <span class="situacao">
                        {#if equipe.ultimoEscopo && equipe.ultimoEscopo !== "todos"}
                          <span class="chip">{ROTULO_ESCOPO[equipe.ultimoEscopo]}</span>
                        {/if}
                        {#if equipe.conforme === true}
                          <span class="chip chip-ok">Todos OK</span>
                        {:else if equipe.conforme === false && equipe.pendenciasAbertas === 0}
                          <span class="chip chip-ok">Regularizada</span>
                          {#if equipe.regularizadaEm}
                            <span class="texto-suave detalhe-situacao">em {formatarData(equipe.regularizadaEm)}</span>
                          {/if}
                        {:else if equipe.conforme === false && equipe.pendenciasAbertas !== null}
                          <span class="chip chip-atencao">{equipe.pendenciasAbertas} em aberto</span>
                          {#if equipe.pendenciasResolvidas}
                            <span class="texto-suave detalhe-situacao">{equipe.pendenciasResolvidas} resolvidas</span>
                          {/if}
                        {:else if equipe.conforme === false}
                          <span class="chip chip-atencao">Troca ou Faltante</span>
                        {:else}
                          <span class="chip">Sem dados</span>
                        {/if}
                      </span>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if participantesFiltrados.length > LINHAS_INICIAIS}
            <div class="ver-todas">
              <button type="button" class="botao-secundario" aria-expanded={mostrarTodas} onclick={() => (mostrarTodas = !mostrarTodas)}>
                {mostrarTodas ? "Mostrar só as 10 primeiras" : `Mostrar as ${participantesFiltrados.length} equipes`}
              </button>
            </div>
          {/if}
        {/if}
      </section>

      <!-- Coluna lateral: o que mais falta, em ordem -->
      <aside class="bloco lateral" aria-labelledby="titulo-itens">
        <div class="bloco-topo">
          <h3 id="titulo-itens">Itens que mais faltam <span class="contador-secao">{dados.itensPendentes.length}</span></h3>
        </div>
        <p class="bloco-nota">Faltantes ou não conformes ainda em aberto.</p>
        {#if dados.itensPendentes.length === 0}
          <p class="vazio">Nenhum item em aberto no mês.</p>
        {:else}
          <ol class="ranking" use:cascata={`${mes}|${itensVisiveis.length}`}>
            {#each itensVisiveis as item, posicao (item.itemId)}
              <li class="ranking-linha">
                <div class="ranking-topo">
                  <span class="codigo posicao">{String(posicao + 1).padStart(2, "0")}</span>
                  <span class="ranking-descricao">{item.descricao}</span>
                  <strong class="codigo total">{item.total}</strong>
                </div>
                <span class="trilho-fino alerta" aria-hidden="true">
                  <span class="trilho-preenchido" use:barra={percentualDe(item.total, maxPendencias)}></span>
                </span>
                <span class="detalhe">
                  <span class="chip" class:chip-epi={item.grupo === "EPI"} class:chip-epc={item.grupo === "EPC"}>{item.grupo}</span>
                  {numero.format(item.unidadesFaltantes)} un. faltando em {item.faltantes} blitz(es) · {item.naoOk} com troca
                </span>
              </li>
            {/each}
          </ol>
          {#if dados.itensPendentes.length > ITENS_INICIAIS}
            <div class="ver-todas">
              <button type="button" class="botao-secundario" aria-expanded={mostrarTodosItens} onclick={() => (mostrarTodosItens = !mostrarTodosItens)}>
                {mostrarTodosItens ? "Mostrar só os primeiros" : `Mostrar os ${dados.itensPendentes.length} itens`}
              </button>
            </div>
          {/if}
        {/if}
      </aside>
    </div>

    <!-- Equipes sem blitz no mês, por processo -->
    <section class="bloco" aria-labelledby="titulo-nao">
      <div class="bloco-topo">
        <h3 id="titulo-nao">Não participaram <span class="contador-secao">{naoParticipantesVisiveis.length}</span></h3>
        {#if dados.naoParticipantes.length > 0}
          <input
            type="search"
            class="busca-equipes"
            bind:value={busca}
            placeholder="Buscar prefixo ou base"
            aria-label="Buscar equipe que não participou"
          />
        {/if}
      </div>
      {#if dados.naoParticipantes.length === 0}
        <p class="vazio">Todas as equipes cadastradas participaram.</p>
      {:else if naoParticipantesVisiveis.length === 0}
        <p class="vazio">Nenhuma equipe encontrada com esses filtros.</p>
      {:else}
        <div class="grupos-nao">
          {#each agruparPorProcesso(naoParticipantesVisiveis) as grupo (grupo.rotulo)}
            <details class="grupo-processo" open={filtroProcesso !== null || termoBusca !== ""}>
              <summary>
                <span class="codigo">{grupo.rotulo}</span>
                <span class="contador-secao">{grupo.equipes.length}</span>
                <span class="texto-suave resumo-acao">Ver equipes</span>
              </summary>
              <ul class="pilha" use:cascata={`${mes}|${grupo.rotulo}|${grupo.equipes.length}`}>
                {#each grupo.equipes as equipe (equipe.prefixo)}
                  <li class="equipe-mini">
                    <span class="codigo">{equipe.prefixo}</span>
                    <SeloGrupo prefixo={equipe.prefixo} />
                    {#if equipe.base}
                      <span class="texto-suave">{equipe.base}</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            </details>
          {/each}
        </div>
      {/if}
    </section>
  {:else if !erro && carregando}
    <Carregando mensagem={`Carregando o dashboard de ${formatarMes(mes)}...`} linhas={0} />
    <div class="faixa" aria-hidden="true">
      {#each [0, 1, 2, 3] as indicador (indicador)}
        <div class="celula celula-esqueleto" class:celula-destaque={indicador === 0}>
          <span class="esqueleto" style="width: 55%"></span>
          <span class="esqueleto" style="width: 30%; height: 30px"></span>
          <span class="esqueleto" style="width: 75%"></span>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  /* ---------- Estrutura da página ---------- */
  .dash {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .dash-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px 20px;
  }

  .dash-topo h2 {
    margin: 0;
    font-size: 2.1rem;
    line-height: 1;
  }

  .dash-topo p {
    margin-top: 8px;
    color: var(--tinta-suave);
  }

  /* Principal à esquerda, lateral estreita à direita; empilha abaixo de 1100 px */
  .corpo {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(300px, 380px);
    gap: 22px;
    align-items: start;
  }

  @media (max-width: 1100px) {
    .corpo {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* Uma seção do painel: superfície elevada com o título dentro */
  .bloco {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 20px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: var(--sombra);
    min-width: 0;
  }

  .bloco-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
  }

  .bloco-topo h3 {
    margin: 0;
    font-size: 1.3rem;
    letter-spacing: 0.03em;
  }

  .bloco-nota {
    margin: -8px 0 0;
    font-size: 0.92rem;
    color: var(--tinta-suave);
  }

  .vazio {
    margin: 0;
    padding: 18px 0 6px;
    color: var(--tinta-suave);
  }

  /* ---------- Faixa de indicadores ---------- */
  .faixa {
    display: grid;
    grid-template-columns: 1.5fr 1fr 1fr 1fr;
    gap: 1px;
    overflow: hidden;
    background: var(--borda);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: var(--sombra);
  }

  @media (max-width: 1100px) {
    .faixa {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .celula-destaque {
      grid-column: 1 / -1;
    }
  }

  /* No celular a faixa continua em duas colunas: o destaque e o último indicador ocupam a largura toda */
  @media (max-width: 560px) {
    .celula {
      padding: 14px 16px;
    }

    .celula:last-child:nth-child(even) {
      grid-column: 1 / -1;
    }
  }

  .celula {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 18px 20px;
    background: var(--superficie-elevada);
    font: inherit;
    color: inherit;
    text-align: left;
    border: 0;
    border-radius: 0;
  }

  .celula-destaque {
    background: color-mix(in srgb, var(--atencao) 7%, var(--superficie-elevada));
  }

  .celula-rotulo {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--fonte-titulo);
    font-size: 0.92rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--tinta-suave);
  }

  .icone {
    flex: none;
    width: 18px;
    height: 18px;
  }

  .celula-valor {
    font-family: var(--fonte-titulo);
    font-size: 2.9rem;
    font-weight: 700;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }

  .celula-valor.atencao {
    color: var(--atencao-texto);
  }

  .celula-valor.em-dia {
    color: var(--ok-texto);
  }

  .celula-nota {
    font-size: 0.9rem;
    line-height: 1.4;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  .celula-acao {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
    font-weight: 600;
    color: var(--primaria);
  }

  .seta {
    width: 16px;
    height: 16px;
    transition: transform 180ms var(--ease-saida);
  }

  .celula-acao-toda {
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  .celula-acao-toda:hover {
    background: color-mix(in srgb, var(--atencao) 13%, var(--superficie-elevada));
  }

  .celula-acao-toda:hover .seta {
    transform: translateX(3px);
  }

  .celula-acao-toda:focus-visible {
    outline: 3px solid var(--primaria);
    outline-offset: -3px;
  }

  .celula-esqueleto {
    gap: 12px;
  }

  /* ---------- Barras finas ---------- */
  .trilho-fino {
    display: block;
    height: 6px;
    overflow: hidden;
    background: var(--borda);
    border-radius: 3px;
  }

  .trilho-preenchido {
    display: block;
    height: 100%;
    width: 0;
    background: var(--primaria);
    border-radius: 3px;
  }

  .trilho-preenchido.completo {
    background: var(--ok);
  }

  .trilho-fino.alerta .trilho-preenchido {
    background: var(--atencao);
  }

  /* ---------- Filtro por processo ---------- */
  .processos {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
  }

  .processo {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    gap: 8px 10px;
    width: 100%;
    min-height: 56px;
    padding: 10px 12px;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 160ms ease, background-color 160ms ease;
  }

  .processo .trilho-fino {
    grid-column: 1 / -1;
  }

  .processo-nome {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--fonte-titulo);
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .processo-valor {
    font-size: 0.9rem;
    color: var(--tinta-suave);
  }

  @media (hover: hover) {
    .processo:hover {
      border-color: var(--borda-forte);
    }
  }

  .processo[aria-pressed="true"] {
    background: var(--primaria-suave);
    border-color: var(--primaria);
  }

  .processo[aria-pressed="true"] .processo-valor {
    color: var(--tinta);
  }

  .processo:focus-visible {
    outline: 3px solid var(--primaria);
    outline-offset: 2px;
  }

  .filtro-situacao select {
    min-height: 40px;
  }

  /* ---------- Tabela de equipes ---------- */
  /* A tabela só vira tabela de verdade acima de 720 px; abaixo, cada equipe é um cartão (estilo global) */
  @media (min-width: 721px) {
    .tabela-wrap {
      margin: 0 -8px;
    }

    .tabela-equipes th {
      padding: 10px 12px;
      font-size: 0.8rem;
    }

    .tabela-equipes td {
      padding: 14px 12px;
    }

    .tabela-equipes tbody tr:last-child td {
      border-bottom: 0;
    }
  }

  @media (max-width: 720px) {
    .col-posicao {
      display: none !important;
    }
  }

  .col-posicao {
    width: 3.2rem;
    color: var(--tinta-suave);
  }

  .equipe-linha {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .equipe-tipo {
    display: block;
    margin-top: 2px;
    font-size: 0.88rem;
    color: var(--tinta-suave);
  }

  .contagem-barra {
    min-width: 150px;
  }

  .contagem-barra .trilho-fino {
    display: inline-block;
    width: calc(100% - 3.2ch);
    vertical-align: middle;
  }

  .contagem {
    display: inline-block;
    min-width: 2.2ch;
    margin-right: 10px;
    font-weight: 500;
    vertical-align: middle;
  }

  .situacao {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }

  .detalhe-situacao {
    font-size: 0.88rem;
  }

  .ver-todas {
    display: flex;
    justify-content: center;
  }

  .contador-secao {
    display: inline-block;
    margin-left: 8px;
    padding: 0 8px;
    border: 1px solid var(--borda-forte);
    border-radius: 3px;
    font-family: var(--fonte-codigo);
    font-size: 0.8rem;
    font-weight: 500;
    letter-spacing: 0;
    vertical-align: middle;
    color: var(--tinta-suave);
  }

  /* ---------- Itens que mais faltam ---------- */
  .ranking {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .ranking-linha {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 0;
    border-bottom: 1px solid var(--borda);
  }

  .ranking-linha:first-child {
    padding-top: 0;
  }

  .ranking-linha:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }

  .ranking-topo {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }

  .posicao {
    min-width: 2ch;
    font-size: 0.85rem;
    color: var(--tinta-suave);
  }

  .ranking-descricao {
    flex: 1;
    min-width: 0;
    font-size: 0.95rem;
    font-weight: 500;
    line-height: 1.3;
  }

  .total {
    font-size: 1.15rem;
  }

  .detalhe {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    font-size: 0.84rem;
    color: var(--tinta-suave);
  }

  /* ---------- Equipes que não participaram ---------- */
  .busca-equipes {
    width: min(280px, 100%);
  }

  .grupos-nao {
    display: flex;
    flex-direction: column;
  }

  .grupo-processo {
    border-top: 1px solid var(--borda);
  }

  .grupo-processo:first-child {
    border-top: 0;
  }

  .grupo-processo summary {
    display: flex;
    gap: 10px;
    align-items: center;
    min-height: 48px;
    cursor: pointer;
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 1rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .grupo-processo summary:focus-visible {
    outline: 3px solid var(--primaria);
    outline-offset: 2px;
  }

  .resumo-acao {
    margin-left: auto;
    font-size: 0.8rem;
  }

  .grupo-processo[open] .resumo-acao {
    display: none;
  }

  .pilha {
    list-style: none;
    margin: 0 0 14px;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .equipe-mini {
    display: inline-flex;
    gap: 10px;
    align-items: baseline;
    padding: 6px 12px;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    font-size: 0.92rem;
  }

  @media (max-width: 640px) {
    .bloco {
      padding: 16px;
    }

    .celula-valor {
      font-size: 2.3rem;
    }
  }
</style>
