<script lang="ts">
  import { tick, untrack } from "svelte";
  import { api } from "../api";
  import { DIAS_PENDENCIA_ANTIGA, PROCESSOS, alertaDePrioridade } from "../compartilhado";
  import type { AlvoControle, FiltroPendencias, FotoBlitz, Grupo, Pendencia } from "../tipos";
  import { mostrarAviso } from "../avisos.svelte";
  import { baixarPdf } from "../baixarPdf";
  import { podeEditar } from "../sessao.svelte";
  import { dataHoje, formatarData, moeda, normalizarTexto, numero } from "../format";
  import { guardarEstado, lerEstado } from "../estado";
  import { definirPrioridade } from "../prioridade.svelte";
  import Carregando from "./Carregando.svelte";
  import FaixaPrioridade from "./FaixaPrioridade.svelte";
  import ImportarBaixas from "./ImportarBaixas.svelte";
  import MultaControle from "./MultaControle.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";
  import SinalPrioridade from "./SinalPrioridade.svelte";

  interface Props {
    ativo: boolean;
    // Equipe ou material que outra aba pediu para abrir. Cada pedido é um objeto novo.
    alvo?: AlvoControle | null;
  }

  let { ativo, alvo = null }: Props = $props();

  // A página é uma lista à esquerda e, à direita, os itens do que foi escolhido nela. A lista é de equipes ("o que falta
  // nesta equipe?") ou de materiais ("quem precisa deste material?"). Os filtros são os mesmos para os dois lados.
  type Vista = "equipe" | "material";
  type Ordem = "quantidade" | "antigas" | "valor" | "nome";

  const LIMITE_DIAS = DIAS_PENDENCIA_ANTIGA;

  // O que o usuário estava vendo volta igual ao recarregar.
  const salvo = lerEstado("controle", {
    vista: "equipe" as Vista,
    selecionada: null as string | null,
    ordem: "quantidade" as Ordem,
    mostrar: "abertas" as FiltroPendencias,
    busca: "",
    filtroProcesso: "",
    filtroStatus: "" as "" | Pendencia["status"],
    filtroGrupo: "" as "" | Grupo,
    soAntigas: false,
    soPrioridade: false,
  });

  let vista = $state<Vista>(salvo.vista);
  // Prefixo da equipe ou código do material. Nulo: no computador vale o primeiro da lista; no celular, só a lista.
  let selecionada = $state<string | null>(salvo.selecionada);
  let ordem = $state<Ordem>(salvo.ordem);
  let mostrar = $state<FiltroPendencias>(salvo.mostrar);
  let busca = $state(salvo.busca);
  let filtroProcesso = $state(salvo.filtroProcesso);
  let filtroStatus = $state<"" | Pendencia["status"]>(salvo.filtroStatus);
  let filtroGrupo = $state<"" | Grupo>(salvo.filtroGrupo);
  let soAntigas = $state(salvo.soAntigas);
  let soPrioridade = $state(salvo.soPrioridade);

  $effect(() => {
    guardarEstado("controle", {
      vista,
      selecionada,
      ordem,
      mostrar,
      busca,
      filtroProcesso,
      filtroStatus,
      filtroGrupo,
      soAntigas,
      soPrioridade,
    });
  });

  // ---- Dados ----

  // Sempre carrega tudo e filtra aqui: trocar de filtro ou de equipe não espera o servidor.
  let pendencias = $state.raw<Pendencia[]>([]);
  // Fotos de evidência da inspeção, pelo código da blitz.
  let evidencias = $state.raw<Record<number, FotoBlitz[]>>({});
  let carregou = $state(false);
  let carregando = $state(false);
  let erro = $state<string | null>(null);

  async function carregar() {
    carregando = true;
    erro = null;
    try {
      const lista = await api.pendencias("todas");
      pendencias = lista.pendencias;
      evidencias = lista.evidencias ?? {};
      hoje = meioDia(dataHoje());
      carregou = true;
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível carregar as pendências.";
    } finally {
      carregando = false;
    }
  }

  $effect(() => {
    if (ativo) carregar();
  });

  const aberta = (p: Pendencia) => p.resolvidaEm === null;
  // Material de altíssima importância ainda em aberto: fica no topo de tudo, em alerta.
  const urgente = (p: Pendencia) => p.prioridade && aberta(p);
  const alerta = $derived(alertaDePrioridade(pendencias));

  // O menu mostra o mesmo alerta, e some assim que a última é resolvida aqui.
  $effect(() => {
    if (carregou) definirPrioridade(alerta);
  });

  const valorDe = (p: Pendencia) => p.preco * p.quantidade;
  const inteiro = (valor: number) => numero.format(valor);
  const plural = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;

  const meioDia = (dia: string) => Date.parse(`${dia.slice(0, 10)}T12:00:00`);
  // Atualizado a cada carga, para a página aberta de um dia para o outro não errar a idade.
  let hoje = $state(untrack(() => meioDia(dataHoje())));
  const diasDesde = (dia: string) => Math.max(0, Math.round((hoje - meioDia(dia)) / 86_400_000));

  function textoIdade(dia: string): string {
    const dias = diasDesde(dia);
    return dias === 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
  }

  // A resolução vem com hora, em UTC: mostra o dia no horário de Brasília.
  const diaDaResolucao = (momento: string) =>
    new Date(momento).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

  // ---- Filtros ----

  interface Filtros {
    mostrar: FiltroPendencias;
    processo: string;
    status: "" | Pendencia["status"];
    grupo: "" | Grupo;
    antigas: boolean;
    prioridade: boolean;
  }

  const filtros = $derived<Filtros>({
    mostrar,
    processo: filtroProcesso,
    status: filtroStatus,
    grupo: filtroGrupo,
    antigas: soAntigas,
    prioridade: soPrioridade,
  });

  // A busca vale para equipe, colaborador e material. Cada palavra precisa aparecer, em qualquer ordem:
  // "jackson souza" encontra "Jackson Kentelly Marculino de Souza".
  const palavras = $derived(normalizarTexto(busca).trim().split(/\s+/).filter(Boolean));
  const textos = $derived(
    new Map(pendencias.map((p) => [p.chave, normalizarTexto(`${p.prefixo} ${p.descricao} ${p.colaborador ?? ""}`)])),
  );
  const achadas = $derived(
    palavras.length === 0
      ? pendencias
      : pendencias.filter((p) => palavras.every((palavra) => textos.get(p.chave)!.includes(palavra))),
  );

  function passa(p: Pendencia, f: Filtros): boolean {
    if (f.mostrar === "abertas" && !aberta(p)) return false;
    if (f.mostrar === "resolvidas" && aberta(p)) return false;
    if (f.processo && p.processo !== f.processo) return false;
    if (f.status && p.status !== f.status) return false;
    if (f.grupo && p.grupo !== f.grupo) return false;
    if (f.prioridade && !p.prioridade) return false;
    // "Há mais de 15 dias" só faz sentido para o que ainda está em aberto.
    if (f.antigas && f.mostrar !== "resolvidas" && !(aberta(p) && diasDesde(p.data) > LIMITE_DIAS)) return false;
    return true;
  }

  const visiveis = $derived(achadas.filter((p) => passa(p, filtros)));

  // Quantos itens cada opção de filtro traria, mantendo os outros filtros como estão.
  const contarCom = (mudanca: Partial<Filtros>) => {
    const f = { ...filtros, ...mudanca };
    return achadas.reduce((soma, p) => soma + Number(passa(p, f)), 0);
  };

  const temFiltro = $derived(
    palavras.length > 0 || filtroProcesso !== "" || filtroStatus !== "" || filtroGrupo !== "" || soAntigas || soPrioridade,
  );

  // No celular os filtros rápidos ficam recolhidos atrás de um botão, que diz quantos estão ligados.
  let filtrosAbertos = $state(false);
  const filtrosLigados = $derived([filtroProcesso, filtroStatus, filtroGrupo, soAntigas, soPrioridade].filter(Boolean).length);

  // Lista vazia: talvez o que se procura já tenha sido resolvido (ou ainda não).
  const outraSituacao = $derived<FiltroPendencias>(mostrar === "abertas" ? "resolvidas" : "abertas");

  function limparFiltros() {
    busca = "";
    filtroProcesso = "";
    filtroStatus = "";
    filtroGrupo = "";
    soAntigas = false;
    soPrioridade = false;
  }

  function verPrioridade() {
    limparFiltros();
    mostrar = "abertas";
    soPrioridade = true;
    selecionada = null;
  }

  const resumo = $derived({
    itens: visiveis.length,
    equipes: new Set(visiveis.map((p) => p.prefixo)).size,
    valor: visiveis.reduce((soma, p) => soma + valorDe(p), 0),
  });

  // ---- Lista da esquerda ----

  const chaveDe = (p: Pendencia, v: Vista = vista) => (v === "equipe" ? p.prefixo : String(p.itemId));

  interface Linha {
    chave: string;
    titulo: string;
    processo: string | null;
    grupo: Grupo;
    abertas: number;
    urgentes: number;
    itens: number;
    valor: number;
    // Data da blitz mais antiga entre os itens mostrados.
    desde: string;
    equipes: Set<string>;
    // Colaboradores achados pela busca, para a linha mostrar por que a equipe apareceu.
    pessoas: Set<string>;
  }

  const linhas = $derived.by((): Linha[] => {
    const mapa = new Map<string, Linha>();
    for (const p of visiveis) {
      const chave = chaveDe(p);
      let linha = mapa.get(chave);
      if (!linha) {
        linha = {
          chave,
          titulo: vista === "equipe" ? p.prefixo : p.descricao,
          processo: p.processo,
          grupo: p.grupo,
          abertas: 0,
          urgentes: 0,
          itens: 0,
          valor: 0,
          desde: p.data,
          equipes: new Set(),
          pessoas: new Set(),
        };
        mapa.set(chave, linha);
      }
      linha.itens += 1;
      if (aberta(p)) linha.abertas += 1;
      if (urgente(p)) linha.urgentes += 1;
      linha.valor += valorDe(p);
      linha.equipes.add(p.prefixo);
      if (p.data < linha.desde) linha.desde = p.data;
      if (palavras.length > 0 && p.colaborador) {
        const nome = normalizarTexto(p.colaborador);
        if (palavras.some((palavra) => palavra.length > 2 && nome.includes(palavra))) linha.pessoas.add(p.colaborador);
      }
    }
    const porNome = (a: Linha, b: Linha) => a.titulo.localeCompare(b.titulo);
    const comparar: Record<Ordem, (a: Linha, b: Linha) => number> = {
      quantidade: (a, b) => b.itens - a.itens || porNome(a, b),
      antigas: (a, b) => a.desde.localeCompare(b.desde) || b.itens - a.itens || porNome(a, b),
      valor: (a, b) => b.valor - a.valor || porNome(a, b),
      nome: porNome,
    };
    // Quem tem prioridade em aberto vem antes, em qualquer ordem escolhida.
    return [...mapa.values()].sort((a, b) => Number(b.urgentes > 0) - Number(a.urgentes > 0) || comparar[ordem](a, b));
  });

  // Largura para a lista e os itens lado a lado. Abaixo dela, um de cada vez.
  const larguraDupla = matchMedia("(min-width: 1000px)");
  let ladoALado = $state(larguraDupla.matches);
  $effect(() => {
    const mudou = () => (ladoALado = larguraDupla.matches);
    larguraDupla.addEventListener("change", mudou);
    return () => larguraDupla.removeEventListener("change", mudou);
  });

  // O cabeçalho do sistema fica preso no topo e pode ter uma ou duas linhas: a lista para logo abaixo dele.
  let alturaTopo = $state(60);
  $effect(() => {
    const topo = document.querySelector("header.topo");
    if (!topo) return;
    const observador = new ResizeObserver(() => (alturaTopo = Math.round(topo.getBoundingClientRect().height)));
    observador.observe(topo);
    return () => observador.disconnect();
  });

  const atual = $derived(selecionada ?? (ladoALado ? (linhas[0]?.chave ?? null) : null));
  const mostrarLista = $derived(ladoALado || atual === null);

  let marcadas = $state<string[]>([]);
  let rolagemDaLista = 0;
  let detalhe: HTMLElement | undefined = $state();
  let tituloDetalhe: HTMLElement | undefined = $state();

  async function escolher(chave: string) {
    if (mostrarLista && !ladoALado) rolagemDaLista = window.scrollY;
    selecionada = chave;
    marcadas = [];
    fecharUltimaAcao();
    await tick();
    tituloDetalhe?.focus({ preventScroll: true });
    if (!ladoALado) window.scrollTo(0, 0);
    // No computador só rola se o começo dos itens tiver ficado escondido atrás do cabeçalho.
    else if (detalhe && detalhe.getBoundingClientRect().top < alturaTopo) detalhe.scrollIntoView();
  }

  async function voltarParaLista() {
    selecionada = null;
    marcadas = [];
    fecharUltimaAcao();
    await tick();
    window.scrollTo(0, rolagemDaLista);
  }

  function trocarVista(nova: Vista) {
    if (nova === vista) return;
    vista = nova;
    selecionada = null;
    marcadas = [];
    fecharUltimaAcao();
  }

  // Mudou um filtro: a seleção de itens some e, se a equipe escolhida saiu da lista, vale a primeira.
  // Resolver itens não passa por aqui: a equipe que ficou sem pendência continua na tela.
  const assinaturaFiltros = $derived(JSON.stringify([filtros, palavras]));
  let assinaturaAnterior = untrack(() => assinaturaFiltros);
  $effect(() => {
    const assinatura = assinaturaFiltros;
    untrack(() => {
      if (assinatura === assinaturaAnterior) return;
      assinaturaAnterior = assinatura;
      marcadas = [];
      if (carregou && selecionada !== null && !linhas.some((linha) => linha.chave === selecionada)) selecionada = null;
    });
  });

  // Chegou por um atalho: mostra o que foi pedido, sem filtros antigos no caminho.
  $effect(() => {
    const pedido = alvo;
    if (!pedido) return;
    untrack(() => {
      limparFiltros();
      mostrar = "abertas";
      soAntigas = pedido.antigas ?? false;
      soPrioridade = pedido.prioridade ?? false;
      vista = pedido.vista;
      selecionada = pedido.chave ?? null;
      marcadas = [];
      fecharUltimaAcao();
    });
  });

  // ---- Itens da direita ----

  // Tudo da equipe (ou do material), sem os filtros: cabeçalho, progresso e aviso do que os filtros escondem.
  const daSelecao = $derived(atual === null ? [] : pendencias.filter((p) => chaveDe(p) === atual));
  const itens = $derived(atual === null ? [] : visiveis.filter((p) => chaveDe(p) === atual));

  // A escolha salva pode não existir mais (a blitz foi excluída): volta para a lista.
  $effect(() => {
    if (carregou && selecionada !== null && daSelecao.length === 0) selecionada = null;
  });

  const cabeca = $derived.by(() => {
    const primeira = daSelecao[0];
    if (!primeira) return null;
    const abertas = daSelecao.filter(aberta);
    const ultimaData = daSelecao.reduce((maior, p) => (p.data > maior ? p.data : maior), "");
    const inspetores = new Set(daSelecao.filter((p) => p.data === ultimaData && p.inspetor).map((p) => p.inspetor!));
    return {
      titulo: vista === "equipe" ? primeira.prefixo : primeira.descricao,
      processo: primeira.processo,
      grupo: primeira.grupo,
      total: daSelecao.length,
      abertas: abertas.length,
      resolvidas: daSelecao.length - abertas.length,
      unidades: abertas.reduce((soma, p) => soma + p.quantidade, 0),
      equipes: new Set(abertas.map((p) => p.prefixo)).size,
      ultimaData,
      inspetor: [...inspetores].join(", "),
    };
  });

  // Em aberto desta escolha que os filtros estão escondendo.
  const escondidas = $derived(
    mostrar === "resolvidas" ? 0 : daSelecao.filter(aberta).length - itens.filter(aberta).length,
  );

  interface Bloco {
    chave: string;
    titulo: string;
    itens: Pendencia[];
    prioridade?: boolean;
  }

  // Na equipe, primeiro o que é prioridade e está em aberto; depois, um bloco para os itens da equipe e um por pessoa,
  // em ordem fixa (não muda enquanto se resolve). Resolvida, a prioridade volta para o bloco de quem ela é.
  // No material, um bloco só: cada linha já diz a equipe e a pessoa.
  const blocos = $derived.by((): Bloco[] => {
    const ordenar = (lista: Pendencia[]) =>
      lista.sort(
        (a, b) =>
          Number(!aberta(a)) - Number(!aberta(b)) ||
          a.data.localeCompare(b.data) ||
          a.prefixo.localeCompare(b.prefixo) ||
          a.descricao.localeCompare(b.descricao),
      );
    if (itens.length === 0) return [];
    if (vista === "material") return [{ chave: "", titulo: "Quem precisa", itens: ordenar([...itens]) }];
    const mapa = new Map<string, Pendencia[]>();
    const urgentes = itens.filter(urgente);
    for (const p of itens) if (!urgente(p)) mapa.set(p.colaborador ?? "", [...(mapa.get(p.colaborador ?? "") ?? []), p]);
    return [
      ...(urgentes.length > 0 ? [{ chave: "*prioridade", titulo: "Prioridade: resolva primeiro", itens: ordenar(urgentes), prioridade: true }] : []),
      ...[...mapa]
        .sort(([a], [b]) => Number(a !== "") - Number(b !== "") || a.localeCompare(b))
        .map(([chave, lista]) => ({ chave, titulo: chave || "Itens da equipe", itens: ordenar(lista) })),
    ];
  });

  const fotosDaEquipe = $derived.by(() => {
    if (vista !== "equipe") return [];
    const blitzes = new Map<number, { id: number; data: string; inspetor: string | null }>();
    for (const p of daSelecao) {
      if (evidencias[p.blitzId]?.length) blitzes.set(p.blitzId, { id: p.blitzId, data: p.data, inspetor: p.inspetor });
    }
    return [...blitzes.values()]
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)
      .map((blitz) => ({ ...blitz, fotos: evidencias[blitz.id] }));
  });

  const proxima = $derived(linhas.find((linha) => linha.chave !== atual && linha.abertas > 0) ?? null);

  // ---- Seleção e resolução ----

  const abertasDo = (lista: Pendencia[]) => lista.filter(aberta).map((p) => p.chave);
  const marcadasNaTela = $derived(itens.filter((p) => marcadas.includes(p.chave) && aberta(p)));

  function alternarMarca(chave: string) {
    marcadas = marcadas.includes(chave) ? marcadas.filter((c) => c !== chave) : [...marcadas, chave];
  }

  function alternarBloco(bloco: Bloco) {
    const chaves = abertasDo(bloco.itens);
    const todas = chaves.every((chave) => marcadas.includes(chave));
    marcadas = todas ? marcadas.filter((c) => !chaves.includes(c)) : [...new Set([...marcadas, ...chaves])];
  }

  // Pendências com a gravação em andamento, para travar o botão e evitar clique duplo.
  let ocupadas = $state<string[]>([]);
  // A última ação fica à mão para desfazer.
  let ultimaAcao = $state<{ chaves: string[]; resolvida: boolean } | null>(null);
  let relogioAcao: ReturnType<typeof setTimeout> | undefined;
  const TEMPO_DESFAZER_MS = 15_000;
  const LOTE_GRAVACAO = 6;

  function fecharUltimaAcao() {
    clearTimeout(relogioAcao);
    ultimaAcao = null;
  }

  async function gravar(chaves: string[], resolvida: boolean, desfazendo = false) {
    const alvo = chaves.filter((chave) => !ocupadas.includes(chave));
    if (alvo.length === 0) return;
    // Fixa a equipe na tela: sem isto, resolver o último item do primeiro da lista pularia para outra equipe.
    selecionada = atual;
    ocupadas = [...ocupadas, ...alvo];
    fecharUltimaAcao();

    const feitas = new Map<string, { resolvidaEm: string | null; resolvidaPor: string | null }>();
    let falha: unknown = null;
    for (let inicio = 0; inicio < alvo.length; inicio += LOTE_GRAVACAO) {
      const respostas = await Promise.allSettled(
        alvo.slice(inicio, inicio + LOTE_GRAVACAO).map((chave) => api.resolverPendencia(chave, resolvida)),
      );
      for (const resposta of respostas) {
        if (resposta.status === "fulfilled") feitas.set(resposta.value.chave, resposta.value);
        else falha = resposta.reason;
      }
    }

    // Atualiza só o que mudou, sem buscar a lista inteira de novo.
    pendencias = pendencias.map((p) => {
      const nova = feitas.get(p.chave);
      return nova ? { ...p, resolvidaEm: nova.resolvidaEm, resolvidaPor: nova.resolvidaPor } : p;
    });
    ocupadas = ocupadas.filter((chave) => !alvo.includes(chave));
    marcadas = marcadas.filter((chave) => !feitas.has(chave));

    if (falha) {
      const motivo = falha instanceof Error ? falha.message : "Tente de novo.";
      mostrarAviso("erro", `${plural(alvo.length - feitas.size, "item não foi atualizado", "itens não foram atualizados")}. ${motivo}`);
    }
    if (feitas.size > 0) {
      if (desfazendo) mostrarAviso("ok", "Ação desfeita.");
      else {
        ultimaAcao = { chaves: [...feitas.keys()], resolvida };
        relogioAcao = setTimeout(() => (ultimaAcao = null), TEMPO_DESFAZER_MS);
      }
    }
    // O botão clicado saiu da tela junto com o item: o foco volta para o título, sem rolar.
    await tick();
    if (document.activeElement === document.body) tituloDetalhe?.focus({ preventScroll: true });
  }

  // ---- Exportação ----

  let exportando = $state(false);

  async function exportar() {
    exportando = true;
    try {
      const arquivo = await api.exportarPendencias(mostrar);
      const url = URL.createObjectURL(arquivo);
      const link = document.createElement("a");
      link.href = url;
      link.download = `pendencias-paes-${new Date().toISOString().slice(0, 10)}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível exportar.");
    } finally {
      exportando = false;
    }
  }

  // PDF do que está na tela, com os filtros usados: a lista inteira ou só a equipe (ou o material) aberta.
  let gerando = $state<"lista" | "selecao" | null>(null);

  async function pedirPdf(qual: "lista" | "selecao") {
    if (gerando) return;
    gerando = qual;
    const usados = [
      soPrioridade ? "prioridade" : "",
      filtroStatus === "faltante" ? "só faltantes" : filtroStatus === "troca" ? "só trocas" : "",
      soAntigas && mostrar !== "resolvidas" ? `há mais de ${LIMITE_DIAS} dias` : "",
      filtroGrupo ? `só ${filtroGrupo}` : "",
      filtroProcesso,
      busca.trim() ? `busca "${busca.trim()}"` : "",
    ].filter(Boolean);
    await baixarPdf(async () => {
      const pdf = await import("../pdfControle");
      return qual === "lista" ? pdf.gerarPdfDoControle(visiveis, vista, usados) : pdf.gerarPdfDaSelecao(itens, vista, usados);
    });
    gerando = null;
  }

  const situacoes: { valor: FiltroPendencias; rotulo: string }[] = [
    { valor: "abertas", rotulo: "Em aberto" },
    { valor: "resolvidas", rotulo: "Resolvidas" },
    { valor: "todas", rotulo: "Todas" },
  ];
</script>

{#snippet seta(direcao: "voltar" | "avancar")}
  <svg class="icone" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={direcao === "voltar" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} />
  </svg>
{/snippet}

{#snippet visto()}
  <svg class="icone" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="m4.5 10.5 3.8 3.8 7.2-8" />
  </svg>
{/snippet}

<!-- Um item: o que é, de quando, quanto vale e o botão que resolve. -->
{#snippet linhaItem(p: Pendencia)}
  {@const nome = vista === "equipe" ? p.descricao : `${p.prefixo}, ${p.colaborador ?? "item da equipe"}`}
  {@const ocupada = ocupadas.includes(p.chave)}
  <li class="item" class:alerta-prioridade={urgente(p)} class:marcado={marcadas.includes(p.chave)} class:sem-caixa={!podeEditar()}>
    {#if podeEditar()}
      {#if aberta(p)}
        <label class="caixa">
          <input
            type="checkbox"
            checked={marcadas.includes(p.chave)}
            disabled={ocupada}
            onchange={() => alternarMarca(p.chave)}
            aria-label={`Selecionar ${nome}`}
          />
        </label>
      {:else}
        <span class="caixa caixa-feita">{@render visto()}</span>
      {/if}
    {/if}

    <div class="item-corpo">
      {#if vista === "equipe"}
        <p class="item-nome">
          {#if urgente(p)}<SinalPrioridade />{/if}
          {p.descricao}
        </p>
      {:else}
        <p class="item-nome">
          {#if urgente(p)}<SinalPrioridade />{/if}
          <strong class="prefixo">{p.prefixo}</strong>
          <span>{p.colaborador ?? "Item da equipe"}</span>
        </p>
      {/if}
      <p class="item-meta">
        <span class="chip" class:chip-falta={p.status === "faltante"} class:chip-atencao={p.status === "troca"}>
          {p.status === "faltante" ? "Faltante" : "Troca"}
        </span>
        {#if vista === "equipe"}<span>{p.grupo}{urgente(p) ? `, ${p.colaborador ? `de ${p.colaborador}` : "da equipe"}` : ""}</span>{/if}
        <span>Blitz de {formatarData(p.data)}{p.inspetor ? `, por ${p.inspetor}` : ""}</span>
      </p>
      {#if p.observacao}
        <p class="item-obs">“{p.observacao}”</p>
      {/if}
    </div>

    {#if p.foto?.url}
      <a class="item-foto" href={p.foto.url} target="_blank" rel="noopener" aria-label={`Abrir a foto da troca: ${nome}`}>
        <img src={p.foto.url} alt={`Foto da troca: ${nome}`} loading="lazy" />
      </a>
    {/if}

    <div class="item-valor">
      <strong>{p.preco > 0 ? moeda.format(valorDe(p)) : "Sem preço"}</strong>
      <span>{plural(p.quantidade, "unidade", "unidades")}</span>
    </div>

    <div class="item-acao">
      {#if p.resolvidaEm}
        <p class="item-feito">
          Resolvida em {diaDaResolucao(p.resolvidaEm)}{p.resolvidaPor ? `, por ${p.resolvidaPor}` : ""}
        </p>
        {#if podeEditar()}
          <button type="button" class="botao-texto" disabled={ocupada} onclick={() => gravar([p.chave], false)}>
            {ocupada ? "Reabrindo..." : "Reabrir"}
          </button>
        {/if}
      {:else}
        <span class="idade" class:antiga={diasDesde(p.data) > LIMITE_DIAS}>{textoIdade(p.data)}</span>
        {#if podeEditar()}
          <button
            type="button"
            class="botao-secundario resolver"
            disabled={ocupada}
            aria-label={`Resolver ${nome}`}
            onclick={() => gravar([p.chave], true)}
          >
            {@render visto()}
            {ocupada ? "Salvando..." : "Resolver"}
          </button>
        {/if}
      {/if}
    </div>
  </li>
{/snippet}

{#snippet planilhas()}
  {#if podeEditar()}
    <ImportarBaixas aoAplicar={carregar} />
  {/if}
  <button class="botao-secundario" type="button" onclick={() => pedirPdf("lista")} disabled={gerando !== null || visiveis.length === 0}>
    {gerando === "lista" ? "Gerando..." : "Relatório em PDF"}
  </button>
  <button class="botao-secundario" type="button" onclick={exportar} disabled={exportando || !carregou}>
    {exportando ? "Exportando..." : "Exportar planilha"}
  </button>
{/snippet}

<section class="controle" style:--altura-cabecalho={`${alturaTopo}px`}>
  {#if mostrarLista}
    <header class="topo-pagina">
      <div>
        <h2>Controle de pendências</h2>
        {#if carregou}
          <p aria-live="polite">
            <strong>{plural(resumo.itens, "item", "itens")}</strong>
            {mostrar === "abertas" ? "em aberto" : mostrar === "resolvidas" ? (resumo.itens === 1 ? "resolvido" : "resolvidos") : "no total"}
            em {plural(resumo.equipes, "equipe", "equipes")}, somando <strong>{moeda.format(resumo.valor)}</strong>
          </p>
        {/if}
      </div>
      <div class="acoes-pagina">
        <MultaControle {pendencias} {carregou} />
        {#if ladoALado}{@render planilhas()}{/if}
      </div>
    </header>
  {/if}

  {#if erro}
    <div class="mensagem mensagem-erro falha" role="alert">
      <span>{erro}</span>
      <button type="button" class="botao-secundario" onclick={carregar}>Tentar de novo</button>
    </div>
  {/if}

  {#if carregando && !carregou}
    <Carregando mensagem="Carregando as pendências..." linhas={4} />
  {:else if carregou && pendencias.length === 0}
    <p class="vazio">Nenhuma Troca ou Faltante registrada ainda. Elas aparecem aqui assim que uma blitz é enviada.</p>
  {:else if carregou}
    {#if mostrarLista}
      {#if alerta.itens > 0 && !soPrioridade}
        <FaixaPrioridade {alerta} botao="Ver só a prioridade" acao={verPrioridade} />
      {/if}

      <div class="filtros" role="search" aria-label="Filtros das pendências">
        <div class="filtros-linha">
          <div class="alternador" role="group" aria-label="Situação">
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
            aria-controls="filtros-rapidos"
            onclick={() => (filtrosAbertos = !filtrosAbertos)}
          >
            Filtros{filtrosLigados > 0 ? ` (${filtrosLigados})` : ""}
          </button>
        </div>
        <div class="filtros-linha" class:recolhida={!filtrosAbertos} id="filtros-rapidos">
          <div class="fichas" role="group" aria-label="Filtros rápidos">
            <button type="button" class="ficha" aria-pressed={soPrioridade} onclick={() => (soPrioridade = !soPrioridade)}>
              Prioridade <span class="conta">{inteiro(contarCom({ prioridade: true }))}</span>
            </button>
            <button type="button" class="ficha" aria-pressed={filtroStatus === "faltante"} onclick={() => (filtroStatus = filtroStatus === "faltante" ? "" : "faltante")}>
              Faltante <span class="conta">{inteiro(contarCom({ status: "faltante" }))}</span>
            </button>
            <button type="button" class="ficha" aria-pressed={filtroStatus === "troca"} onclick={() => (filtroStatus = filtroStatus === "troca" ? "" : "troca")}>
              Troca <span class="conta">{inteiro(contarCom({ status: "troca" }))}</span>
            </button>
            {#if mostrar !== "resolvidas"}
              <button type="button" class="ficha" aria-pressed={soAntigas} onclick={() => (soAntigas = !soAntigas)}>
                Há mais de {LIMITE_DIAS} dias <span class="conta">{inteiro(contarCom({ antigas: true }))}</span>
              </button>
            {/if}
          </div>
          <select bind:value={filtroGrupo} aria-label="Grupo de material">
            <option value="">EPI e EPC</option>
            <option value="EPI">Só EPI ({inteiro(contarCom({ grupo: "EPI" }))})</option>
            <option value="EPC">Só EPC ({inteiro(contarCom({ grupo: "EPC" }))})</option>
          </select>
          <select bind:value={filtroProcesso} aria-label="Processo">
            <option value="">Todos os processos</option>
            {#each PROCESSOS as processo (processo)}
              <option value={processo}>{processo} ({inteiro(contarCom({ processo }))})</option>
            {/each}
          </select>
          {#if temFiltro}
            <button type="button" class="botao-texto" onclick={limparFiltros}>Limpar filtros</button>
          {/if}
        </div>
      </div>
    {/if}

    <div class="paineis">
      {#if mostrarLista}
        <nav class="lista" aria-label={vista === "equipe" ? "Equipes" : "Materiais"}>
          <div class="lista-topo">
            <div class="alternador" role="group" aria-label="Organizar por">
              <button type="button" aria-pressed={vista === "equipe"} onclick={() => trocarVista("equipe")}>Por equipe</button>
              <button type="button" aria-pressed={vista === "material"} onclick={() => trocarVista("material")}>Por material</button>
            </div>
            <label class="ordem">
              <span class="sr-only">Ordenar a lista</span>
              <select bind:value={ordem}>
                <option value="quantidade">Mais itens</option>
                <option value="antigas">Mais antigas</option>
                <option value="valor">Maior valor</option>
                <option value="nome">Nome (A a Z)</option>
              </select>
            </label>
          </div>

          {#if linhas.length === 0}
            <div class="vazio">
              <p>{mostrar === "abertas" ? "Nada em aberto" : mostrar === "resolvidas" ? "Nada resolvido" : "Nenhuma pendência"}{temFiltro ? " com esses filtros" : ""}.</p>
              {#if mostrar !== "todas" && contarCom({ mostrar: outraSituacao }) > 0}
                <button type="button" class="botao-secundario" onclick={() => (mostrar = outraSituacao)}>
                  Ver {plural(contarCom({ mostrar: outraSituacao }), "item", "itens")} em {outraSituacao === "abertas" ? "Em aberto" : "Resolvidas"}
                </button>
              {/if}
              {#if temFiltro}
                <button type="button" class="botao-texto" onclick={limparFiltros}>Limpar filtros</button>
              {/if}
            </div>
          {:else}
            <ul>
              {#each linhas as linha (linha.chave)}
                <li>
                  <button
                    type="button"
                    class="linha"
                    class:alerta-prioridade={linha.urgentes > 0}
                    aria-current={ladoALado && linha.chave === atual ? "true" : undefined}
                    onclick={() => escolher(linha.chave)}
                  >
                    <span class="linha-titulo">
                      {#if linha.urgentes > 0}<SinalPrioridade />{/if}
                      {#if vista === "equipe"}
                        <strong class="prefixo">{linha.titulo}</strong>
                        <SeloGrupo prefixo={linha.titulo} />
                      {:else}
                        <strong>{linha.titulo}</strong>
                      {/if}
                    </span>
                    <strong class="linha-conta">{inteiro(linha.itens)}</strong>
                    <span class="linha-meta">
                      {#if vista === "equipe"}
                        {linha.processo ?? "Sem processo"}
                      {:else}
                        {linha.grupo}, {plural(linha.equipes.size, "equipe", "equipes")}
                      {/if}
                      {#if linha.abertas > 0}
                        <span class="idade" class:antiga={diasDesde(linha.desde) > LIMITE_DIAS}>{textoIdade(linha.desde)}</span>
                      {/if}
                    </span>
                    <span class="linha-valor">{moeda.format(linha.valor)}</span>
                    {#if linha.pessoas.size > 0}
                      <span class="linha-pessoas">
                        {[...linha.pessoas].slice(0, 3).join(", ")}{linha.pessoas.size > 3 ? ` e mais ${linha.pessoas.size - 3}` : ""}
                      </span>
                    {/if}
                    <span class="linha-seta">{@render seta("avancar")}</span>
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        </nav>
      {/if}

      {#if cabeca && atual !== null}
        <section class="detalhe" bind:this={detalhe} aria-labelledby="titulo-detalhe">
          {#if !ladoALado}
            <button type="button" class="botao-texto voltar" onclick={voltarParaLista}>
              {@render seta("voltar")}
              {vista === "equipe" ? "Todas as equipes" : "Todos os materiais"}
            </button>
          {/if}

          <header class="detalhe-topo">
            <h3 id="titulo-detalhe" bind:this={tituloDetalhe} tabindex="-1">
              <span class:prefixo={vista === "equipe"}>{cabeca.titulo}</span>
              {#if vista === "equipe"}
                {#if cabeca.processo}<span class="chip">{cabeca.processo}</span>{/if}
                <SeloGrupo prefixo={cabeca.titulo} />
              {:else}
                <span class="chip" class:chip-epi={cabeca.grupo === "EPI"} class:chip-epc={cabeca.grupo === "EPC"}>{cabeca.grupo}</span>
              {/if}
            </h3>
            <p>
              {#if vista === "equipe"}
                Última blitz em {formatarData(cabeca.ultimaData)}{cabeca.inspetor ? `, por ${cabeca.inspetor}` : ""}
              {:else if cabeca.abertas > 0}
                {plural(cabeca.unidades, "unidade necessária", "unidades necessárias")} em {plural(cabeca.equipes, "equipe", "equipes")}
              {:else}
                Nenhuma equipe precisa deste material agora
              {/if}
            </p>
            <div class="progresso">
              <span class="progresso-trilho" aria-hidden="true">
                <span style:width={`${(cabeca.resolvidas / cabeca.total) * 100}%`}></span>
              </span>
              <span>{inteiro(cabeca.resolvidas)} de {plural(cabeca.total, "item resolvido", "itens resolvidos")}</span>
            </div>
            {#if itens.length > 0}
              <button type="button" class="botao-secundario detalhe-pdf" disabled={gerando !== null} onclick={() => pedirPdf("selecao")}>
                {gerando === "selecao" ? "Gerando..." : vista === "equipe" ? "PDF desta equipe" : "PDF deste material"}
              </button>
            {/if}
          </header>

          {#if fotosDaEquipe.length > 0}
            <details class="fotos">
              <summary>Fotos das inspeções <span class="conta">{fotosDaEquipe.length}</span></summary>
              <ul class="fotos-blitzes">
                {#each fotosDaEquipe as blitz (blitz.id)}
                  <li>
                    <p>{formatarData(blitz.data)}{blitz.inspetor ? `, por ${blitz.inspetor}` : ""}</p>
                    <div class="fotos-fila">
                      {#each blitz.fotos as foto, posicao (foto.caminho)}
                        {#if foto.url}
                          <a href={foto.url} target="_blank" rel="noopener">
                            <img src={foto.url} alt={`Foto ${posicao + 1} da inspeção de ${formatarData(blitz.data)}`} loading="lazy" />
                          </a>
                        {:else}
                          <span class="foto-indisponivel">Foto indisponível</span>
                        {/if}
                      {/each}
                    </div>
                  </li>
                {/each}
              </ul>
            </details>
          {/if}

          {#if escondidas > 0}
            <p class="escondidas">
              Os filtros escondem {plural(escondidas, "item em aberto", "itens em aberto")}
              {vista === "equipe" ? "desta equipe" : "deste material"}.
              <button type="button" class="botao-texto" onclick={limparFiltros}>Limpar filtros</button>
            </p>
          {/if}

          {#if itens.length === 0 && cabeca.abertas === 0}
            <div class="concluido">
              <span class="concluido-icone">{@render visto()}</span>
              <p><strong>Tudo resolvido.</strong> {vista === "equipe" ? "Esta equipe não tem" : "Este material não tem"} mais nada em aberto.</p>
              {#if proxima}
                {@const alvo = proxima}
                <button type="button" class="botao" onclick={() => escolher(alvo.chave)}>
                  {vista === "equipe" ? `Ir para ${alvo.titulo}` : "Próximo material"} ({inteiro(alvo.abertas)})
                </button>
              {/if}
            </div>
          {:else if itens.length === 0 && escondidas === 0}
            <p class="vazio">Nada resolvido aqui ainda.</p>
          {/if}

          {#each blocos as bloco (bloco.chave)}
            {@const chaves = abertasDo(bloco.itens)}
            {@const nMarcadas = chaves.filter((chave) => marcadas.includes(chave)).length}
            <section class="bloco" aria-label={bloco.titulo}>
              <div class="bloco-topo" class:critico={bloco.prioridade}>
                {#if podeEditar() && chaves.length > 0}
                  <label class="caixa">
                    <input
                      type="checkbox"
                      checked={nMarcadas === chaves.length}
                      indeterminate={nMarcadas > 0 && nMarcadas < chaves.length}
                      onchange={() => alternarBloco(bloco)}
                      aria-label={`Selecionar todos: ${bloco.titulo}`}
                    />
                  </label>
                {/if}
                <h4>{bloco.titulo}</h4>
                <span class="bloco-soma">
                  {plural(bloco.itens.length, "item", "itens")}, {moeda.format(bloco.itens.reduce((soma, p) => soma + valorDe(p), 0))}
                </span>
              </div>
              <ul>
                {#each bloco.itens as p (p.chave)}
                  {@render linhaItem(p)}
                {/each}
              </ul>
            </section>
          {/each}

          {#if marcadasNaTela.length > 0}
            <div class="barra" role="region" aria-label="Itens selecionados">
              <p>
                <strong>{plural(marcadasNaTela.length, "selecionado", "selecionados")}</strong>
                <span>{moeda.format(marcadasNaTela.reduce((soma, p) => soma + valorDe(p), 0))}</span>
              </p>
              <button type="button" class="botao-texto" onclick={() => (marcadas = [])}>Cancelar</button>
              <button
                type="button"
                class="botao"
                disabled={ocupadas.length > 0}
                onclick={() => gravar(marcadasNaTela.map((p) => p.chave), true)}
              >
                {ocupadas.length > 0 ? "Salvando..." : "Resolver"}
              </button>
            </div>
          {:else if ultimaAcao}
            {@const acao = ultimaAcao}
            <div class="barra" role="status">
              <p>
                <strong>
                  {acao.resolvida
                    ? plural(acao.chaves.length, "item resolvido", "itens resolvidos")
                    : plural(acao.chaves.length, "item reaberto", "itens reabertos")}
                </strong>
              </p>
              <button type="button" class="botao-secundario" onclick={() => gravar(acao.chaves, !acao.resolvida, true)}>Desfazer</button>
            </div>
          {/if}
        </section>
      {/if}
    </div>

    <!-- Tela estreita: as planilhas são coisa de computador e ficam depois da lista, para ela começar mais cedo -->
    {#if !ladoALado && mostrarLista}
      <div class="acoes-pagina">{@render planilhas()}</div>
    {/if}
  {/if}
</section>

<style>
  .controle {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .controle ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .controle p {
    margin: 0;
  }

  .icone {
    flex: none;
    width: 18px;
    height: 18px;
  }

  /* A fonte de código só tem o peso médio; mais que isso o navegador engrossa a letra à força */
  .controle .prefixo {
    font-family: var(--fonte-codigo);
    font-weight: 500;
    letter-spacing: -0.01em;
  }

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .vazio {
    padding: 20px;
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

  /* ---------- Topo ---------- */
  .topo-pagina {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px 20px;
  }

  .topo-pagina h2 {
    margin: 0;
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

  .acoes-pagina :global(.botao-secundario) {
    min-height: 44px;
  }

  /* ---------- Filtros ---------- */
  .filtros {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .filtros-linha {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .filtros select,
  .busca {
    min-height: 44px;
  }

  .busca {
    flex: 1 1 280px;
  }

  .alternar-filtros {
    display: none;
    min-height: 44px;
  }

  /* Filtros que ligam e desligam */
  .fichas {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ficha {
    min-height: 44px;
    padding: 0 14px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    font-weight: 500;
    cursor: pointer;
    transition: border-color 160ms ease, background-color 160ms ease;
  }

  .ficha:hover {
    border-color: var(--borda-forte);
  }

  .ficha[aria-pressed="true"] {
    background: var(--primaria-suave);
    border-color: var(--primaria-texto);
  }

  /* ---------- Lista e itens ---------- */
  .paineis {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 18px;
  }

  .lista,
  .detalhe {
    min-width: 0;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .lista-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px;
    border-bottom: 1px solid var(--borda);
  }

  .lista-topo .alternador button {
    padding: 0 10px;
  }

  .ordem select {
    min-height: 44px;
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
    cursor: pointer;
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

  /* O fundo pisca, então quem está escolhida (ou marcada) se reconhece pelo contorno */
  .linha.alerta-prioridade[aria-current="true"],
  .item.alerta-prioridade.marcado {
    box-shadow: inset 0 0 0 2px var(--primaria-texto);
  }

  .bloco-topo.critico h4 {
    color: var(--falta-texto);
  }

  .item-nome :global(svg) {
    margin-right: 6px;
    vertical-align: -5px;
  }

  .linha-titulo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
    line-height: 1.3;
  }

  .linha-titulo strong {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .linha-conta {
    font-size: 1.15rem;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .linha-meta,
  .linha-valor,
  .linha-pessoas {
    grid-row: 2;
    font-size: 0.88rem;
    color: var(--tinta-suave);
  }

  .linha-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
  }

  .linha-valor {
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .linha-pessoas {
    grid-row: 3;
    grid-column: 1 / 3;
    color: var(--tinta);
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

  .idade.antiga {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  /* ---------- Itens ---------- */
  .detalhe {
    scroll-margin-top: calc(var(--altura-cabecalho) + 16px);
  }

  .voltar {
    margin: 8px 8px 0;
    min-height: 44px;
  }

  .detalhe-topo {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 16px;
    padding: 18px 20px;
  }

  .detalhe-topo > * {
    grid-column: 1;
  }

  .detalhe-pdf {
    grid-column: 2;
    grid-row: 1 / span 2;
    align-self: start;
    min-height: 44px;
  }

  @media (max-width: 640px) {
    .detalhe-topo {
      grid-template-columns: minmax(0, 1fr);
    }

    .detalhe-pdf {
      grid-column: 1;
      grid-row: auto;
      margin-top: 6px;
    }
  }

  .voltar + .detalhe-topo {
    padding-top: 6px;
  }

  .detalhe-topo h3 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin: 0;
    font-size: 1.5rem;
    line-height: 1.2;
  }

  .detalhe-topo h3 .prefixo {
    font-size: 1.35rem;
  }

  .detalhe-topo h3:focus {
    outline: none;
  }

  .detalhe-topo p {
    color: var(--tinta-suave);
  }

  .progresso {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 4px;
    font-size: 0.9rem;
    color: var(--tinta-suave);
  }

  .progresso-trilho {
    flex: 0 1 220px;
    height: 6px;
    overflow: hidden;
    background: var(--borda);
    border-radius: 3px;
  }

  .progresso-trilho > span {
    display: block;
    height: 100%;
    background: var(--ok);
    transition: width 220ms var(--ease-saida);
  }

  .fotos,
  .escondidas {
    padding: 0 20px 14px;
  }

  .fotos summary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    color: var(--primaria-texto);
    font-weight: 600;
    cursor: pointer;
  }

  .fotos-blitzes {
    display: flex;
    flex-wrap: wrap;
    gap: 14px 28px;
  }

  .fotos-blitzes p {
    margin-bottom: 6px;
    font-size: 0.9rem;
    color: var(--tinta-suave);
  }

  .fotos-fila {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .fotos-fila img,
  .foto-indisponivel {
    display: block;
    width: 104px;
    height: 104px;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .foto-indisponivel {
    display: grid;
    place-items: center;
    text-align: center;
    font-size: 0.85rem;
    color: var(--tinta-suave);
  }

  .escondidas {
    color: var(--tinta-suave);
  }

  .bloco-topo {
    display: flex;
    align-items: center;
    gap: 4px 12px;
    min-height: 48px;
    padding: 4px 20px;
    background: var(--superficie);
    border-block: 1px solid var(--borda);
  }

  .bloco-topo h4 {
    margin: 0;
    font-size: 1.05rem;
    letter-spacing: 0.02em;
  }

  .bloco-soma {
    margin-left: auto;
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--tinta-suave);
  }

  .item {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr) auto 110px 208px;
    align-items: center;
    gap: 4px 14px;
    padding: 12px 20px;
    transition: background-color 160ms ease;
  }

  .item.sem-caixa {
    grid-template-columns: minmax(0, 1fr) auto 110px 208px;
  }

  .item + .item {
    border-top: 1px solid var(--borda);
  }

  .item.marcado {
    background: var(--primaria-suave);
  }

  /* A área de toque passa do desenho da caixa */
  .caixa {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin: 0 -10px;
    cursor: pointer;
  }

  .caixa input {
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--primaria);
    cursor: inherit;
  }

  .caixa-feita {
    color: var(--ok-texto);
    cursor: default;
  }

  .item-corpo {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .item-nome {
    font-weight: 500;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .item-nome .prefixo {
    margin-right: 8px;
    font-size: 0.95em;
  }

  .item-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    font-size: 0.88rem;
    color: var(--tinta-suave);
  }

  .item-obs {
    font-size: 0.9rem;
    line-height: 1.4;
  }

  .item-foto {
    grid-column: 3;
  }

  .item.sem-caixa .item-foto {
    grid-column: 2;
  }

  .item-foto img {
    display: block;
    width: 52px;
    height: 52px;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .item-valor {
    grid-column: -3;
    display: flex;
    flex-direction: column;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .item-valor strong {
    font-weight: 600;
  }

  .item-valor span {
    font-size: 0.85rem;
    color: var(--tinta-suave);
  }

  .item-acao {
    grid-column: -2;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px 12px;
    font-size: 0.9rem;
    color: var(--tinta-suave);
  }

  .item-feito {
    font-size: 0.85rem;
    line-height: 1.35;
    text-align: right;
  }

  .resolver {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    color: var(--tinta);
    font-weight: 600;
  }

  .concluido {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 24px 20px;
    border-top: 1px solid var(--borda);
  }

  .concluido-icone {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    background: var(--ok-suave);
    border-radius: 50%;
    color: var(--ok-texto);
  }

  /* Seleção em lote ou desfazer: acompanha a rolagem no pé dos itens */
  .barra {
    position: sticky;
    bottom: 12px;
    z-index: 4;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px 12px;
    margin: 12px;
    padding: 10px 10px 10px 16px;
    background: var(--superficie);
    border: 1px solid var(--borda-forte);
    border-radius: var(--raio);
    box-shadow: var(--sombra-envio);
  }

  .barra p {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    margin-right: auto;
    font-variant-numeric: tabular-nums;
  }

  .barra p span {
    color: var(--tinta-suave);
  }

  .barra button {
    min-height: 44px;
  }

  /* ---------- Lado a lado: a lista rola sozinha e fica à vista ---------- */
  @media (min-width: 1000px) {
    .paineis {
      grid-template-columns: 360px minmax(0, 1fr);
    }

    .lista {
      position: sticky;
      top: calc(var(--altura-cabecalho) + 16px);
      display: flex;
      flex-direction: column;
      max-height: calc(100dvh - var(--altura-cabecalho) - 32px);
      overflow: hidden;
    }

    .lista ul {
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }
  }

  /* ---------- Colunas estreitas: valor e botão descem para baixo do nome ---------- */
  @media (max-width: 1240px) {
    .item,
    .item.sem-caixa {
      grid-template-columns: 24px minmax(0, 1fr) auto;
      align-items: start;
      padding-inline: 16px;
    }

    .item.sem-caixa {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .caixa {
      margin-top: -10px;
    }

    .bloco-topo .caixa {
      margin-top: 0;
    }

    .item-corpo {
      grid-column: 2 / -1;
    }

    .item-foto,
    .item-valor {
      grid-column: 2;
    }

    .item.sem-caixa .item-corpo {
      grid-column: 1 / -1;
    }

    .item.sem-caixa .item-foto,
    .item.sem-caixa .item-valor {
      grid-column: 1;
    }

    .item-foto {
      grid-row: 2;
      margin-top: 4px;
    }

    .item-valor {
      grid-row: 3;
      flex-direction: row;
      flex-wrap: wrap;
      align-content: center;
      align-items: baseline;
      gap: 0 8px;
      min-height: 44px;
      text-align: left;
    }

    .item-acao {
      grid-column: -2;
      grid-row: 3;
    }
  }

  @media (max-width: 640px) {
    .topo-pagina h2 {
      font-size: 1.8rem;
    }

    .alternador {
      display: flex;
      flex: 1 1 100%;
    }

    .alternador button {
      flex: 1;
      min-height: 44px;
      padding: 0 6px;
    }

    .lista-topo {
      flex-wrap: nowrap;
    }

    .lista-topo .alternador {
      flex: 1 1 auto;
      min-width: 0;
    }

    .lista-topo .alternador button {
      padding: 0 4px;
    }

    .busca {
      flex-basis: 160px;
    }

    .alternar-filtros {
      display: block;
    }

    .filtros-linha.recolhida {
      display: none;
    }

    .filtros select {
      flex: 1 1 140px;
    }

    .detalhe-topo {
      padding-inline: 16px;
    }

    .fotos,
    .escondidas {
      padding-inline: 16px;
    }

    .bloco-topo {
      padding-inline: 16px;
    }

    .item,
    .item.sem-caixa {
      column-gap: 12px;
    }

    .item-acao {
      flex-wrap: wrap;
    }

    .barra p {
      flex-direction: column;
    }

    /* A barra de abas do app fica no rodapé: a de seleção para logo acima */
    .barra {
      bottom: calc(70px + env(safe-area-inset-bottom));
    }
  }
</style>
