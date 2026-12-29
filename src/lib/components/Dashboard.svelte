<script lang="ts">
  import { tick } from "svelte";
  import materiaisJson from "../data/materiais.json";
  import { api } from "../api";
  import { baixarPdf } from "../baixarPdf";
  import { DIAS_PENDENCIA_ANTIGA, ROTULO_ESCOPO } from "../compartilhado";
  import type { AlvoControle, Dashboard, Materiais, RankingEquipe } from "../tipos";
  import { TODAS_AS_DATAS, dataHoje, formatarData, formatarMes, mesHoje, normalizarTexto, numero } from "../format";
  import { guardarEstado, lerEstado } from "../estado";
  import { definirPrioridade } from "../prioridade.svelte";
  import Carregando from "./Carregando.svelte";
  import FaixaPrioridade from "./FaixaPrioridade.svelte";
  import SeletorPeriodo from "./SeletorPeriodo.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";
  import SinalPrioridade from "./SinalPrioridade.svelte";

  interface Props {
    ativo: boolean;
    // Abre a aba Controle numa equipe, num material ou na lista.
    abrirControle: (alvo: AlvoControle) => void;
  }

  let { ativo, abrirControle }: Props = $props();

  // A página responde, nesta ordem: quantas equipes já foram inspecionadas no mês, o que está pendente agora, quais
  // equipes precisam de atenção e quais materiais estão faltando.

  // Toda equipe do cadastro está numa destas listas, então as três somam o total.
  type Situacao = "pendencia" | "em-dia" | "sem-blitz";

  // Mês, lista e filtros voltam como o usuário deixou ao recarregar a página.
  const salvo = lerEstado("dashboard", {
    mes: mesHoje(),
    situacao: "pendencia" as Situacao,
    processo: "",
    base: "",
    busca: "",
    mostrarTodas: false,
  });

  // Um mês (AAAA-MM) ou todas as datas.
  let mes = $state(salvo.mes);
  let situacao = $state<Situacao>(salvo.situacao);
  let processo = $state(salvo.processo);
  let base = $state(salvo.base);
  let busca = $state(salvo.busca);
  let mostrarTodas = $state(salvo.mostrarTodas);
  let mostrarMateriais = $state(false);

  $effect(() => {
    guardarEstado("dashboard", { mes, situacao, processo, base, busca, mostrarTodas });
  });

  let dados = $state.raw<Dashboard | null>(null);
  let erro = $state<string | null>(null);
  let carregando = $state(false);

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
        if (resultado.pendencias) definirPrioridade(resultado.pendencias.prioridade);
      }
    } catch (falha) {
      if (mesSelecionado === mes) erro = falha instanceof Error ? falha.message : "Não foi possível carregar o dashboard.";
    } finally {
      if (mesSelecionado === mes) carregando = false;
    }
  }

  // ---- Textos ----

  const tipos = new Map((materiaisJson as Materiais).tipos.map((tipo) => [tipo.id, tipo.nome]));
  const nomeTipo = (id: string | null) => (id ? (tipos.get(id) ?? id) : "Sem tipo");
  const inteiro = (valor: number) => numero.format(valor);
  const plural = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;
  const nomeMes = (valor: string) => formatarMes(valor).split(" ")[0];
  const porcento = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);

  const todasAsDatas = $derived(mes === TODAS_AS_DATAS);
  // Mês corrente e todas as datas chegam até hoje: aí "há N dias" diz mais que a contagem de blitzes.
  const chegaAteHoje = $derived(todasAsDatas || mes === mesHoje());

  function textoIdade(dia: string): string {
    const meioDia = (d: string) => Date.parse(`${d.slice(0, 10)}T12:00:00`);
    const dias = Math.max(0, Math.round((meioDia(dataHoje()) - meioDia(dia)) / 86_400_000));
    return dias === 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
  }

  // ---- Equipes ----

  const equipes = $derived(dados ? [...dados.participantes, ...dados.naoParticipantes] : []);

  // Vale o que o Controle diz agora: inspecionada com algo em aberto está pendente; sem nada em aberto, está em dia.
  // Sem o controle ativo no banco (contagem nula), vale o resultado da última blitz.
  function situacaoDe(equipe: RankingEquipe): Situacao {
    if (equipe.blitzes === 0) return "sem-blitz";
    const pendente = equipe.pendenciasAbertas === null ? equipe.conforme === false : equipe.pendenciasAbertas > 0;
    return pendente ? "pendencia" : "em-dia";
  }

  const termo = $derived(normalizarTexto(busca).trim());

  function passa(equipe: RankingEquipe, f: { processo: string; base: string }): boolean {
    if (f.processo && (equipe.processo ?? "Sem processo") !== f.processo) return false;
    if (f.base && (equipe.base ?? "Sem base") !== f.base) return false;
    if (!termo) return true;
    const texto = normalizarTexto(`${equipe.prefixo} ${equipe.base ?? ""} ${nomeTipo(equipe.tipoId)}`);
    return termo.split(/\s+/).every((palavra) => texto.includes(palavra));
  }

  const filtradas = $derived(equipes.filter((equipe) => passa(equipe, { processo, base })));

  const contagem = $derived.by(() => {
    const total: Record<Situacao, number> = { pendencia: 0, "em-dia": 0, "sem-blitz": 0 };
    for (const equipe of filtradas) total[situacaoDe(equipe)] += 1;
    return total;
  });

  // Tipo e processo costumam ter o mesmo nome (GERE): aí aparece uma vez só.
  const descricaoDa = (equipe: RankingEquipe) =>
    [...new Set([nomeTipo(equipe.tipoId), equipe.processo ?? "sem processo"]), equipe.base ? `base ${equipe.base}` : "sem base"].join(", ");

  // Quem precisa de atenção vem antes: mais itens em aberto; sem blitz, as nunca inspecionadas e depois as mais antigas.
  const listar = (qual: Situacao) =>
    filtradas
      .filter((equipe) => situacaoDe(equipe) === qual)
      .sort((a, b) => {
        const nome = a.prefixo.localeCompare(b.prefixo);
        if (qual === "sem-blitz") return (a.ultimaDeTodas ?? "").localeCompare(b.ultimaDeTodas ?? "") || nome;
        if (qual === "em-dia") return (b.ultimaData ?? "").localeCompare(a.ultimaData ?? "") || nome;
        // Com prioridade em aberto, a equipe vem antes de todas.
        if (a.prioritarias > 0 !== b.prioritarias > 0) return a.prioritarias > 0 ? -1 : 1;
        return (b.pendenciasAbertas ?? 0) - (a.pendenciasAbertas ?? 0) || nome;
      });
  const daLista = $derived(listar(situacao));

  // No computador as duas listas ficam lado a lado, com a mesma altura, e rolam por dentro: mostram tudo.
  // Empilhadas (telas estreitas), cada uma mostra o começo e abre o resto num botão.
  const larguraDupla = matchMedia("(min-width: 1000px)");
  let ladoALado = $state(larguraDupla.matches);
  $effect(() => {
    const mudou = () => (ladoALado = larguraDupla.matches);
    larguraDupla.addEventListener("change", mudou);
    return () => larguraDupla.removeEventListener("change", mudou);
  });

  const LINHAS_INICIAIS = 10;
  const visiveis = $derived(ladoALado || mostrarTodas ? daLista : daLista.slice(0, LINHAS_INICIAIS));

  // Opções dos filtros, com quantas equipes cada uma traria na lista aberta.
  function opcoes(campo: "processo" | "base"): { valor: string; total: number }[] {
    const outros = campo === "processo" ? { processo: "", base } : { processo, base: "" };
    const mapa = new Map<string, number>();
    for (const equipe of equipes) {
      const valor = equipe[campo] ?? (campo === "processo" ? "Sem processo" : "Sem base");
      const conta = passa(equipe, outros) && situacaoDe(equipe) === situacao;
      mapa.set(valor, (mapa.get(valor) ?? 0) + Number(conta));
    }
    return [...mapa].map(([valor, total]) => ({ valor, total })).sort((a, b) => a.valor.localeCompare(b.valor));
  }

  const temFiltro = $derived(processo !== "" || base !== "" || termo !== "");

  function limparFiltros() {
    processo = "";
    base = "";
    busca = "";
  }

  function escolherSituacao(nova: Situacao) {
    situacao = nova;
    mostrarTodas = false;
  }

  // ---- Cobertura por processo ----

  const cobertura = $derived.by(() => {
    const mapa = new Map<string, { nome: string; total: number; feitas: number }>();
    for (const equipe of equipes) {
      const nome = equipe.processo ?? "Sem processo";
      const linha = mapa.get(nome) ?? { nome, total: 0, feitas: 0 };
      linha.total += 1;
      if (equipe.blitzes > 0) linha.feitas += 1;
      mapa.set(nome, linha);
    }
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  });

  let tituloEquipes: HTMLElement | undefined = $state();

  // Do processo para as equipes dele que ainda faltam inspecionar no mês.
  async function verQueFaltam(nome: string) {
    limparFiltros();
    processo = nome;
    escolherSituacao("sem-blitz");
    await tick();
    tituloEquipes?.focus({ preventScroll: true });
    const suave = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    tituloEquipes?.scrollIntoView({ behavior: suave ? "smooth" : "auto" });
  }

  const MATERIAIS_INICIAIS = 8;
  const materiaisVisiveis = $derived(
    ladoALado || mostrarMateriais ? (dados?.materiais ?? []) : (dados?.materiais ?? []).slice(0, MATERIAIS_INICIAIS),
  );

  // ---- PDF ----

  let gerando = $state(false);

  // Os números são os da página. Os filtros valem só para as listas de equipes, como na tela.
  async function pedirPdf() {
    if (!dados || gerando) return;
    gerando = true;
    const d = dados;
    const nome = d.mes ? formatarMes(d.mes) : "todas as datas";
    await baixarPdf(async () => {
      const { gerarPdfDoDashboard } = await import("../pdfDashboard");
      return gerarPdfDoDashboard({
        dados: d,
        periodo: nome.charAt(0).toUpperCase() + nome.slice(1),
        cobertura,
        comPendencia: listar("pendencia"),
        emDia: listar("em-dia"),
        semBlitz: listar("sem-blitz"),
        descricaoDa,
        filtros: [processo, base ? `base ${base}` : "", busca.trim() ? `busca "${busca.trim()}"` : ""].filter(Boolean),
      });
    });
    gerando = false;
  }

  const situacoes: { valor: Situacao; rotulo: string }[] = [
    { valor: "pendencia", rotulo: "Com pendência" },
    { valor: "em-dia", rotulo: "Em dia" },
    { valor: "sem-blitz", rotulo: "Sem blitz" },
  ];
