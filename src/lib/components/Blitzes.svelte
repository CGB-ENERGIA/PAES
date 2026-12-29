<script lang="ts">
  import { tick, untrack } from "svelte";
  import materiaisJson from "../data/materiais.json";
  import { api } from "../api";
  import { ROTULO_ESCOPO, blitzDoEncarregado } from "../compartilhado";
  import { achadosDaBlitz, type Achado } from "../achados";
  import type { AlvoControle, BlitzResumo, EscopoBlitz, Materiais, SituacaoAtual } from "../tipos";
  import { TODAS_AS_DATAS, dataHoje, diaEmBrasilia, formatarData, formatarMes, mesHoje, normalizarTexto, numero } from "../format";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";
  import { guardarEstado, lerEstado } from "../estado";
  import Carregando from "./Carregando.svelte";
  import FaixaDias from "./FaixaDias.svelte";
  import SeletorPeriodo from "./SeletorPeriodo.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";
  import SinalPrioridade from "./SinalPrioridade.svelte";
  import VisorFotos, { type FotoDoVisor } from "./VisorFotos.svelte";

  interface Props {
    ativo: boolean;
    // Abre a aba Controle na equipe.
    abrirControle: (alvo: AlvoControle) => void;
  }

  let { ativo, abrirControle }: Props = $props();

  // A página é o registro das inspeções: à esquerda as blitzes por dia, à direita a escolhida, com as fotos, quem
  // participou, o que foi encontrado e como cada item está agora no Controle.

  type Mostrar = "todas" | "pendencia" | "em-dia";
  type Ordem = "recentes" | "antigas";

  // Período, filtros e a blitz aberta voltam como o usuário deixou ao recarregar a página.
  const salvo = lerEstado("blitzes", {
    mes: mesHoje(),
    todosMeses: false,
    dia: "",
    busca: "",
    mostrar: "todas" as Mostrar,
    processo: "",
    escopo: "",
    inspetor: "",
    ordem: "recentes" as Ordem,
    aberta: 0,
  });

  // O que a página cobre: um mês (AAAA-MM) ou todas as datas.
  let periodo = $state(salvo.todosMeses ? TODAS_AS_DATAS : salvo.mes);
  const todasAsDatas = $derived(periodo === TODAS_AS_DATAS);
  // AAAA-MM-DD; vazio = todos os dias.
  let dia = $state(!salvo.todosMeses && salvo.dia.startsWith(salvo.mes) ? salvo.dia : "");
  let busca = $state(salvo.busca);
  let mostrar = $state<Mostrar>(salvo.mostrar);
  let processo = $state(salvo.processo);
  let escopo = $state(salvo.escopo);
  let inspetor = $state(salvo.inspetor);
  let ordem = $state<Ordem>(salvo.ordem);
  let selecionada = $state<number | null>(salvo.aberta || null);
  let filtrosAbertos = $state(false);

  $effect(() => {
    guardarEstado("blitzes", {
      mes: todasAsDatas ? mesHoje() : periodo,
      todosMeses: todasAsDatas,
      dia,
      busca,
      mostrar,
      processo,
      escopo,
      inspetor,
      ordem,
      aberta: selecionada ?? 0,
    });
  });

  // O dia pertence ao mês: some quando o período muda.
  $effect(() => {
    if (dia && !dia.startsWith(periodo)) dia = "";
  });

  // ---- Dados ----

  let historico = $state.raw<BlitzResumo[]>([]);
  let carregando = $state(false);
  let carregou = $state(false);
  let erro = $state<string | null>(null);

  $effect(() => {
    const alvo = periodo;
    if (ativo) void carregar(alvo);
  });

  // Período cuja lista está na tela. Ao mudar de período a lista anterior sai e entra a tela de carregamento, em vez de
  // mostrar blitzes de outro período (ou "nenhuma blitz") enquanto a nova não chega.
  let periodoCarregado: string | null = null;

  async function carregar(alvo: string) {
    if (periodoCarregado !== alvo) {
      historico = [];
      carregou = false;
    }
    carregando = true;
    erro = null;
    try {
      const lista = await api.blitzes(alvo);
      if (alvo !== periodo) return;
      historico = lista;
      periodoCarregado = alvo;
      carregou = true;
    } catch (falha) {
      if (alvo === periodo) erro = falha instanceof Error ? falha.message : "Não foi possível carregar as blitzes.";
    } finally {
      if (alvo === periodo) carregando = false;
    }
  }

  async function excluir(blitz: BlitzResumo) {
    const pergunta = `Excluir a blitz de ${blitz.prefixo} de ${formatarData(blitz.data)}? O que ela encontrou sai do Controle. Essa ação não pode ser desfeita.`;
    if (!confirm(pergunta)) return;
    try {
      await api.removerBlitz(blitz.id);
      mostrarAviso("ok", "Blitz excluída.");
      selecionada = null;
      await carregar(periodo);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível excluir a blitz.");
    }
  }

  // ---- Textos ----

  const tipos = new Map((materiaisJson as Materiais).tipos.map((tipo) => [tipo.id, tipo.nome]));
  const nomeTipo = (id: string) => tipos.get(id) ?? id;
  const inteiro = (valor: number) => numero.format(valor);
  const plural = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;

  function nomeDoDia(data: string): string {
    const outroAno = data.slice(0, 4) !== dataHoje().slice(0, 4);
    const texto = new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(outroAno ? { year: "numeric" } : {}),
    });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  const diaDaResolucao = (momento: string) => formatarData(diaEmBrasilia(momento));

  // O EPI é registrado por colaborador: o nome dele diz mais que "Só EPI".
  function oQueVerificou(blitz: BlitzResumo): string {
    if (blitz.escopo === "epi" && blitz.colaboradores.length === 1) return `EPI de ${blitz.colaboradores[0]}`;
    return blitz.escopo === "todos" ? "EPI e EPC" : ROTULO_ESCOPO[blitz.escopo];
  }

  // Quantas pendências da blitz ainda estão abertas. Sem o controle ativo no banco, vale o que ela encontrou.
  const abertasDe = (blitz: BlitzResumo) => blitz.pendencias?.abertas ?? blitz.naoConformes;
  // Em dia: nada em aberto, nem aqui nem numa blitz mais nova da equipe onde o mesmo item apareceu de novo.
  const emDia = (blitz: BlitzResumo) => abertasDe(blitz) === 0 && !blitz.pendencias?.repetidas;

  // ---- Filtros ----

  // O mesmo nome aparece com e sem maiúsculas: junta num só.
  const chaveNome = (nome: string | null) => normalizarTexto(nome ?? "").replace(/\s+/g, " ").trim();

  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));

  // O texto de cada blitz é montado uma vez por carga, e não a cada tecla.
  const textos = $derived(
    new Map(
      historico.map((blitz) => [
        blitz.id,
        normalizarTexto(
          [
            blitz.prefixo,
            blitz.inspetor ?? "",
            nomeTipo(blitz.tipoId),
            ...blitz.colaboradores,
            ...blitz.itensNaoConformes.map((item) => item.descricao),
          ].join(" "),
        ),
      ]),
    ),
  );

  interface Filtros {
    mostrar: Mostrar;
    processo: string;
    escopo: string;
    inspetor: string;
    dia: string;
  }

  const filtros = $derived<Filtros>({ mostrar, processo, escopo, inspetor, dia });

  function passa(blitz: BlitzResumo, f: Filtros): boolean {
    if (f.dia && blitz.data.slice(0, 10) !== f.dia) return false;
    if (f.mostrar === "pendencia" && emDia(blitz)) return false;
    if (f.mostrar === "em-dia" && !emDia(blitz)) return false;
    if (f.processo && (blitz.processo ?? "Sem processo") !== f.processo) return false;
    if (f.escopo && blitz.escopo !== f.escopo) return false;
    if (f.inspetor && chaveNome(blitz.inspetor) !== f.inspetor) return false;
    const texto = textos.get(blitz.id) ?? "";
    return palavras.every((palavra) => texto.includes(palavra));
  }

  // Quantas blitzes cada opção traria, mantendo os outros filtros.
  const contarCom = (mudanca: Partial<Filtros>) =>
    historico.reduce((n, blitz) => n + Number(passa(blitz, { ...filtros, ...mudanca })), 0);

  const visiveis = $derived(
    historico
      .filter((blitz) => passa(blitz, filtros))
      // Mesma data: a blitz registrada depois (id maior) fica do lado "mais recente".
      .sort((a, b) => {
        const porData = a.data.localeCompare(b.data) || a.id - b.id;
        return ordem === "antigas" ? porData : -porData;
      }),
  );

  const porDia = $derived.by(() => {
    const grupos: { data: string; blitzes: BlitzResumo[] }[] = [];
    for (const blitz of visiveis) {
      const ultimo = grupos[grupos.length - 1];
      if (ultimo?.data === blitz.data) ultimo.blitzes.push(blitz);
      else grupos.push({ data: blitz.data, blitzes: [blitz] });
    }
    return grupos;
  });

  // A faixa mostra todos os dias, com os outros filtros aplicados.
  const datasDaFaixa = $derived(historico.filter((blitz) => passa(blitz, { ...filtros, dia: "" })).map((blitz) => blitz.data));

  const processos = $derived([...new Set(historico.map((b) => b.processo ?? "Sem processo"))].sort());
  const inspetores = $derived.by(() => {
    const nomes = new Map<string, string>();
    for (const blitz of historico) if (blitz.inspetor) nomes.set(chaveNome(blitz.inspetor), nomes.get(chaveNome(blitz.inspetor)) ?? blitz.inspetor);
    return [...nomes].map(([chave, nome]) => ({ chave, nome })).sort((a, b) => a.chave.localeCompare(b.chave));
  });

  // Um filtro guardado de outro período pode não existir neste: aí ele não vale.
  $effect(() => {
    if (!carregou) return;
    if (processo && !processos.includes(processo)) processo = "";
    if (inspetor && !inspetores.some((i) => i.chave === inspetor)) inspetor = "";
  });

  const filtrosLigados = $derived(Number(processo !== "") + Number(escopo !== "") + Number(inspetor !== ""));
  const temFiltro = $derived(filtrosLigados > 0 || dia !== "" || palavras.length > 0);

  function limparFiltros() {
    processo = "";
    escopo = "";
    inspetor = "";
    dia = "";
    busca = "";
  }

  const resumo = $derived({
    blitzes: visiveis.length,
    equipes: new Set(visiveis.map((blitz) => blitz.prefixo)).size,
    abertas: visiveis.reduce((soma, blitz) => soma + abertasDe(blitz), 0),
  });

  // ---- Lista e blitz aberta ----

  // Largura para a lista e a blitz lado a lado. Abaixo dela, uma de cada vez.
  const larguraDupla = matchMedia("(min-width: 1000px)");
  let ladoALado = $state(larguraDupla.matches);
  $effect(() => {
    const mudou = () => (ladoALado = larguraDupla.matches);
    larguraDupla.addEventListener("change", mudou);
    return () => larguraDupla.removeEventListener("change", mudou);
  });

  // No computador sempre há uma blitz aberta: a escolhida ou, se o filtro a tirou da lista, a primeira.
  const aberta = $derived(visiveis.find((blitz) => blitz.id === selecionada) ?? (ladoALado ? visiveis[0] : undefined));
  const mostrarLista = $derived(ladoALado || !aberta);

  let rolagemDaLista = 0;
  let detalhe: HTMLElement | undefined = $state();
  let tituloDetalhe: HTMLElement | undefined = $state();

  async function abrir(id: number) {
    if (!ladoALado) rolagemDaLista = window.scrollY;
    selecionada = id;
    await tick();
    tituloDetalhe?.focus({ preventScroll: true });
    if (!ladoALado) window.scrollTo(0, 0);
    // No computador só rola se o começo da blitz tiver ficado escondido atrás do cabeçalho.
    else if (detalhe && detalhe.getBoundingClientRect().top < 64) detalhe.scrollIntoView();
  }

  async function voltar() {
    selecionada = null;
    await tick();
    window.scrollTo(0, rolagemDaLista);
  }

  const emAberto = (situacao: SituacaoAtual) => !situacao.resolvidaEm;
  // Sem a situação de agora (controle fora do banco) não dá para saber se ainda falta: sem alerta.
  const temUrgente = (blitz: BlitzResumo) =>
    blitz.pendencias !== undefined &&
    blitz.itensNaoConformes.some((item) => item.prioridade && (item.pessoas?.length ? item.pessoas.some(emAberto) : emAberto(item)));

  const PRIORIDADE = "*prioridade";

  const blocos = $derived.by(() => {
    const mapa = new Map<string, Achado[]>();
    // Prioridade em aberto vai para um bloco só dela, que junta todos os donos.
    for (const achado of aberta ? achadosDaBlitz(aberta) : []) {
      const bloco = achado.urgente ? PRIORIDADE : achado.dono;
      mapa.set(bloco, [...(mapa.get(bloco) ?? []), achado]);
    }
    const espera = (achado: Achado) => Number(Boolean(achado.resolvidaEm || achado.repetidaEm));
    return [...mapa]
      .map(([titulo, itens]) => ({
        titulo: titulo === PRIORIDADE ? "Prioridade: resolva primeiro" : titulo || "Itens da equipe",
        prioridade: titulo === PRIORIDADE,
        daEquipe: titulo === "",
        // O que continua em aberto vem antes.
        itens: itens.sort((a, b) => espera(a) - espera(b) || a.descricao.localeCompare(b.descricao)),
      }))
      .sort((a, b) => Number(b.prioridade) - Number(a.prioridade) || Number(b.daEquipe) - Number(a.daEquipe) || a.titulo.localeCompare(b.titulo));
  });

  // Fotos da blitz numa sequência só: as da inspeção e, depois, as dos itens para troca.
  const fotosDoVisor = $derived.by((): FotoDoVisor[] => {
    if (!aberta) return [];
    const lista = aberta.fotos.flatMap((foto, i) => (foto.url ? [{ url: foto.url, legenda: `${aberta.prefixo}, foto ${i + 1} da inspeção` }] : []));
    for (const bloco of blocos) {
      for (const achado of bloco.itens) {
        if (!achado.foto?.url) continue;
        lista.push({ url: achado.foto.url, legenda: `Para troca: ${achado.descricao}${achado.dono ? `, de ${achado.dono}` : ""}` });
      }
    }
    return lista;
  });

  // ---- PDF ----

  let gerando = $state<"blitz" | "periodo" | null>(null);

  // O gerador só é baixado quando alguém pede um PDF.
  async function baixarPdf(qual: "blitz" | "periodo", gerar: (pdf: typeof import("../pdfResolucoes")) => Promise<File>) {
    if (gerando) return;
    gerando = qual;
    try {
      const arquivo = await gerar(await import("../pdfResolucoes"));
      const url = URL.createObjectURL(arquivo);
      const link = document.createElement("a");
      link.href = url;
      link.download = arquivo.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      mostrarAviso("ok", "PDF baixado.");
    } catch (falha) {
      console.error(falha);
      mostrarAviso("erro", "Não foi possível gerar o PDF. Atualize a página e tente de novo.");
    } finally {
      gerando = null;
    }
  }

  const pdfDaBlitz = (blitz: BlitzResumo) => baixarPdf("blitz", (pdf) => pdf.gerarPdfDaBlitz(blitz, nomeTipo(blitz.tipoId)));

  // O relatório leva exatamente as blitzes que estão na lista, e diz quais filtros valiam.
  function pdfDoPeriodo() {
    const mes = formatarMes(periodo === TODAS_AS_DATAS ? mesHoje() : periodo);
    const nome = dia ? formatarData(dia) : todasAsDatas ? "Todas as datas" : mes.charAt(0).toUpperCase() + mes.slice(1);
    const usados = [
      mostrar === "todas" ? "" : (situacoes.find((s) => s.valor === mostrar)?.rotulo ?? ""),
      processo,
      ESCOPOS.find((e) => e.valor === escopo)?.rotulo ?? "",
      inspetor ? `inspetor ${inspetores.find((i) => i.chave === inspetor)?.nome ?? ""}` : "",
      busca.trim() ? `busca "${busca.trim()}"` : "",
    ].filter(Boolean);
    return baixarPdf("periodo", (pdf) => pdf.gerarPdfDoPeriodo(visiveis, nome, usados));
  }

  let fotoAberta = $state<number | null>(null);

  function verFoto(url: string) {
    const posicao = fotosDoVisor.findIndex((foto) => foto.url === url);
    fotoAberta = posicao < 0 ? null : posicao;
  }

  // Outra blitz na tela (inclusive depois de recarregar a lista): o visor fecha.
  $effect(() => {
    void aberta?.id;
    untrack(() => (fotoAberta = null));
  });

  const situacoes: { valor: Mostrar; rotulo: string }[] = [
    { valor: "todas", rotulo: "Todas" },
    { valor: "pendencia", rotulo: "Com pendência" },
    { valor: "em-dia", rotulo: "Em dia" },
  ];
  const ESCOPOS: { valor: EscopoBlitz; rotulo: string }[] = [
    { valor: "epi", rotulo: "Só EPI" },
    { valor: "epc", rotulo: "Só EPC" },
    { valor: "todos", rotulo: "EPI e EPC juntos" },
  ];