</script>

{#snippet seta()}
  <svg class="seta" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7.5 4.5 13 10l-5.5 5.5" />
  </svg>
{/snippet}

{#snippet trilho(percentual: number, cor: "marca" | "verde")}
  <span class="trilho-fino" aria-hidden="true"><span class={cor} style:width={`${percentual}%`}></span></span>
{/snippet}

<!-- Uma equipe: quem é, quando foi inspecionada e como está. Com algo em aberto, a linha leva ao Controle. -->
{#snippet conteudoEquipe(equipe: RankingEquipe)}
  {@const abertas = equipe.pendenciasAbertas ?? 0}
  {@const resolvidas = equipe.pendenciasResolvidas ?? 0}
  <span class="equipe-nome">
    <span class="equipe-prefixo">
      {#if equipe.prioritarias > 0}<SinalPrioridade />{/if}
      <strong class="prefixo">{equipe.prefixo}</strong>
      <SeloGrupo prefixo={equipe.prefixo} />
    </span>
    <span class="suave">{descricaoDa(equipe)}</span>
  </span>
  <span class="equipe-quando">
    {#if equipe.ultimaData}
      <span>{formatarData(equipe.ultimaData)}</span>
      <span class="suave">
        {chegaAteHoje ? textoIdade(equipe.ultimaData) : plural(equipe.blitzes, "blitz no mês", "blitzes no mês")}{equipe.ultimoEscopo && equipe.ultimoEscopo !== "todos"
          ? `, ${ROTULO_ESCOPO[equipe.ultimoEscopo].replace("Só", "só")}`
          : ""}
      </span>
    {:else if equipe.ultimaDeTodas}
      <span>Última em {formatarData(equipe.ultimaDeTodas)}</span>
      <span class="suave">{textoIdade(equipe.ultimaDeTodas)}</span>
    {:else}
      <span class="nunca">Nunca inspecionada</span>
    {/if}
  </span>
  <span class="equipe-estado">
    {#if abertas > 0}
      <span class="aberto">{plural(abertas, "item em aberto", "itens em aberto")}</span>
      {#if resolvidas > 0}<span class="suave">{inteiro(resolvidas)} de {inteiro(abertas + resolvidas)} resolvidos</span>{/if}
    {:else if situacao === "pendencia"}
      <span class="aberto">Troca ou Faltante</span>
    {:else if situacao === "em-dia"}
      {#if equipe.conforme}
        <span class="certo">Tudo certo na blitz</span>
      {:else}
        <span class="certo">Tudo resolvido</span>
        {#if equipe.regularizadaEm}<span class="suave">em {formatarData(equipe.regularizadaEm)}</span>{/if}
      {/if}
    {/if}
  </span>
{/snippet}

<section class="dash">
  <header class="dash-topo">
    <h2>Dashboard</h2>
    <div class="dash-acoes">
      <button type="button" class="botao-secundario" disabled={!dados || gerando} onclick={pedirPdf}>
        {gerando ? "Gerando..." : "Relatório em PDF"}
      </button>
      <SeletorPeriodo bind:periodo={mes} />
    </div>
  </header>

  {#if erro}
    <div class="mensagem mensagem-erro falha" role="alert">
      <span>{erro}</span>
      <button type="button" class="botao-secundario" onclick={() => carregar(mes)}>Tentar de novo</button>
    </div>
  {/if}

  {#if dados}
    {@const d = dados}
    {@const p = d.pendencias}
    {#if p && p.prioridade.itens > 0}
      <FaixaPrioridade alerta={p.prioridade} botao="Resolver agora" acao={() => abrirControle({ vista: "equipe", prioridade: true })} />
    {/if}

    <div class="resumo">
      <section class="cartao" aria-labelledby="titulo-inspecoes">
        <h3 id="titulo-inspecoes">{d.mes ? `Inspeções em ${formatarMes(d.mes)}` : "Inspeções em todas as datas"}</h3>
        <p class="destaque">
          <strong>{inteiro(d.equipesParticipantes)}</strong>
          <span>de {inteiro(d.equipesTotais)} equipes inspecionadas ({porcento(d.equipesParticipantes, d.equipesTotais)}%)</span>
        </p>
        {@render trilho(porcento(d.equipesParticipantes, d.equipesTotais), "marca")}
        <p class="suave">
          {plural(d.totalBlitzes, "blitz", "blitzes")}{d.mes ? " no mês" : d.desde ? ` desde ${formatarData(d.desde)}` : ""}.
          {#if !d.anterior}
            {inteiro(d.naoParticipantes.length)} {d.naoParticipantes.length === 1 ? "equipe nunca foi inspecionada" : "equipes nunca foram inspecionadas"}.
          {:else if d.anterior.blitzes > 0}
            Em {nomeMes(d.anterior.mes)} foram {plural(d.anterior.equipes, "equipe", "equipes")} e {plural(d.anterior.blitzes, "blitz", "blitzes")}.
          {:else}
            Nenhuma em {nomeMes(d.anterior.mes)}.
          {/if}
        </p>

        <ul class="processos">
          {#each cobertura as linha (linha.nome)}
            {@const faltam = linha.total - linha.feitas}
            <li>
              <button type="button" class="processo" onclick={() => verQueFaltam(linha.nome)} disabled={faltam === 0}>
                <strong>{linha.nome}</strong>
                {@render trilho(porcento(linha.feitas, linha.total), "marca")}
                <span class="processo-conta">{inteiro(linha.feitas)} de {inteiro(linha.total)}</span>
                <span class="processo-faltam">
                  {faltam === 0 ? "Todas inspecionadas" : `Ver as ${inteiro(faltam)} que faltam`}
                  {#if faltam > 0}{@render seta()}{/if}
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </section>

      {#if p}
        <section class="cartao" aria-labelledby="titulo-pendencias">
          <h3 id="titulo-pendencias">Pendências agora</h3>
          <p class="destaque" class:atencao={p.abertas > 0} class:em-dia={p.abertas === 0}>
            <strong>{inteiro(p.abertas)}</strong>
            <span>{p.abertas === 1 ? "item em aberto" : "itens em aberto"}{p.equipes > 0 ? `, em ${plural(p.equipes, "equipe", "equipes")}` : ""}</span>
          </p>
          <p class="suave">Contando todas as datas{d.mes ? `, não só ${nomeMes(d.mes)}` : ""}.</p>
          {#if p.abertas > 0}
            <div class="atalhos">
              <button type="button" class="botao" onclick={() => abrirControle({ vista: "equipe" })}>Resolver no Controle</button>
              {#if p.antigas > 0}
                <button type="button" class="botao-texto antigas" onclick={() => abrirControle({ vista: "equipe", antigas: true })}>
                  {inteiro(p.antigas)} há mais de {DIAS_PENDENCIA_ANTIGA} dias
                  {@render seta()}
                </button>
              {/if}
            </div>
          {/if}

          <div class="do-mes">
            <h4>{d.mes ? `Encontradas em ${nomeMes(d.mes)}` : "Encontradas em todas as datas"}</h4>
            {#if p.encontradas === 0}
              <p class="suave">Nenhuma Troca ou Faltante nas blitzes{d.mes ? " do mês" : ""}.</p>
            {:else}
              {@render trilho(porcento(p.resolvidas, p.encontradas), "verde")}
              <p>
                <strong>{inteiro(p.resolvidas)} de {inteiro(p.encontradas)}</strong> já resolvidas
                <span class="suave">({porcento(p.resolvidas, p.encontradas)}%)</span>
              </p>
            {/if}
          </div>
        </section>
      {/if}
    </div>

    <div class="corpo">
      <section class="cartao sem-borda-interna" aria-labelledby="titulo-equipes">
        <div class="cartao-topo">
          <h3 id="titulo-equipes" bind:this={tituloEquipes} tabindex="-1">{d.mes ? `Equipes em ${nomeMes(d.mes)}` : "Equipes em todas as datas"}</h3>
          <div class="alternador" role="group" aria-label="Situação das equipes">
            {#each situacoes as s (s.valor)}
              <button type="button" aria-pressed={situacao === s.valor} onclick={() => escolherSituacao(s.valor)}>
                {s.rotulo} <span class="conta">{inteiro(contagem[s.valor])}</span>
              </button>
            {/each}
          </div>
          <div class="filtros">
            <input type="search" bind:value={busca} placeholder="Buscar prefixo, base ou tipo" aria-label="Buscar equipe" />
            <select bind:value={processo} aria-label="Processo">
              <option value="">Todos os processos</option>
              {#each opcoes("processo") as o (o.valor)}
                <option value={o.valor}>{o.valor} ({inteiro(o.total)})</option>
              {/each}
            </select>
            <select bind:value={base} aria-label="Base">
              <option value="">Todas as bases</option>
              {#each opcoes("base") as o (o.valor)}
                <option value={o.valor}>{o.valor} ({inteiro(o.total)})</option>
              {/each}
            </select>
            {#if temFiltro}
              <button type="button" class="botao-texto" onclick={limparFiltros}>Limpar filtros</button>
            {/if}
          </div>
        </div>

        {#if daLista.length === 0}
          <p class="vazio">
            {#if temFiltro}
              Nenhuma equipe com esses filtros.
            {:else if situacao === "pendencia"}
              Nenhuma equipe inspecionada{todasAsDatas ? "" : " no mês"} tem pendência em aberto.
            {:else if situacao === "em-dia"}
              Nenhuma equipe em dia{todasAsDatas ? "" : " neste mês"} ainda.
            {:else}
              Todas as equipes do cadastro {todasAsDatas ? "já foram inspecionadas" : "foram inspecionadas neste mês"}.
            {/if}
          </p>
        {:else}
          <!-- Outra lista ou outro filtro: a rolagem recomeça do topo -->
          {#key `${situacao}|${processo}|${base}|${termo}`}
            <ul class="linhas">
              {#each visiveis as equipe (equipe.prefixo)}
                <li>
                  {#if (equipe.pendenciasAbertas ?? 0) > 0}
                    <button type="button" class="equipe" class:alerta-prioridade={equipe.prioritarias > 0} onclick={() => abrirControle({ vista: "equipe", chave: equipe.prefixo })}>
                      {@render conteudoEquipe(equipe)}
                      {@render seta()}
                    </button>
                  {:else}
                    <div class="equipe">{@render conteudoEquipe(equipe)}</div>
                  {/if}
                </li>
              {/each}
            </ul>
          {/key}
          {#if !ladoALado && daLista.length > LINHAS_INICIAIS}
            <button type="button" class="ver-mais" aria-expanded={mostrarTodas} onclick={() => (mostrarTodas = !mostrarTodas)}>
              {mostrarTodas ? "Mostrar só as primeiras" : `Mostrar todas as ${inteiro(daLista.length)}`}
            </button>
          {/if}
        {/if}
      </section>

      <section class="cartao sem-borda-interna" aria-labelledby="titulo-materiais">
        <div class="cartao-topo">
          <h3 id="titulo-materiais">O que mais falta agora</h3>
          <p class="suave">Prioridade primeiro e depois os com mais itens em aberto, de todas as datas.</p>
        </div>
        {#if d.materiais.length === 0}
          <p class="vazio">Nenhum material em falta.</p>
        {:else}
          <ol class="linhas">
            {#each materiaisVisiveis as material (material.itemId)}
              <li>
                <button type="button" class="material" class:alerta-prioridade={material.prioridade} onclick={() => abrirControle({ vista: "material", chave: String(material.itemId) })}>
                  <span class="material-nome">
                    <span class="material-titulo">{#if material.prioridade}<SinalPrioridade />{/if}{material.descricao}</span>
                    <span class="suave">
                      {material.grupo}, {plural(material.unidades, "unidade", "unidades")} para {plural(material.equipes, "equipe", "equipes")}
                    </span>
                  </span>
                  <strong class="material-conta">{inteiro(material.itens)}</strong>
                  {@render seta()}
                </button>
              </li>
            {/each}
          </ol>
          {#if !ladoALado && d.materiais.length > MATERIAIS_INICIAIS}
            <button type="button" class="ver-mais" aria-expanded={mostrarMateriais} onclick={() => (mostrarMateriais = !mostrarMateriais)}>
              {mostrarMateriais ? "Mostrar só os primeiros" : `Mostrar todos os ${inteiro(d.materiais.length)}`}
            </button>
          {/if}
        {/if}
      </section>
    </div>
  {:else if carregando}
    <Carregando mensagem={todasAsDatas ? "Carregando todas as datas..." : `Carregando ${formatarMes(mes)}...`} linhas={4} />
  {/if}
</section>

<style>
  .dash {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .dash p,
  .dash ul,
  .dash ol {
    margin: 0;
  }

  .dash ul,
  .dash ol {
    padding: 0;
    list-style: none;
  }

  .dash-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 20px;
  }

  .dash-acoes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .dash-acoes > button {
    min-height: 46px;
  }

  .dash-topo h2 {
    margin: 0;
    font-size: 2.1rem;
    line-height: 1;
  }

  .falha {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
  }

  .suave {
    color: var(--tinta-suave);
  }

  .seta {
    flex: none;
    width: 18px;
    height: 18px;
  }

  /* A fonte de código só tem o peso médio */
  .prefixo {
    font-family: var(--fonte-codigo);
    font-weight: 500;
    letter-spacing: -0.01em;
  }

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .material-titulo :global(svg) {
    margin-right: 6px;
    vertical-align: -5px;
  }

  .cartao {
    min-width: 0;
    padding: 20px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .cartao h3 {
    margin: 0;
    font-size: 1.25rem;
    line-height: 1.2;
  }

  .trilho-fino {
    display: block;
    height: 8px;
    overflow: hidden;
    background: var(--borda);
    border-radius: 4px;
  }

  .trilho-fino > span {
    display: block;
    height: 100%;
    border-radius: 4px;
    transition: width 240ms var(--ease-saida);
  }

  .marca {
    background: var(--primaria-forte);
  }

  .verde {
    background: var(--ok);
  }

  /* ---------- Resumo: o mês à esquerda, o agora à direita ---------- */
  .resumo,
  .corpo {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
    align-items: stretch;
  }

  .resumo .cartao {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .destaque {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 10px;
    font-size: 1.05rem;
  }

  .destaque strong {
    font-family: var(--fonte-titulo);
    font-size: 3rem;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }

  .destaque.atencao strong {
    color: var(--atencao-texto);
  }

  .destaque.em-dia strong {
    color: var(--ok-texto);
  }

  .processos {
    margin-top: 6px !important;
    border-top: 1px solid var(--borda);
  }

  .processos li + li {
    border-top: 1px solid var(--borda);
  }

  .processo {
    display: grid;
    grid-template-columns: 116px minmax(60px, 1fr) 84px 170px;
    align-items: center;
    gap: 4px 16px;
    width: 100%;
    min-height: 48px;
    padding: 6px 8px;
    background: none;
    border: 0;
    border-radius: var(--raio);
    text-align: left;
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  .processo:disabled {
    cursor: default;
    opacity: 1;
  }

  .processo strong {
    font-weight: 600;
  }

  .processo-conta {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .processo-faltam {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    color: var(--primaria-texto);
    font-weight: 500;
  }

  .processo:disabled .processo-faltam {
    color: var(--ok-texto);
  }

  .atalhos {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .atalhos button {
    min-height: 44px;
  }

  .antigas {
    color: var(--atencao-texto);
  }

  .do-mes {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: auto;
    padding-top: 14px;
    border-top: 1px solid var(--borda);
  }

  .do-mes h4 {
    margin: 0;
    font-size: 1.05rem;
  }

  .do-mes strong {
    font-variant-numeric: tabular-nums;
  }

  /* ---------- Listas ---------- */
  .corpo {
    align-items: start;
  }

  .sem-borda-interna {
    padding: 0;
  }

  .cartao-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
    padding: 18px 20px 14px;
  }

  .cartao-topo h3 {
    scroll-margin-top: 130px;
  }

  .cartao-topo h3:focus {
    outline: none;
  }

  .filtros {
    display: flex;
    flex: 1 1 100%;
    flex-wrap: wrap;
    gap: 10px;
  }

  .filtros input {
    flex: 1 1 220px;
  }

  .filtros input,
  .filtros select {
    min-height: 44px;
  }

  .linhas > li {
    border-top: 1px solid var(--borda);
  }

  .equipe {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 190px 170px 18px;
    align-items: center;
    gap: 4px 16px;
    width: 100%;
    min-height: 64px;
    padding: 10px 14px 10px 20px;
    background: none;
    border: 0;
    text-align: left;
  }

  .equipe > span {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .equipe .suave,
  .material .suave {
    font-size: 0.9rem;
  }

  .equipe-prefixo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
  }

  .equipe-quando {
    font-variant-numeric: tabular-nums;
  }

  .nunca {
    color: var(--tinta-suave);
  }

  .aberto {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  .certo {
    color: var(--ok-texto);
    font-weight: 600;
  }

  .material {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 18px;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 60px;
    padding: 10px 14px 10px 20px;
    background: none;
    border: 0;
    text-align: left;
  }

  .material-nome {
    display: flex;
    flex-direction: column;
    gap: 2px;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .material-conta {
    font-size: 1.15rem;
    font-variant-numeric: tabular-nums;
  }

  button.equipe,
  .material,
  .ver-mais {
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  button.equipe:hover,
  .material:hover,
  .ver-mais:hover,
  .processo:hover:not(:disabled) {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  button.equipe:focus-visible,
  .material:focus-visible,
  .ver-mais:focus-visible {
    outline-offset: -3px;
  }

  .equipe .seta,
  .material .seta {
    color: var(--tinta-suave);
  }

  .ver-mais {
    width: 100%;
    min-height: 48px;
    background: none;
    border: 0;
    border-top: 1px solid var(--borda);
    color: var(--primaria-texto);
    font-weight: 600;
  }

  .vazio {
    padding: 20px;
    border-top: 1px solid var(--borda);
    color: var(--tinta-suave);
  }

  @media (min-width: 1000px) {
    .resumo,
    .corpo {
      grid-template-columns: minmax(0, 1fr) 400px;
    }

    /* Os dois painéis dividem as mesmas duas linhas (título e lista), então começam e terminam juntos */
    .corpo {
      grid-template-rows: auto minmax(0, 1fr);
      row-gap: 0;
      align-items: stretch;
      height: clamp(520px, calc(100dvh - 140px), 900px);
    }

    .corpo > .cartao {
      display: grid;
      grid-row: span 2;
      grid-template-rows: subgrid;
      overflow: hidden;
    }

    .corpo .cartao-topo {
      align-content: flex-start;
    }

    .corpo .linhas {
      overflow-y: auto;
      border-top: 1px solid var(--borda);
      scrollbar-width: thin;
    }

    .corpo .linhas > li:first-child {
      border-top: 0;
    }
  }

  @media (max-width: 1240px) {
    .equipe {
      grid-template-columns: minmax(0, 1fr) 150px 140px 18px;
    }
  }

  /* No celular, a situação fica sob o nome e a data vai para a direita dela */
  @media (max-width: 640px) {
    .dash-topo h2 {
      font-size: 1.8rem;
    }

    .dash-acoes {
      flex: 1 1 100%;
    }

    .dash-acoes > button {
      flex: 1 1 auto;
    }

    .cartao {
      padding: 16px;
    }

    .sem-borda-interna {
      padding: 0;
    }

    .cartao-topo {
      padding: 16px 16px 12px;
    }

    .destaque strong {
      font-size: 2.6rem;
    }

    .processo {
      grid-template-columns: minmax(0, 1fr) auto;
      padding-block: 10px;
    }

    .processo .trilho-fino {
      grid-column: 1 / -1;
      grid-row: 2;
    }

    .processo-faltam {
      grid-column: 1 / -1;
      justify-content: flex-start;
    }

    .alternador {
      flex: 1 1 100%;
    }

    .alternador button {
      flex: 1;
      min-height: 44px;
      padding: 0 4px;
    }

    .filtros input {
      flex-basis: 100%;
    }

    .filtros select {
      flex: 1 1 130px;
    }

    /* "Todos os processos" é mais longo que "Todas as bases" */
    .filtros select:first-of-type {
      flex-grow: 1.6;
      flex-basis: 150px;
    }

    .equipe {
      grid-template-columns: minmax(0, 1fr) auto 18px;
      align-items: start;
      padding-inline: 16px 10px;
    }

    .equipe-nome {
      grid-column: 1 / 3;
    }

    .equipe-quando {
      grid-column: 1;
      grid-row: 2;
      font-size: 0.92rem;
    }

    .equipe-estado {
      grid-column: 2;
      grid-row: 2;
      text-align: right;
      font-size: 0.92rem;
    }

    .equipe .seta {
      grid-column: 3;
      grid-row: 1;
    }

    .material {
      padding-inline: 16px 10px;
    }
  }
</style>