</script>

{#snippet seta(direcao: "avancar" | "voltar")}
  <svg class="icone" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={direcao === "avancar" ? "M7.5 4.5 13 10l-5.5 5.5" : "M12.5 4.5 7 10l5.5 5.5"} />
  </svg>
{/snippet}

{#snippet visto()}
  <svg class="icone" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="m4.5 10.5 3.8 3.8 7.2-8" />
  </svg>
{/snippet}

{#snippet linhaAchado(achado: Achado)}
  <li class="achado" class:alerta-prioridade={achado.urgente}>
    {#if achado.foto}
      {@const url = achado.foto.url}
      {#if url}
        <button type="button" class="achado-foto" aria-label={`Ver a foto da troca: ${achado.descricao}`} onclick={() => verFoto(url)}>
          <img src={url} alt="" loading="lazy" />
        </button>
      {:else}
        <span class="achado-foto sem-foto">Sem foto</span>
      {/if}
    {/if}
    <div class="achado-corpo">
      <span class="achado-nome">{#if achado.urgente}<SinalPrioridade />{/if}{achado.descricao}</span>
      <span class="achado-meta">
        <span class="chip" class:chip-falta={achado.status === "faltante"} class:chip-atencao={achado.status === "troca"}>
          {achado.status === "faltante" ? "Faltante" : "Troca"}{achado.quantidade > 1 ? ` ×${achado.quantidade}` : ""}
        </span>
        {achado.grupo}{achado.urgente ? `, ${achado.dono ? `de ${achado.dono}` : "da equipe"}` : ""}{achado.exigida ? `, a equipe precisa de ${achado.exigida}` : ""}
      </span>
      {#if achado.observacao}<span class="achado-obs">{achado.observacao}</span>{/if}
    </div>
    {#if aberta?.pendencias}
      <span class="achado-estado">
        {#if achado.resolvidaEm}
          <strong class="certo">{@render visto()} Resolvido</strong>
          <span>em {diaDaResolucao(achado.resolvidaEm)}{achado.resolvidaPor ? `, por ${achado.resolvidaPor}` : ""}</span>
        {:else if achado.repetidaEm}
          <strong>Visto de novo</strong>
          <span>{achado.repetidaEm === aberta.data ? "conta na outra blitz deste dia" : `conta na blitz de ${formatarData(achado.repetidaEm)}`}</span>
        {:else}
          <strong class="aberto">Em aberto</strong>
        {/if}
      </span>
    {/if}
  </li>
{/snippet}

<section class="blitzes">
  {#if mostrarLista}
    <header class="topo-pagina">
      <div>
        <h2>Blitzes</h2>
        {#if carregou && historico.length > 0}
          <p aria-live="polite">
            <strong>{plural(resumo.blitzes, "blitz", "blitzes")}</strong> em {plural(resumo.equipes, "equipe", "equipes")},
            {#if resumo.abertas > 0}
              com <strong>{plural(resumo.abertas, "item", "itens")}</strong> ainda em aberto
            {:else}
              sem nada em aberto
            {/if}
          </p>
        {/if}
      </div>
      <div class="acoes-pagina">
        {#if visiveis.length > 0}
          <button type="button" class="botao-secundario" disabled={gerando !== null} onclick={pdfDoPeriodo}>
            {gerando === "periodo" ? "Gerando..." : "Relatório em PDF"}
          </button>
        {/if}
        <a class="botao-secundario" href="/campo/" target="_blank" rel="noopener">Abrir app de campo</a>
        <SeletorPeriodo bind:periodo />
      </div>
    </header>
  {/if}

  {#if erro}
    <div class="mensagem mensagem-erro falha" role="alert">
      <span>{erro}</span>
      <button type="button" class="botao-secundario" onclick={() => carregar(periodo)}>Tentar de novo</button>
    </div>
  {/if}

  {#if carregando && !carregou}
    <Carregando mensagem={todasAsDatas ? "Carregando todas as blitzes..." : `Carregando as blitzes de ${formatarMes(periodo)}...`} linhas={4} />
  {:else if carregou && historico.length === 0}
    <div class="vazio cartao">
      <p>Nenhuma blitz registrada {todasAsDatas ? "ainda" : `em ${formatarMes(periodo)}`}. Elas aparecem aqui assim que são enviadas pelo app de campo.</p>
      {#if !todasAsDatas}
        <button type="button" class="botao-secundario" onclick={() => (periodo = TODAS_AS_DATAS)}>Ver todas as datas</button>
      {/if}
    </div>
  {:else if carregou}
    {#if mostrarLista}
      <FaixaDias bind:periodo bind:dia datas={datasDaFaixa} />

      <div class="filtros" role="search" aria-label="Filtros das blitzes">
        <div class="alternador" role="group" aria-label="Situação de agora">
          {#each situacoes as s (s.valor)}
            <button type="button" aria-pressed={mostrar === s.valor} onclick={() => (mostrar = s.valor)}>
              {s.rotulo} <span class="conta">{inteiro(contarCom({ mostrar: s.valor }))}</span>
            </button>
          {/each}
        </div>
        <input
          type="search"
          class="busca"
          bind:value={busca}
          placeholder="Buscar equipe, pessoa ou material"
          aria-label="Buscar equipe, pessoa ou material"
        />
        <button
          type="button"
          class="botao-secundario alternar-filtros"
          aria-expanded={filtrosAbertos}
          aria-controls="mais-filtros-blitzes"
          onclick={() => (filtrosAbertos = !filtrosAbertos)}
        >
          Filtros{filtrosLigados > 0 ? ` (${filtrosLigados})` : ""}
        </button>
        <div class="mais-filtros" class:recolhidos={!filtrosAbertos} id="mais-filtros-blitzes">
          <select bind:value={processo} aria-label="Processo">
            <option value="">Todos os processos</option>
            {#each processos as p (p)}
              <option value={p}>{p} ({inteiro(contarCom({ processo: p }))})</option>
            {/each}
          </select>
          <select bind:value={escopo} aria-label="O que foi verificado">
            <option value="">EPI e EPC</option>
            {#each ESCOPOS as e (e.valor)}
              <option value={e.valor}>{e.rotulo} ({inteiro(contarCom({ escopo: e.valor }))})</option>
            {/each}
          </select>
          <select bind:value={inspetor} aria-label="Inspetor">
            <option value="">Todos os inspetores</option>
            {#each inspetores as i (i.chave)}
              <option value={i.chave}>{i.nome} ({inteiro(contarCom({ inspetor: i.chave }))})</option>
            {/each}
          </select>
        </div>
        {#if temFiltro}
          <button type="button" class="botao-texto" onclick={limparFiltros}>Limpar filtros</button>
        {/if}
      </div>
    {/if}

    {#if visiveis.length === 0}
      <div class="vazio cartao">
        <p>
          {mostrar === "pendencia" ? "Nenhuma blitz com pendência" : mostrar === "em-dia" ? "Nenhuma blitz em dia" : "Nenhuma blitz"}{temFiltro
            ? " com esses filtros"
            : " neste período"}.
        </p>
        {#if mostrar !== "todas" && contarCom({ mostrar: "todas" }) > 0}
          <button type="button" class="botao-secundario" onclick={() => (mostrar = "todas")}>
            Ver {plural(contarCom({ mostrar: "todas" }), "blitz", "blitzes")} em Todas
          </button>
        {/if}
      </div>
    {:else}
      <div class="paineis">
        {#if mostrarLista}
          <nav class="lista cartao" aria-label="Blitzes por dia">
            <div class="lista-topo">
              <strong>{dia ? `Dia ${formatarData(dia).slice(0, 5)}` : todasAsDatas ? "Todas as datas" : "Todos os dias"}</strong>
              {#if dia}
                <button type="button" class="botao-texto" onclick={() => (dia = "")}>Ver todos</button>
              {/if}
              <select bind:value={ordem} aria-label="Ordem">
                <option value="recentes">Mais recentes</option>
                <option value="antigas">Mais antigas</option>
              </select>
            </div>
            <!-- Outro filtro ou outra ordem: a rolagem recomeça do topo -->
            {#key JSON.stringify([filtros, palavras, ordem])}
              <div class="rolagem">
                {#each porDia as grupo (grupo.data)}
                  <section aria-label={nomeDoDia(grupo.data)}>
                    <h3>{nomeDoDia(grupo.data)} <span class="conta">{inteiro(grupo.blitzes.length)}</span></h3>
                    <ul>
                      {#each grupo.blitzes as blitz (blitz.id)}
                        {@const abertas = abertasDe(blitz)}
                        <li>
                          <button
                            type="button"
                            class="linha"
                            aria-current={ladoALado && blitz.id === aberta?.id ? "true" : undefined}
                            onclick={() => abrir(blitz.id)}
                          >
                            <span class="linha-titulo">
                              {#if temUrgente(blitz)}<SinalPrioridade />{/if}
                              <strong class="prefixo">{blitz.prefixo}</strong>
                              <SeloGrupo prefixo={blitz.prefixo} />
                            </span>
                            <span class="linha-estado">
                              {#if abertas > 0}
                                <span class="aberto">{inteiro(abertas)} em aberto</span>
                              {:else if emDia(blitz)}
                                <span class="certo">{@render visto()} Em dia</span>
                              {:else}
                                <span class="suave" title="Os mesmos itens apareceram numa blitz mais nova da equipe e contam nela">Vista de novo</span>
                              {/if}
                            </span>
                            <span class="linha-meta">
                              {oQueVerificou(blitz)}{blitz.inspetor ? `, por ${blitz.inspetor}` : ""}
                            </span>
                            <span class="linha-seta">{@render seta("avancar")}</span>
                          </button>
                        </li>
                      {/each}
                    </ul>
                  </section>
                {/each}
              </div>
            {/key}
          </nav>
        {/if}

        {#if aberta}
          {@const b = aberta}
          {@const contas = b.pendencias}
          <article class="detalhe cartao" bind:this={detalhe} aria-labelledby="titulo-blitz">
            {#if !ladoALado}
              <button type="button" class="botao-texto voltar" onclick={voltar}>{@render seta("voltar")} Todas as blitzes</button>
            {/if}

            <header class="detalhe-topo">
              <div>
                <h3 id="titulo-blitz" bind:this={tituloDetalhe} tabindex="-1">
                  <span class="prefixo">{b.prefixo}</span>
                  {#if b.processo}<span class="chip">{b.processo}</span>{/if}
                  <SeloGrupo prefixo={b.prefixo} />
                </h3>
                <p>{nomeDoDia(b.data)}{b.inspetor ? `, inspeção de ${b.inspetor}` : ""}</p>
              </div>
              <div class="detalhe-acoes">
                <button type="button" class="botao-secundario" disabled={gerando !== null} onclick={() => pdfDaBlitz(b)}>
                  {gerando === "blitz" ? "Gerando..." : "PDF desta blitz"}
                </button>
                {#if contas && contas.abertas > 0}
                  <button type="button" class="botao" onclick={() => abrirControle({ vista: "equipe", chave: b.prefixo })}>Resolver no Controle</button>
                {/if}
              </div>
            </header>

            {#if b.fotos.length > 0}
              <ul class="fotos">
                {#each b.fotos as foto, posicao (foto.caminho)}
                  {@const url = foto.url}
                  <li>
                    {#if url}
                      <button type="button" aria-label={`Ampliar a foto ${posicao + 1} da inspeção`} onclick={() => verFoto(url)}>
                        <img src={url} alt={`Foto ${posicao + 1} da inspeção de ${b.prefixo}`} loading="lazy" />
                      </button>
                    {:else}
                      <span class="sem-foto">Foto indisponível</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}

            <dl class="dados">
              <div>
                <dt>{b.colaboradores.length > 1 ? "Colaboradores" : blitzDoEncarregado(b.escopo, b.processo) ? "Encarregado" : "Colaborador"}</dt>
                <dd>{b.colaboradores.join(", ")}</dd>
              </div>
              <div>
                <dt>Verificado</dt>
                <dd>
                  {plural(b.totalItens, "item", "itens")} de {b.escopo === "todos" ? "EPI e EPC" : b.escopo.toUpperCase()}{b.naoConformes === 0
                    ? ""
                    : `, ${inteiro(b.naoConformes)} com problema`}{b.naoSeAplica.length > 0 ? `, ${inteiro(b.naoSeAplica.length)} N/A` : ""}
                </dd>
              </div>
              <div>
                <dt>Tipo da equipe</dt>
                <dd>{nomeTipo(b.tipoId)}</dd>
              </div>
              {#if b.fotos.length === 0 || !b.inspetor}
                <div>
                  <dt>Evidência</dt>
                  <dd class="suave">
                    {b.fotos.length === 0 && !b.inspetor ? "Sem fotos e sem inspetor" : b.fotos.length === 0 ? "Sem fotos" : "Sem o nome do inspetor"}, ainda não
                    eram obrigatórios
                  </dd>
                </div>
              {/if}
            </dl>

            {#if b.conforme}
              <div class="tudo-certo">
                <span>{@render visto()}</span>
                <p><strong>Tudo certo.</strong> Nenhuma Troca ou Faltante nesta blitz.</p>
              </div>
            {:else}
              {#if contas}
                {@const total = contas.abertas + contas.resolvidas + contas.repetidas}
                <div class="progresso">
                  <span class="trilho-blitz" aria-hidden="true"><span style:width={`${(contas.resolvidas / total) * 100}%`}></span></span>
                  <p>
                    <strong>{inteiro(contas.resolvidas)} de {plural(total, "pendência resolvida", "pendências resolvidas")}</strong>{contas.repetidas > 0
                      ? `. ${plural(contas.repetidas, "foi vista", "foram vistas")} de novo e ${contas.repetidas === 1 ? "conta" : "contam"} numa blitz mais nova`
                      : ""}
                  </p>
                </div>
              {/if}
              {#each blocos as bloco (bloco.titulo)}
                <section class="bloco" aria-label={bloco.titulo}>
                  <div class="bloco-topo">
                    <h4>{bloco.titulo}</h4>
                    <span class="suave">{plural(bloco.itens.length, "item", "itens")}</span>
                  </div>
                  <ul>
                    {#each bloco.itens as achado (achado.chave)}
                      {@render linhaAchado(achado)}
                    {/each}
                  </ul>
                </section>
              {/each}
            {/if}

            {#if b.naoSeAplica.length > 0}
              <section class="bloco" aria-label="Não se aplica">
                <div class="bloco-topo">
                  <h4>Não se aplica (N/A)</h4>
                  <span class="suave">{plural(b.naoSeAplica.length, "item", "itens")}</span>
                </div>
                <ul class="na">
                  {#each b.naoSeAplica as item (item.itemId)}
                    <li>{item.descricao} <span class="suave">{item.grupo}</span></li>
                  {/each}
                </ul>
              </section>
            {/if}

            {#if podeEditar()}
              <footer class="detalhe-pe">
                <button type="button" class="botao-perigo" onclick={() => excluir(b)}>Excluir blitz</button>
              </footer>
            {/if}
          </article>
        {/if}
      </div>
    {/if}
  {/if}
</section>

<VisorFotos fotos={fotosDoVisor} bind:indice={fotoAberta} />

<style>
  .blitzes {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .blitzes :where(ul, p, dl, dd) {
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
    flex: none;
    width: 18px;
    height: 18px;
  }

  /* A fonte de código só tem o peso médio */
  .blitzes .prefixo {
    font-family: var(--fonte-codigo);
    font-weight: 500;
    letter-spacing: -0.01em;
  }

  .suave {
    color: var(--tinta-suave);
  }

  .aberto {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  .certo {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--ok-texto);
    font-weight: 600;
  }

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .vazio {
    padding: 24px 20px;
    color: var(--tinta-suave);
  }

  .vazio button {
    margin-top: 12px;
  }

  .falha {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
  }

  /* ---------- Topo e filtros ---------- */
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

  .topo-pagina p strong {
    color: var(--tinta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .acoes-pagina {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .acoes-pagina a,
  .acoes-pagina > button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 46px;
    text-decoration: none;
  }

  .detalhe-acoes {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .detalhe-acoes button {
    min-height: 44px;
  }

  .filtros,
  .mais-filtros {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .filtros select,
  .busca {
    height: 44px;
  }

  .filtros select {
    max-width: 230px;
  }

  .busca {
    flex: 1 1 260px;
  }

  .alternar-filtros {
    display: none;
    min-height: 44px;
  }

  /* ---------- Lista por dia ---------- */
  .paineis {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 18px;
  }

  .lista-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    padding: 10px 12px 10px 16px;
    border-bottom: 1px solid var(--borda);
  }

  .lista-topo select {
    min-height: 44px;
    margin-left: auto;
  }

  /* O dia fica à vista enquanto as blitzes dele passam */
  .lista h3 {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 9px 16px;
    background: var(--superficie);
    border-bottom: 1px solid var(--borda);
    font-family: var(--fonte-texto);
    font-size: 0.9rem;
    font-weight: 600;
    letter-spacing: 0;
  }

  .lista section + section h3 {
    border-top: 1px solid var(--borda);
  }

  .lista li + li {
    border-top: 1px solid var(--borda);
  }

  .linha {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 18px;
    align-items: center;
    gap: 3px 10px;
    width: 100%;
    padding: 12px 10px 12px 16px;
    background: none;
    border: 0;
    text-align: left;
    transition: background-color 160ms ease;
  }

  .linha:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  .linha:focus-visible {
    outline-offset: -3px;
  }

  .linha[aria-current="true"] {
    background: var(--primaria-suave);
  }

  .linha-titulo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
  }

  .linha-estado {
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .linha-meta {
    grid-column: 1 / 3;
    grid-row: 2;
    overflow: hidden;
    font-size: 0.88rem;
    color: var(--tinta-suave);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .linha-seta {
    grid-column: 3;
    grid-row: 1 / 3;
    display: grid;
    color: var(--tinta-suave);
  }

  .linha[aria-current="true"] .linha-seta {
    color: var(--primaria-texto);
  }

  /* ---------- Blitz aberta ---------- */
  .detalhe {
    scroll-margin-top: calc(var(--altura-topo) + 16px);
    overflow: hidden;
  }

  .voltar {
    min-height: 44px;
    margin: 8px 8px 0;
  }

  .detalhe-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 20px;
    padding: 18px 20px 16px;
  }

  .voltar + .detalhe-topo {
    padding-top: 6px;
  }

  .detalhe-topo h3 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 1.35rem;
    line-height: 1.2;
  }

  .detalhe-topo h3:focus {
    outline: none;
  }

  .detalhe-topo p {
    margin-top: 6px;
    color: var(--tinta-suave);
  }

  .fotos {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    padding: 0 20px 18px;
  }

  .fotos button,
  .fotos .sem-foto {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    padding: 0;
    overflow: hidden;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: 8px;
    cursor: zoom-in;
  }

  .fotos img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 420ms var(--ease-saida);
  }

  .fotos button:hover img {
    transform: scale(1.03);
  }

  .dados {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 36px;
    padding: 0 20px 18px;
  }

  .dados dt {
    color: var(--tinta-suave);
    font-size: 0.88rem;
  }

  .dados dd {
    font-weight: 500;
  }

  .dados dd.suave {
    font-weight: 400;
  }

  .progresso {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    padding: 0 20px 18px;
  }

  .progresso p {
    color: var(--tinta-suave);
  }

  .progresso strong {
    color: var(--tinta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .trilho-blitz {
    flex: 0 1 220px;
    min-width: 120px;
    height: 8px;
    overflow: hidden;
    background: var(--borda);
    border-radius: 4px;
  }

  .trilho-blitz > span {
    display: block;
    height: 100%;
    background: var(--ok);
    border-radius: 4px;
  }

  .tudo-certo {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 20px;
    border-top: 1px solid var(--borda);
  }

  .tudo-certo > span {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    background: var(--ok-suave);
    border-radius: 50%;
    color: var(--ok-texto);
  }

  .bloco-topo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px 12px;
    min-height: 46px;
    padding: 4px 20px;
    background: var(--superficie);
    border-block: 1px solid var(--borda);
  }

  .bloco-topo h4 {
    margin: 0;
    font-size: 1.05rem;
    letter-spacing: 0.02em;
  }

  .bloco-topo span {
    font-size: 0.9rem;
  }

  .achado {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 20px;
  }

  .achado + :global(.achado) {
    border-top: 1px solid var(--borda);
  }

  .achado-foto {
    flex: none;
    width: 56px;
    height: 56px;
    padding: 0;
    overflow: hidden;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    cursor: zoom-in;
  }

  .achado-foto img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .fotos .sem-foto,
  .achado .sem-foto {
    display: grid;
    place-items: center;
    color: var(--tinta-suave);
    font-size: 0.85rem;
    text-align: center;
    cursor: default;
  }

  .achado-corpo {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .achado-nome {
    font-weight: 500;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .achado-nome :global(svg) {
    margin-right: 6px;
    vertical-align: -5px;
  }

  .achado-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    font-size: 0.88rem;
    color: var(--tinta-suave);
  }

  .achado-obs {
    font-size: 0.9rem;
    line-height: 1.4;
  }

  .achado-estado {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: flex-end;
    max-width: 230px;
    font-size: 0.9rem;
    line-height: 1.4;
    text-align: right;
  }

  .achado-estado strong {
    font-weight: 600;
  }

  .achado-estado > span {
    color: var(--tinta-suave);
    font-size: 0.85rem;
  }

  .blitzes .na {
    padding: 10px 20px;
  }

  .na li {
    padding: 6px 0;
    line-height: 1.4;
  }

  .na .suave {
    margin-left: 6px;
    font-size: 0.88rem;
  }

  .detalhe-pe {
    display: flex;
    justify-content: flex-end;
    padding: 10px 12px;
    border-top: 1px solid var(--borda);
  }

  .detalhe-pe button {
    min-height: 44px;
  }

  /* ---------- Lado a lado: a lista rola sozinha e fica à vista ---------- */
  @media (min-width: 1000px) {
    .paineis {
      grid-template-columns: 380px minmax(0, 1fr);
    }

    .lista {
      position: sticky;
      top: calc(var(--altura-topo) + 16px);
      display: flex;
      flex-direction: column;
      max-height: calc(100dvh - var(--altura-topo) - 32px);
      overflow: hidden;
    }

    .rolagem {
      position: relative;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }
  }

  @media (max-width: 999px) {
    .lista h3 {
      top: var(--altura-topo);
    }
  }

  @media (max-width: 640px) {
    .topo-pagina h2 {
      font-size: 1.8rem;
    }

    .acoes-pagina,
    .alternador {
      display: flex;
      flex: 1 1 100%;
    }

    /* Quem está no celular já tem o app de campo à mão */
    .acoes-pagina a {
      display: none;
    }

    .alternador button {
      flex: 1;
      min-height: 44px;
      padding: 0 6px;
    }

    .busca {
      flex-basis: 160px;
    }

    .alternar-filtros {
      display: block;
    }

    .mais-filtros {
      flex: 1 1 100%;
    }

    .mais-filtros.recolhidos {
      display: none;
    }

    .mais-filtros select {
      flex: 1 1 100%;
      max-width: none;
    }

    .detalhe-topo,
    .fotos,
    .dados,
    .progresso,
    .bloco-topo,
    .achado {
      padding-inline: 16px;
    }

    .detalhe-acoes {
      flex: 1 1 100%;
    }

    .detalhe-acoes button {
      flex: 1 1 45%;
    }

    .fotos {
      gap: 6px;
    }

    .fotos button,
    .fotos .sem-foto {
      aspect-ratio: 1;
    }

    /* A situação desce para baixo do nome */
    .achado {
      flex-wrap: wrap;
      gap: 8px 14px;
    }

    .achado-estado {
      flex: 1 1 100%;
      flex-flow: row wrap;
      gap: 0 6px;
      max-width: none;
      text-align: left;
    }
  }
</style>
