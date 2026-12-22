<script lang="ts">
  import { tick } from "svelte";
  import { api } from "../api";
  import { PROCESSOS } from "../compartilhado";
  import type { FiltroPendencias, FotoBlitz, Grupo, Pendencia } from "../tipos";
  import { cascata } from "../actions/animar";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";
  import { formatarData, moeda, normalizarTexto, numero } from "../format";
  import { numeroAnimado } from "../actions/animar";
  import Termometro from "./Termometro.svelte";
  import Carregando from "./Carregando.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";
  import ImportarBaixas from "./ImportarBaixas.svelte";
  import { gerarImagem, gerarVideo, salvarArquivo, videoDisponivel } from "../imagemMulta";
  import { guardarEstado, lerEstado } from "../estado";

  interface Props {
    ativo: boolean;
  }

  let { ativo }: Props = $props();

  // Multa fixa por item faltante ou com pendência de troca, só para exibição.
  const VALOR_MULTA = 1000;
  let multaAberta = $state(false);

  // Fecha a explicação ao clicar fora do bloco da multa ou ao apertar Esc.
  function cliqueFora(evento: MouseEvent) {
    if (multaAberta && !(evento.target as HTMLElement).closest(".multa")) multaAberta = false;
  }

  // Arte da multa para o WhatsApp: imagem (PNG) ou vídeo animado (MP4), salvos em Downloads.
  // O vídeo leva uns 6 segundos, porque é gravado em tempo real.
  let gerandoArte = $state<"imagem" | "video" | null>(null);
  const podeGravarVideo = videoDisponivel();

  async function baixarArte(tipo: "imagem" | "video") {
    if (gerandoArte) return;
    gerandoArte = tipo;
    const dados = {
      faltantes: multa.faltantes,
      trocas: multa.trocas,
      resolvidos: multa.resolvidos,
      valorMulta: VALOR_MULTA,
    };
    try {
      const arquivo = tipo === "imagem" ? await gerarImagem(dados) : await gerarVideo(dados);
      mostrarAviso("ok", `${tipo === "imagem" ? "Imagem salva" : "Vídeo salvo"} em Downloads: ${arquivo.name}`);
      await salvarArquivo(arquivo);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível gerar o arquivo.");
    } finally {
      gerandoArte = null;
    }
  }

  function teclaMulta(evento: KeyboardEvent) {
    if (multaAberta && evento.key === "Escape") multaAberta = false;
  }

  // O que o usuário estava vendo: equipe aberta, filtros e painéis abertos. Volta igual ao recarregar.
  const salvo = lerEstado("controle", {
    equipeAberta: null as string | null,
    mostrar: "abertas" as FiltroPendencias,
    busca: "",
    filtroProcesso: "",
    filtroStatus: "" as "" | "troca" | "faltante",
    filtroGrupo: "" as "" | "EPI" | "EPC",
    valoresAbertos: [] as string[],
    membrosAbertos: [] as string[],
  });

  // Duas etapas: a lista de equipes e, só depois de entrar numa equipe, os membros e os itens dela.
  let equipeAberta = $state<string | null>(salvo.equipeAberta);

  // Filtros. "Mostrar", a busca e o processo valem nas duas etapas; situação e grupo, só dentro da equipe.
  let mostrar = $state<FiltroPendencias>(salvo.mostrar);
  let busca = $state(salvo.busca);
  let filtroProcesso = $state(salvo.filtroProcesso);
  let filtroStatus = $state<"" | "troca" | "faltante">(salvo.filtroStatus);
  let filtroGrupo = $state<"" | "EPI" | "EPC">(salvo.filtroGrupo);

  $effect(() => {
    guardarEstado("controle", {
      equipeAberta,
      mostrar,
      busca,
      filtroProcesso,
      filtroStatus,
      filtroGrupo,
      valoresAbertos,
      membrosAbertos,
    });
  });

  // Sempre carrega tudo e filtra aqui: assim cada linha mostra, ao mesmo tempo, o que está aberto e o que já foi resolvido.
  let pendencias = $state<Pendencia[]>([]);
  // Fotos de evidência da inspeção, pelo código da blitz.
  let evidencias = $state<Record<number, FotoBlitz[]>>({});
  let carregando = $state(false);
  let carregou = $state(false);
  let erro = $state<string | null>(null);
  let exportando = $state(false);
  // Pendências com a ação em andamento, para travar o botão e evitar clique duplo.
  let ocupadas = $state<string[]>([]);
  let tituloEquipe: HTMLElement | undefined = $state();

  async function carregar() {
    carregando = true;
    erro = null;
    try {
      const lista = await api.pendencias("todas");
      pendencias = lista.pendencias;
      evidencias = lista.evidencias ?? {};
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

  const termo = $derived(normalizarTexto(busca).trim());

  // Multa: VALOR_MULTA por item faltante ou com troca, em todas as equipes (os filtros da tela não entram).
  // "Em aberto" são os itens ainda pendentes; "resolvidos" são as multas já tratadas.
  const multa = $derived.by(() => {
    let faltantes = 0;
    let trocas = 0;
    let resolvidos = 0;
    for (const p of pendencias) {
      if (p.status !== "faltante" && p.status !== "troca") continue;
      if (p.resolvidaEm !== null) {
        resolvidos += 1;
        continue;
      }
      if (p.status === "faltante") faltantes += 1;
      else trocas += 1;
    }
    const itens = faltantes + trocas;
    // Itens representados no termômetro: faltantes e trocas em aberto mais os resolvidos.
    const representados = itens + resolvidos;
    const sobreRepresentados = (valor: number) => (representados > 0 ? (valor / representados) * 100 : 0);
    return {
      faltantes,
      trocas,
      itens,
      resolvidos,
      representados,
      total: itens * VALOR_MULTA,
      valorResolvidos: resolvidos * VALOR_MULTA,
      percentualFaltante: sobreRepresentados(faltantes),
      percentualTroca: sobreRepresentados(trocas),
      percentualResolvidos: sobreRepresentados(resolvidos),
    };
  });

  const inteiro = (valor: number) => numero.format(Math.round(valor));

  // A busca vale para equipe, colaborador e material. Cada palavra digitada precisa aparecer, em qualquer ordem:
  // "jackson souza" encontra "Jackson Kentelly Marculino de Souza".
  const palavras = $derived(termo.split(/\s+/).filter(Boolean));
  const contemPalavras = (texto: string) => {
    const normalizado = normalizarTexto(texto);
    return palavras.every((palavra) => normalizado.includes(palavra));
  };
  const casaBusca = (p: Pendencia) => contemPalavras(`${p.prefixo} ${p.descricao} ${p.colaborador ?? ""}`);

  const aberta = (p: Pendencia) => p.resolvidaEm === null;

  // Valor em aberto de um material, por situação: é o que o detalhe separa entre EPI e EPC.
  interface LinhaValor {
    status: "troca" | "faltante";
    grupo: Grupo;
    itemId: number;
    descricao: string;
    quantidade: number;
    valor: number;
    semPreco: boolean;
  }

  // Os números que aparecem em toda linha e no total: em aberto, Faltante, Troca e resolvidas, mais o valor (R$) de Faltante e Troca.
  // O valor de uma pendência é o preço do catálogo × a quantidade, e só entra o que está em aberto, como as contagens.
  interface Metricas {
    abertas: number;
    faltantes: number;
    trocas: number;
    resolvidas: number;
    valorFaltante: number;
    valorTroca: number;
    linhas: Map<string, LinhaValor>;
  }

  const zerar = (): Metricas => ({
    abertas: 0,
    faltantes: 0,
    trocas: 0,
    resolvidas: 0,
    valorFaltante: 0,
    valorTroca: 0,
    linhas: new Map(),
  });

  function somarLinha(linhas: Map<string, LinhaValor>, nova: LinhaValor) {
    const chave = `${nova.status}|${nova.grupo}|${nova.itemId}`;
    const atual = linhas.get(chave);
    if (atual) {
      atual.quantidade += nova.quantidade;
      atual.valor += nova.valor;
    } else {
      linhas.set(chave, { ...nova });
    }
  }

  function contar(metricas: Metricas, p: Pendencia) {
    if (aberta(p)) {
      const valor = p.preco * p.quantidade;
      metricas.abertas += 1;
      if (p.status === "faltante") {
        metricas.faltantes += 1;
        metricas.valorFaltante += valor;
      } else {
        metricas.trocas += 1;
        metricas.valorTroca += valor;
      }
      somarLinha(metricas.linhas, {
        status: p.status,
        grupo: p.grupo,
        itemId: p.itemId,
        descricao: p.descricao,
        quantidade: p.quantidade,
        valor,
        semPreco: p.preco <= 0,
      });
    } else {
      metricas.resolvidas += 1;
    }
  }

  function somar(linhas: Metricas[]): Metricas {
    const total = zerar();
    for (const linha of linhas) {
      total.abertas += linha.abertas;
      total.faltantes += linha.faltantes;
      total.trocas += linha.trocas;
      total.resolvidas += linha.resolvidas;
      total.valorFaltante += linha.valorFaltante;
      total.valorTroca += linha.valorTroca;
      for (const l of linha.linhas.values()) somarLinha(total.linhas, l);
    }
    return total;
  }

  // Detalhe do valor: Faltante e Troca, cada um separado em EPI e EPC, com os materiais de cada grupo.
  function detalharValores(m: Metricas) {
    return (["faltante", "troca"] as const).map((status) => ({
      status,
      rotulo: status === "faltante" ? "Faltante" : "Troca",
      valor: status === "faltante" ? m.valorFaltante : m.valorTroca,
      grupos: (["EPI", "EPC"] as const)
        .map((grupo) => {
          const itens = [...m.linhas.values()]
            .filter((l) => l.status === status && l.grupo === grupo)
            .sort((a, b) => b.valor - a.valor || a.descricao.localeCompare(b.descricao));
          return {
            grupo,
            itens,
            quantidade: itens.reduce((soma, l) => soma + l.quantidade, 0),
            valor: itens.reduce((soma, l) => soma + l.valor, 0),
          };
        })
        .filter((g) => g.itens.length > 0),
    }));
  }

  // Painéis de valores abertos: "total", "total-equipe" e "equipe:<prefixo>".
  let valoresAbertos = $state<string[]>(salvo.valoresAbertos);

  const valoresAberto = (id: string) => valoresAbertos.includes(id);

  function alternarValores(id: string) {
    valoresAbertos = valoresAberto(id) ? valoresAbertos.filter((v) => v !== id) : [...valoresAbertos, id];
  }

  // ---- Etapa 1: equipes ----
  interface ResumoEquipe extends Metricas {
    prefixo: string;
    processo: string | null;
    ultimaData: string;
    // Colaboradores cujo nome casou com a busca, para a linha mostrar por que a equipe apareceu.
    encontrados: string[];
  }

  const equipes = $derived.by((): ResumoEquipe[] => {
    const mapa = new Map<string, ResumoEquipe>();
    for (const p of pendencias) {
      if (filtroProcesso && p.processo !== filtroProcesso) continue;
      if (!casaBusca(p)) continue;
      const resumo =
        mapa.get(p.prefixo) ?? { ...zerar(), prefixo: p.prefixo, processo: p.processo, ultimaData: "", encontrados: [] };
      contar(resumo, p);
      if (p.data > resumo.ultimaData) resumo.ultimaData = p.data;
      if (palavras.length > 0 && p.colaborador && contemPalavras(p.colaborador) && !resumo.encontrados.includes(p.colaborador)) {
        resumo.encontrados.push(p.colaborador);
      }
      mapa.set(p.prefixo, resumo);
    }
    return [...mapa.values()]
      .filter((e) => (mostrar === "todas" ? true : mostrar === "abertas" ? e.abertas > 0 : e.resolvidas > 0))
      .sort((a, b) => b.abertas - a.abertas || a.prefixo.localeCompare(b.prefixo));
  });

  const totalEquipes = $derived(somar(equipes));

  // ---- Etapa 2: membros da equipe aberta, cada um com os totais; os itens só aparecem ao abrir o membro ----
  interface GrupoMembro extends Metricas {
    // Nome do colaborador; vazio para os itens que são da equipe (EPC e EPI sem colaborador).
    chave: string;
    nome: string;
    itens: Pendencia[];
  }

  let membrosAbertos = $state<string[]>(salvo.membrosAbertos);

  const gruposDaEquipe = $derived.by((): GrupoMembro[] => {
    const mapa = new Map<string, GrupoMembro>();
    for (const p of pendencias) {
      if (p.prefixo !== equipeAberta) continue;
      if (filtroStatus && p.status !== filtroStatus) continue;
      if (filtroGrupo && p.grupo !== filtroGrupo) continue;
      if (!casaBusca(p)) continue;
      const chave = p.colaborador ?? "";
      const grupo = mapa.get(chave) ?? { ...zerar(), chave, nome: p.colaborador ?? "Itens da equipe", itens: [] };
      contar(grupo, p);
      grupo.itens.push(p);
      mapa.set(chave, grupo);
    }
    return [...mapa.values()]
      .filter((g) => (mostrar === "todas" ? true : mostrar === "abertas" ? g.abertas > 0 : g.resolvidas > 0))
      .sort((a, b) => b.abertas - a.abertas || a.nome.localeCompare(b.nome));
  });

  const totalGrupos = $derived(somar(gruposDaEquipe));

  // Dentro do membro aberto, os itens seguem o filtro "Mostrar".
  const itensDoGrupo = (grupo: GrupoMembro) =>
    grupo.itens.filter((p) => (mostrar === "todas" ? true : mostrar === "abertas" ? aberta(p) : !aberta(p)));

  const membroAberto = (chave: string) => membrosAbertos.includes(chave);

  function alternarMembro(chave: string) {
    membrosAbertos = membroAberto(chave) ? membrosAbertos.filter((c) => c !== chave) : [...membrosAbertos, chave];
  }

  const todosAbertos = $derived(gruposDaEquipe.length > 0 && gruposDaEquipe.every((g) => membroAberto(g.chave)));

  function alternarTodos() {
    membrosAbertos = todosAbertos ? [] : gruposDaEquipe.map((g) => g.chave);
  }

  // Blitz da equipe que têm fotos de evidência, da mais recente para a mais antiga.
  const evidenciasDaEquipe = $derived.by(() => {
    const blitzes = new Map<number, { id: number; data: string; inspetor: string | null }>();
    for (const p of pendencias) {
      if (p.prefixo === equipeAberta && evidencias[p.blitzId]?.length) {
        blitzes.set(p.blitzId, { id: p.blitzId, data: p.data, inspetor: p.inspetor });
      }
    }
    return [...blitzes.values()]
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)
      .map((blitz) => ({ ...blitz, fotos: evidencias[blitz.id] }));
  });

  const dadosDaEquipe = $derived.by(() => {
    const dela = pendencias.filter((p) => p.prefixo === equipeAberta);
    const ultimaData = dela.reduce((maior, p) => (p.data > maior ? p.data : maior), "");
    // Quem fez a inspeção da blitz mais recente da equipe. Blitz antigas não têm o nome.
    const inspetores = [...new Set(dela.filter((p) => p.data === ultimaData && p.inspetor).map((p) => p.inspetor as string))];
    return {
      processo: dela[0]?.processo ?? null,
      ultimaData,
      inspetor: inspetores.join(", "),
    };
  });

  async function entrar(prefixo: string) {
    equipeAberta = prefixo;
    filtroStatus = "";
    filtroGrupo = "";
    membrosAbertos = [];
    await tick();
    tituloEquipe?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function voltar() {
    equipeAberta = null;
  }

  // Se a equipe deixou de existir nos dados (por exemplo, a blitz foi excluída), volta para a lista.
  $effect(() => {
    if (carregou && equipeAberta !== null && !pendencias.some((p) => p.prefixo === equipeAberta)) {
      equipeAberta = null;
    }
  });

  async function alterar(pendencia: Pendencia, resolvida: boolean) {
    if (ocupadas.includes(pendencia.chave)) return;
    ocupadas = [...ocupadas, pendencia.chave];
    try {
      await api.resolverPendencia(pendencia.chave, resolvida);
      mostrarAviso("ok", resolvida ? "Pendência marcada como resolvida." : "Pendência reaberta.");
      await carregar();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível atualizar a pendência.");
    } finally {
      ocupadas = ocupadas.filter((chave) => chave !== pendencia.chave);
    }
  }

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

  const textoMostrar: Record<FiltroPendencias, string> = {
    abertas: "em aberto",
    resolvidas: "resolvida",
    todas: "registrada",
  };
</script>

<svelte:window onclick={cliqueFora} onkeydown={teclaMulta} />

{#snippet seta(direcao: "voltar" | "avancar")}
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={direcao === "voltar" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} />
  </svg>
{/snippet}

<!-- Os quatro números de uma linha. No computador o nome da coluna fica no cabeçalho; no celular cada número leva o seu rótulo. -->
{#snippet numeros(m: Metricas)}
  <span class="metrica metrica-aberta" class:zero={m.abertas === 0}>
    <strong class="codigo">{m.abertas}</strong><small>em aberto</small>
  </span>
  <span class="metrica" class:zero={m.faltantes === 0}>
    <strong class="codigo">{m.faltantes}</strong><small>Faltante</small>
    <span class="valor" class:valor-zero={m.valorFaltante === 0}>{m.valorFaltante === 0 ? "—" : moeda.format(m.valorFaltante)}</span>
  </span>
  <span class="metrica" class:zero={m.trocas === 0}>
    <strong class="codigo">{m.trocas}</strong><small>Troca</small>
    <span class="valor" class:valor-zero={m.valorTroca === 0}>{m.valorTroca === 0 ? "—" : moeda.format(m.valorTroca)}</span>
  </span>
  <span class="metrica" class:zero={m.resolvidas === 0}>
    <strong class="codigo">{m.resolvidas}</strong><small>{m.resolvidas === 1 ? "resolvida" : "resolvidas"}</small>
  </span>
{/snippet}

<!-- Detalhe do valor em aberto: Faltante e Troca, cada um separado em EPI e EPC, com os materiais.
     O botão fica ao lado da linha (e não dentro dela) porque a linha inteira já é um botão. -->
{#snippet valores(id: string, m: Metricas)}
  {#if m.linhas.size > 0}
    {@const aberto = valoresAberto(id)}
    <div class="valores" class:valores-aberto={aberto}>
      <button
        type="button"
        class="valores-botao"
        aria-expanded={aberto}
        aria-controls={`valores-${id}`}
        onclick={() => alternarValores(id)}
      >
        <span class="valores-seta" class:girada={aberto} aria-hidden="true">{@render seta("avancar")}</span>
        <span>{aberto ? "Ocultar detalhe dos valores" : "Detalhar valores"}</span>
        <span class="texto-suave">EPI e EPC · {moeda.format(m.valorFaltante + m.valorTroca)}</span>
      </button>

      {#if aberto}
        <div class="valores-painel" id={`valores-${id}`}>
          {#each detalharValores(m) as bloco (bloco.status)}
            {#if bloco.grupos.length > 0}
              <section class="valores-bloco" aria-label={`${bloco.rotulo}: ${moeda.format(bloco.valor)}`}>
                <h4>
                  <i class="marca" class:marca-falta={bloco.status === "faltante"} class:marca-atencao={bloco.status === "troca"}></i>
                  {bloco.rotulo}
                  <span class="codigo">{moeda.format(bloco.valor)}</span>
                </h4>
                {#each bloco.grupos as g (g.grupo)}
                  <div class="valores-grupo">
                    <p class="valores-grupo-titulo">
                      <span class="chip" class:chip-epi={g.grupo === "EPI"} class:chip-epc={g.grupo === "EPC"}>{g.grupo}</span>
                      <span class="texto-suave">{g.quantidade} {g.quantidade === 1 ? "unidade" : "unidades"}</span>
                      <strong class="codigo">{moeda.format(g.valor)}</strong>
                    </p>
                    <ul class="valores-itens">
                      {#each g.itens as l (l.itemId)}
                        <li>
                          <span class="valores-descricao">{l.descricao}</span>
                          <span class="codigo texto-suave">{l.semPreco ? `${l.quantidade}×` : `${l.quantidade}× ${moeda.format(l.valor / l.quantidade)}`}</span>
                          <span class="codigo">{l.semPreco ? "sem preço" : moeda.format(l.valor)}</span>
                        </li>
                      {/each}
                    </ul>
                  </div>
                {/each}
              </section>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

<!-- Faixa de totais: uma superfície só, com as pendências em aberto à frente. Segue os filtros da tela. -->
{#snippet faixaTotais(m: Metricas, escopo: string)}
  <div class="faixa" role="group" aria-label={`Totais: ${escopo}`}>
    <div class="celula celula-destaque">
      <span class="celula-rotulo">
        <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 4 3.5 19h17z" />
          <path d="M12 10v4.2M12 16.8v.2" />
        </svg>
        Em aberto
      </span>
      <div class="celula-valor" class:atencao={m.abertas > 0} class:em-dia={m.abertas === 0}>{inteiro(m.abertas)}</div>
      <span class="celula-nota">{escopo}</span>
    </div>
    <div class="celula">
      <span class="celula-rotulo">Valor em aberto</span>
      <div class="celula-valor celula-moeda">{moeda.format(m.valorFaltante + m.valorTroca)}</div>
      <span class="celula-nota">Preço do catálogo × quantidade.</span>
    </div>
    <div class="celula">
      <span class="celula-rotulo"><i class="marca marca-falta"></i>Faltante</span>
      <div class="celula-valor">{inteiro(m.faltantes)}</div>
      <span class="celula-nota">{m.valorFaltante === 0 ? "—" : moeda.format(m.valorFaltante)}</span>
    </div>
    <div class="celula">
      <span class="celula-rotulo"><i class="marca marca-atencao"></i>Troca</span>
      <div class="celula-valor">{inteiro(m.trocas)}</div>
      <span class="celula-nota">{m.valorTroca === 0 ? "—" : moeda.format(m.valorTroca)}</span>
    </div>
    <div class="celula">
      <span class="celula-rotulo"><i class="marca marca-ok"></i>Resolvidas</span>
      <div class="celula-valor">{inteiro(m.resolvidas)}</div>
      <span class="celula-nota">já tratadas</span>
    </div>
  </div>
{/snippet}

{#snippet colunas(primeira: string, comData: boolean)}
  <div class="colunas" class:com-data={comData} aria-hidden="true">
    <span>{primeira}</span>
    <span class="num">Em aberto</span>
    <span class="num"><i class="marca marca-falta"></i>Faltante</span>
    <span class="num"><i class="marca marca-atencao"></i>Troca</span>
    <span class="num"><i class="marca marca-ok"></i>Resolvidas</span>
    {#if comData}
      <span class="num">Última blitz</span>
    {/if}
    <span></span>
  </div>
{/snippet}

<section class="ctrl">
  <header class="ctrl-topo">
    <div>
      <h2>Controle de pendências</h2>
      <p>
        Cada Troca ou Faltante registrado numa blitz fica aqui até ser resolvido. Escolha uma equipe, depois um membro,
        para ver os itens e marcar como resolvido quando o item for trocado ou entregue.
      </p>
    </div>
    <div class="cabecalho-acoes">
      {#if podeEditar()}
        <ImportarBaixas aoAplicar={carregar} />
      {/if}
      <button class="botao-secundario" type="button" onclick={exportar} disabled={exportando || !carregou}>
        {exportando ? "Exportando..." : "Exportar planilha"}
      </button>
    </div>
  </header>

  {#if erro}
    <p class="mensagem mensagem-erro" role="alert">{erro}</p>
  {/if}

  {#if equipeAberta === null}
    <!-- Etapa 1: uma linha por equipe, com os mesmos quatro números do total -->
    {#if carregou && equipes.length > 0}
      {@render faixaTotais(totalEquipes, `${equipes.length} ${equipes.length === 1 ? "equipe" : "equipes"}, com os filtros atuais`)}
      {@render valores("total-equipes", totalEquipes)}
    {/if}

    <div class="bloco filtros-controle">
      <label class="rotulo campo-busca">
        Buscar equipe, colaborador ou material
        <input type="search" bind:value={busca} placeholder="Digite um nome" />
      </label>
      <label class="rotulo">
        Mostrar
        <select bind:value={mostrar}>
          <option value="abertas">Em aberto</option>
          <option value="resolvidas">Resolvidas</option>
          <option value="todas">Todas</option>
        </select>
      </label>
      <label class="rotulo">
        Processo
        <select bind:value={filtroProcesso}>
          <option value="">Todos</option>
          {#each PROCESSOS as processo (processo)}
            <option value={processo}>{processo}</option>
          {/each}
        </select>
      </label>
      <div class="multa">
        <div class="multa-topo">
          <span class="multa-rotulo">Multa</span>
          <button
            type="button"
            class="multa-ajuda"
            aria-label="Como funciona a multa"
            aria-expanded={multaAberta}
            aria-controls="explicacao-multa"
            onclick={() => (multaAberta = !multaAberta)}
          >?</button>
        </div>
        <span class="multa-valor">{moeda.format(VALOR_MULTA)}</span>
        {#if multaAberta}
          <div id="explicacao-multa" class="multa-explicacao">
            <p class="multa-texto">
              A multa é de {moeda.format(VALOR_MULTA)} para cada item faltante ou pendente de troca.
            </p>

            <div class="multa-corpo">
              <div class="termometro">
                <Termometro
                  percentualFaltante={multa.percentualFaltante}
                  percentualTroca={multa.percentualTroca}
                  percentualResolvidos={multa.percentualResolvidos}
                  descricao="{inteiro(multa.faltantes)} faltantes, {inteiro(multa.trocas)} com troca e {inteiro(multa.resolvidos)} resolvidos"
                />
                <span class="termometro-legenda">{inteiro(multa.representados)} pendências</span>
              </div>

              <div class="multa-detalhes">
                <div class="multa-total">
                  <span class="multa-total-rotulo">Total em aberto</span>
                  <strong class="multa-total-valor" use:numeroAnimado={{ valor: multa.total, formatar: moeda.format }}></strong>
                  <span class="nota">{inteiro(multa.itens)} itens × {moeda.format(VALOR_MULTA)}</span>
                </div>

                <div class="multa-linha">
                  <span class="multa-cor cor-ok" aria-hidden="true"></span>
                  <div>
                    <span class="multa-nome">Resolvidos</span>
                    <span class="multa-valor-linha">{moeda.format(multa.valorResolvidos)}</span>
                  </div>
                </div>

                <div class="multa-linha">
                  <span class="multa-cor falta-cor" aria-hidden="true"></span>
                  <div>
                    <span class="multa-nome">Faltantes</span>
                    <span class="multa-valor-linha">{moeda.format(multa.faltantes * VALOR_MULTA)}</span>
                  </div>
                </div>
                <div class="multa-linha">
                  <span class="multa-cor atencao-cor" aria-hidden="true"></span>
                  <div>
                    <span class="multa-nome">Com troca</span>
                    <span class="multa-valor-linha">{moeda.format(multa.trocas * VALOR_MULTA)}</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Arte para o WhatsApp: imagem ou vídeo animado, salvos em Downloads -->
            <div class="multa-acoes">
              <button
                type="button"
                class="botao-secundario"
                onclick={() => baixarArte("imagem")}
                disabled={gerandoArte !== null || !carregou}
              >
                {gerandoArte === "imagem" ? "Gerando..." : "Imagem"}
              </button>
              {#if podeGravarVideo}
                <button
                  type="button"
                  class="botao-secundario"
                  onclick={() => baixarArte("video")}
                  disabled={gerandoArte !== null || !carregou}
                >
                  {gerandoArte === "video" ? "Gravando..." : "Vídeo animado"}
                </button>
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </div>

    {#if carregando && !carregou}
      <Carregando mensagem="Carregando as pendências..." linhas={4} />
    {:else if carregou && equipes.length === 0}
      <p class="texto-suave distancia">
        {pendencias.length === 0
          ? "Nenhuma pendência registrada ainda."
          : `Nenhuma equipe com pendência ${textoMostrar[mostrar]} com esses filtros.`}
      </p>
    {:else if equipes.length > 0}
      <section class="bloco" aria-labelledby="titulo-equipes-controle">
        <div class="bloco-topo">
          <h3 id="titulo-equipes-controle">Equipes <span class="contador-secao">{equipes.length}</span></h3>
        </div>
      <div class="quadro">
        <!-- O cabeçalho das colunas fica fixo ao rolar a página -->
        <div class="cabecalho-quadro">
          {@render colunas("Equipe", true)}
        </div>
        <ul class="linhas" use:cascata={`${mostrar}|${filtroProcesso}|${busca}|${equipes.length}`}>
          {#each equipes as equipe (equipe.prefixo)}
            <li>
              <button type="button" class="linha-quadro com-data" onclick={() => entrar(equipe.prefixo)}>
                <span class="linha-nome">
                  <strong class="codigo">{equipe.prefixo}</strong>
                  {#if equipe.processo}
                    <span class="chip">{equipe.processo}</span>
                  {/if}
                  <SeloGrupo prefixo={equipe.prefixo} />
                  {#if equipe.encontrados.length > 0}
                    <span class="texto-suave">
                      {equipe.encontrados.slice(0, 3).join(", ")}{equipe.encontrados.length > 3
                        ? ` e mais ${equipe.encontrados.length - 3}`
                        : ""}
                    </span>
                  {/if}
                </span>
                {@render numeros(equipe)}
                <span class="metrica-data codigo texto-suave">{formatarData(equipe.ultimaData)}</span>
                <span class="seta" aria-hidden="true">{@render seta("avancar")}</span>
              </button>
              {@render valores(`equipe:${equipe.prefixo}`, equipe)}
            </li>
          {/each}
        </ul>
      </div>
      </section>
    {/if}
  {:else}
    <!-- Etapa 2: a equipe escolhida, com um grupo por membro -->
    <div class="cabecalho-equipe">
      <button type="button" class="botao-secundario voltar" onclick={voltar}>
        {@render seta("voltar")}
        Todas as equipes
      </button>
      <div class="titulo-equipe">
        <h3 bind:this={tituloEquipe} tabindex="-1">
          <span class="codigo">{equipeAberta}</span>
          {#if dadosDaEquipe.processo}
            <span class="chip">{dadosDaEquipe.processo}</span>
          {/if}
          {#if equipeAberta}
            <SeloGrupo prefixo={equipeAberta} />
          {/if}
        </h3>
        {#if dadosDaEquipe.ultimaData}
          <p class="texto-suave">Última blitz em {formatarData(dadosDaEquipe.ultimaData)}</p>
        {/if}
        {#if dadosDaEquipe.inspetor}
          <p class="inspetor">Inspeção feita por <strong>{dadosDaEquipe.inspetor}</strong></p>
        {/if}
      </div>
    </div>

    {#if gruposDaEquipe.length > 0}
      {@render faixaTotais(totalGrupos, `${gruposDaEquipe.length} ${gruposDaEquipe.length === 1 ? "grupo" : "grupos"}, com os filtros atuais`)}
      {@render valores("total-membros", totalGrupos)}
    {/if}

    {#if evidenciasDaEquipe.length > 0}
      <details class="evidencias-equipe bloco">
        <summary>
          Evidência das inspeções
          <span class="contador-evidencias">{evidenciasDaEquipe.length}</span>
        </summary>
        <ul class="evidencias-lista">
          {#each evidenciasDaEquipe as blitz (blitz.id)}
            <li>
              <p class="evidencias-titulo">
                <span class="codigo">{formatarData(blitz.data)}</span>
                {#if blitz.inspetor}
                  <span class="texto-suave">Inspetor: {blitz.inspetor}</span>
                {/if}
              </p>
              <ul class="evidencias-fotos">
                {#each blitz.fotos as foto, posicao (foto.caminho)}
                  <li>
                    {#if foto.url}
                      <a href={foto.url} target="_blank" rel="noopener" aria-label={`Abrir foto ${posicao + 1} da inspeção de ${formatarData(blitz.data)}`}>
                        <img src={foto.url} alt={`Evidência ${posicao + 1} da inspeção de ${formatarData(blitz.data)}`} loading="lazy" />
                      </a>
                    {:else}
                      <span class="texto-suave foto-indisponivel">Foto indisponível</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            </li>
          {/each}
        </ul>
      </details>
    {/if}

    <div class="bloco filtros-controle">
      <label class="rotulo campo-busca">
        Buscar colaborador ou material
        <input type="search" bind:value={busca} placeholder="Digite um nome" />
      </label>
      <label class="rotulo">
        Mostrar
        <select bind:value={mostrar}>
          <option value="abertas">Em aberto</option>
          <option value="resolvidas">Resolvidas</option>
          <option value="todas">Todas</option>
        </select>
      </label>
      <label class="rotulo">
        Situação
        <select bind:value={filtroStatus}>
          <option value="">Troca e Faltante</option>
          <option value="troca">Só Troca</option>
          <option value="faltante">Só Faltante</option>
        </select>
      </label>
      <label class="rotulo">
        Grupo
        <select bind:value={filtroGrupo}>
          <option value="">EPI e EPC</option>
          <option value="EPI">Só EPI</option>
          <option value="EPC">Só EPC</option>
        </select>
      </label>
    </div>

    {#if gruposDaEquipe.length === 0}
      <p class="texto-suave distancia">
        Nenhum {mostrar === "abertas" ? "item em aberto" : mostrar === "resolvidas" ? "item resolvido" : "item registrado"} nesta equipe com esses filtros.
      </p>
    {:else}
      <section class="bloco" aria-labelledby="titulo-membros">
        <div class="bloco-topo">
          <h3 id="titulo-membros">Membros <span class="contador-secao">{gruposDaEquipe.length}</span></h3>
          <button type="button" class="botao-secundario" onclick={alternarTodos}>
            {todosAbertos ? "Recolher todos" : "Abrir todos"}
          </button>
        </div>
        <p class="bloco-nota">Toque num membro para ver os itens dele.</p>

      <div class="quadro">
        <div class="cabecalho-quadro">
          {@render colunas("Membro", false)}
        </div>

        <ul class="linhas" use:cascata={`${equipeAberta}|${mostrar}|${filtroStatus}|${filtroGrupo}|${busca}|${gruposDaEquipe.length}`}>
          {#each gruposDaEquipe as grupo (grupo.chave)}
            {@const aberto = membroAberto(grupo.chave)}
            {@const itens = itensDoGrupo(grupo)}
            <li class="membro" class:membro-aberto={aberto}>
              <button
                type="button"
                class="linha-quadro"
                aria-expanded={aberto}
                aria-controls={`itens-${equipeAberta}-${grupo.chave || "equipe"}`}
                onclick={() => alternarMembro(grupo.chave)}
              >
                <span class="linha-nome">
                  <strong>{grupo.nome}</strong>
                  {#if grupo.chave === ""}
                    <span class="texto-suave">EPC e itens sem colaborador</span>
                  {/if}
                </span>
                {@render numeros(grupo)}
                <span class="seta" class:girada={aberto} aria-hidden="true">{@render seta("avancar")}</span>
              </button>
              {@render valores(`membro:${equipeAberta}:${grupo.chave}`, grupo)}

              {#if aberto}
                <div class="membro-itens" id={`itens-${equipeAberta}-${grupo.chave || "equipe"}`}>
                  <div class="tabela-wrap">
                    <table class="tabela tabela-responsiva">
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th>Situação</th>
                          <th class="numerico">Qtd.</th>
                          <th class="numerico">Valor</th>
                          <th>Blitz</th>
                          <th>Controle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {#each itens as pendencia (pendencia.chave)}
                          <tr>
                            <td class="titulo-cartao">
                              <span class="material">{pendencia.descricao}</span>
                              <span class="chip" class:chip-epi={pendencia.grupo === "EPI"} class:chip-epc={pendencia.grupo === "EPC"}>
                                {pendencia.grupo}
                              </span>
                              {#if pendencia.observacao}
                                <span class="texto-suave observacao">{pendencia.observacao}</span>
                              {/if}
                              {#if pendencia.foto}
                                {#if pendencia.foto.url}
                                  <a
                                    class="foto-troca"
                                    href={pendencia.foto.url}
                                    target="_blank"
                                    rel="noopener"
                                    aria-label={`Abrir a foto da troca: ${pendencia.descricao}`}
                                  >
                                    <img src={pendencia.foto.url} alt={`Foto da troca: ${pendencia.descricao}`} loading="lazy" />
                                  </a>
                                {:else}
                                  <span class="texto-suave observacao">Foto indisponível</span>
                                {/if}
                              {/if}
                            </td>
                            <td data-rotulo="Situação">
                              {#if pendencia.status === "faltante"}
                                <span class="chip chip-falta">Faltante</span>
                              {:else}
                                <span class="chip chip-atencao">Troca</span>
                              {/if}
                            </td>
                            <td data-rotulo="Qtd." class="numerico codigo">{pendencia.quantidade}</td>
                            <td data-rotulo="Valor" class="numerico valor-item">
                              {#if pendencia.preco > 0}
                                <strong>{moeda.format(pendencia.preco * pendencia.quantidade)}</strong>
                                {#if pendencia.quantidade > 1}
                                  <span class="texto-suave observacao">{moeda.format(pendencia.preco)} cada</span>
                                {/if}
                              {:else}
                                <span class="texto-suave">sem preço</span>
                              {/if}
                            </td>
                            <td data-rotulo="Blitz">
                              <span class="codigo">{formatarData(pendencia.data)}</span>
                              {#if pendencia.inspetor}
                                <span class="texto-suave observacao">Inspetor: {pendencia.inspetor}</span>
                              {/if}
                            </td>
                            <td data-rotulo="Controle">
                              {#if pendencia.resolvidaEm}
                                <span class="chip chip-ok">Resolvida</span>
                                <span class="texto-suave observacao">
                                  {formatarData(pendencia.resolvidaEm)}{pendencia.resolvidaPor ? ` · ${pendencia.resolvidaPor}` : ""}
                                </span>
                                {#if podeEditar()}
                                  <button
                                    type="button"
                                    class="botao-secundario"
                                    disabled={ocupadas.includes(pendencia.chave)}
                                    onclick={() => alterar(pendencia, false)}
                                  >
                                    Reabrir
                                  </button>
                                {/if}
                              {:else if podeEditar()}
                                <button
                                  type="button"
                                  class="botao"
                                  disabled={ocupadas.includes(pendencia.chave)}
                                  onclick={() => alterar(pendencia, true)}
                                >
                                  Marcar como resolvido
                                </button>
                              {:else}
                                <span class="chip">Em aberto</span>
                              {/if}
                            </td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  </div>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
      </section>
    {/if}
  {/if}
</section>

<style>
  /* ---------- Estrutura da página (mesma linguagem do Dashboard) ---------- */
  .ctrl {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .ctrl-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px 20px;
  }

  .ctrl-topo h2 {
    margin: 0;
    font-size: 2.1rem;
    line-height: 1;
  }

  .ctrl-topo p {
    max-width: 70ch;
    margin-top: 8px;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  /* Uma seção da página: superfície elevada, com o título dentro */
  .bloco {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    padding: 20px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: var(--sombra);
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

  /* Faixa de totais: uma superfície só, células separadas por fios; "Em aberto" lidera */
  .faixa {
    display: grid;
    grid-template-columns: 1.3fr repeat(4, minmax(0, 1fr));
    gap: 1px;
    overflow: hidden;
    background: var(--borda);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: var(--sombra);
  }

  .celula {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 18px 20px;
    background: var(--superficie-elevada);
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
    font-size: 2.6rem;
    font-weight: 700;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }

  .celula-valor.celula-moeda {
    font-size: 1.9rem;
    overflow-wrap: anywhere;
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

  @media (max-width: 1100px) {
    .faixa {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .celula-destaque {
      grid-column: 1 / -1;
    }

    .celula:last-child:nth-child(even) {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 560px) {
    .celula {
      padding: 14px 16px;
    }

    .celula-valor {
      font-size: 2.2rem;
    }

    .celula-valor.celula-moeda {
      font-size: 1.6rem;
    }

    .bloco {
      padding: 16px;
    }
  }

  /* Evidência das inspeções da equipe: recolhida por padrão, uma fileira de fotos por blitz */
  .evidencias-equipe {
    gap: 0;
  }

  .evidencias-equipe summary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-family: var(--fonte-titulo);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .contador-evidencias {
    padding: 1px 8px;
    border: 1px solid var(--borda-forte);
    border-radius: 3px;
    font-size: 0.85rem;
    color: var(--tinta-suave);
  }

  .evidencias-lista,
  .evidencias-fotos {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .evidencias-lista {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 12px;
  }

  .evidencias-titulo {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 0 0 8px;
  }

  .evidencias-fotos {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .evidencias-fotos img {
    display: block;
    width: 112px;
    height: 112px;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: 4px;
  }

  .foto-indisponivel {
    display: grid;
    place-items: center;
    width: 112px;
    height: 112px;
    padding: 8px;
    border: 1px dashed var(--borda-forte);
    border-radius: 4px;
    text-align: center;
    font-size: 0.85rem;
  }

  /* Foto do item que será trocado, abaixo do nome do material */
  .foto-troca {
    display: block;
    width: 64px;
    height: 64px;
    margin-top: 8px;
  }

  .foto-troca img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: 4px;
  }

  .inspetor {
    margin: 4px 0 0;
    font-size: 0.95rem;
  }

  /* Filtros em grade que se ajusta à largura; a busca ocupa a linha inteira para o texto do campo caber sem cortar */
  .filtros-controle {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
    gap: 14px;
  }

  .filtros-controle :global(input:not([type="checkbox"])),
  .filtros-controle :global(select) {
    min-height: 46px;
    background: var(--superficie);
  }

  .campo-busca {
    grid-column: 1 / -1;
  }

  /* Valor da multa por item, em um bloco do mesmo tamanho dos campos de filtro */
  .multa {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    min-height: 62px;
    padding: 8px 11px;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .multa-topo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .multa-rotulo {
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 0.85rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--tinta-suave);
  }

  .multa-ajuda {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    background: transparent;
    border: 1px solid var(--tinta-suave);
    border-radius: 50%;
    color: var(--tinta-suave);
    font-family: var(--fonte-codigo);
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1;
    cursor: pointer;
  }

  .multa-ajuda:hover,
  .multa-ajuda[aria-expanded="true"] {
    color: var(--tinta);
    border-color: var(--tinta);
  }

  /* Explicação aberta ao clicar no "?"; fica sobre a linha de filtros, sem empurrar o conteúdo */
  .multa-explicacao {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 6;
    width: min(420px, calc(100vw - 32px));
    display: grid;
    gap: 14px;
    padding: 16px;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: 0 8px 20px rgb(0 0 0 / 0.18);
    color: var(--tinta);
  }

  /* Botões da arte para o WhatsApp, lado a lado e dividindo a largura do painel */
  .multa-acoes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--borda);
  }

  .multa-texto {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.45;
  }

  .multa-total {
    display: grid;
    gap: 2px;
  }

  .multa-total-rotulo {
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 0.85rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--tinta-suave);
  }

  .multa-total-valor {
    font-family: var(--fonte-codigo);
    font-size: clamp(1.2rem, 4.5vw, 1.6rem);
    font-weight: 700;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }

  .multa-corpo {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 16px;
    align-items: center;
  }

  /* Termômetro: o tubo sobe com o nível de multa em aberto; a base é faltante e o topo é troca */
  .termometro {
    display: grid;
    justify-items: start;
    gap: 4px;
  }

  .termometro-legenda {
    font-size: 0.78rem;
    color: var(--tinta-suave);
    text-align: center;
    white-space: nowrap;
  }

  .multa-linha {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    font-size: 0.92rem;
  }

  .multa-nome {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
  }

  .multa-cor {
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }

  .multa-valor-linha {
    display: block;
    color: var(--tinta-suave);
    font-family: var(--fonte-codigo);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }

  /* Caixa de multas tratadas: verde, para mostrar o que já foi resolvido */
  .cor-ok {
    background: var(--ok);
  }

  .falta-cor {
    background: var(--falta);
  }

  .atencao-cor {
    background: var(--atencao);
  }

  .multa-valor {
    font-family: var(--fonte-codigo);
    font-weight: 700;
    font-size: 1.25rem;
    line-height: 1;
  }

  /* ---------- Quadro: cabeçalho de colunas, linha de total e uma linha por equipe ou membro ---------- */
  .quadro {
    --colunas: minmax(0, 1fr) repeat(4, 104px) 24px;
    --colunas-com-data: minmax(0, 1fr) repeat(4, 104px) 112px 24px;
    display: flex;
    flex-direction: column;
  }

  .colunas,
  .linha-quadro {
    display: grid;
    grid-template-columns: var(--colunas);
    align-items: center;
    gap: 12px;
  }

  .colunas.com-data,
  .linha-quadro.com-data {
    grid-template-columns: var(--colunas-com-data);
  }

  .colunas {
    padding: 0 14px 8px;
    font-family: var(--fonte-titulo);
    font-size: 0.82rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--tinta-suave);
  }

  /* Cabeçalho das colunas e linha de total: ficam no topo enquanto a página rola (abaixo da barra do app) */
  .cabecalho-quadro {
    position: sticky;
    top: 60px;
    z-index: 5;
    background: var(--superficie-elevada);
    padding-top: 4px;
    padding-bottom: 4px;
    border-bottom: 1px solid var(--borda-forte);
  }

  .colunas .num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
  }

  /* Quadradinho com a cor da situação, ao lado do nome da coluna (a cor nunca vai sozinha: o nome está ao lado) */
  .marca {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 2px;
  }

  .marca-falta {
    background: var(--falta);
  }

  .marca-atencao {
    background: var(--atencao);
  }

  .marca-ok {
    background: var(--ok);
  }

  .linhas {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .linhas > li + li {
    border-top: 1px solid var(--borda);
  }

  .linha-quadro {
    width: 100%;
    min-height: 64px;
    padding: 12px 14px;
    font: inherit;
    color: inherit;
    text-align: left;
    background: transparent;
    border: 0;
    border-radius: var(--raio);
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  .linha-quadro:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  .linha-quadro:active {
    background: var(--primaria-suave);
  }

  .linha-quadro:focus-visible {
    outline: 3px solid var(--primaria);
    outline-offset: -3px;
  }

  .linha-nome {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
    min-width: 0;
  }

  .linha-nome > .texto-suave {
    flex-basis: 100%;
    font-size: 0.82rem;
  }

  /* Números centralizados em coluna; o nome da coluna só aparece no celular */
  .metrica {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .metrica strong {
    font-size: 1.05rem;
  }

  .metrica-aberta strong {
    font-size: 1.35rem;
  }

  .metrica.zero strong {
    font-weight: 400;
    color: var(--tinta-suave);
    opacity: 0.7;
  }

  .metrica small {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  /* Valor em R$ do que está em aberto, logo abaixo da quantidade de Faltante e de Troca */
  .metrica .valor {
    margin-top: 3px;
    font-size: 0.8rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--tinta);
  }

  .metrica .valor-zero {
    font-weight: 400;
    color: var(--tinta-suave);
    opacity: 0.6;
  }

  .metrica-data {
    text-align: center;
    font-size: 0.85rem;
  }

  /* ---------- Detalhe dos valores: botão ao lado da linha e painel com EPI e EPC ---------- */
  .valores {
    padding: 0 4px;
  }

  .ctrl > .valores {
    margin-top: -14px;
  }

  .linhas > li > .valores {
    margin-top: 2px;
  }

  .membro .valores {
    padding-bottom: 8px;
  }

  .valores-botao {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    min-height: 44px;
    padding: 0;
    font: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--primaria);
    background: none;
    border: 0;
    border-radius: var(--raio-etiqueta);
    cursor: pointer;
  }

  .valores-botao .texto-suave {
    font-weight: 400;
  }

  .valores-botao:hover span:nth-child(2) {
    text-decoration: underline;
  }

  .valores-botao:focus-visible {
    outline: 2px solid var(--primaria);
    outline-offset: 2px;
  }

  .valores-seta {
    display: inline-flex;
    transition: transform 200ms ease;
  }

  .valores-seta.girada {
    transform: rotate(90deg);
  }

  .valores-painel {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
    padding: 4px 0 12px;
  }

  .valores-bloco {
    min-width: 0;
    padding: 10px 12px;
    background: var(--fundo);
    border: 1px solid var(--borda);
    border-radius: var(--raio-etiqueta);
  }

  .valores-bloco h4 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px;
    font-size: 0.95rem;
  }

  .valores-bloco h4 .codigo {
    margin-left: auto;
  }

  .valores-grupo + .valores-grupo {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--borda);
  }

  .valores-grupo-titulo {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 4px;
    font-size: 0.85rem;
  }

  .valores-grupo-titulo strong {
    margin-left: auto;
  }

  .valores-itens {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .valores-itens li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: baseline;
    gap: 8px;
    padding: 3px 0;
    font-size: 0.85rem;
  }

  .valores-descricao {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .valores-itens li > .codigo:last-child {
    min-width: 96px;
    text-align: right;
    white-space: nowrap;
  }

  /* Valores em R$ no corpo do texto, com algarismos de largura fixa, em vez da fonte de código */
  .valores .codigo {
    font-family: inherit;
    font-size: inherit;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
    white-space: nowrap;
  }

  .valor-item {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .valor-item .observacao {
    display: block;
  }

  .seta {
    display: inline-flex;
    justify-content: flex-end;
    color: var(--tinta-suave);
    transition: transform 200ms ease;
  }

  .seta.girada {
    transform: rotate(90deg);
  }

  /* ---------- Dentro da equipe ---------- */
  .cabecalho-equipe {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 20px;
  }

  .titulo-equipe h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 1.9rem;
    line-height: 1.05;
  }

  .titulo-equipe h3 .codigo {
    font-size: inherit;
  }

  .titulo-equipe h3:focus {
    outline: none;
  }

  .titulo-equipe h3:focus-visible {
    outline: 2px solid var(--primaria);
    outline-offset: 4px;
  }

  .titulo-equipe p {
    margin: 2px 0 0;
    font-size: 0.9rem;
  }

  .voltar {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
  }

  /* Membro aberto: a linha e os itens formam um bloco só, com o fundo da superfície */
  .membro {
    transition: background-color 160ms ease;
  }

  .membro-aberto {
    background: color-mix(in srgb, var(--primaria) 4%, transparent);
  }

  .membro .linha-quadro:focus-visible {
    outline-offset: -3px;
  }

  .membro-itens {
    padding: 0 14px 14px;
  }

  .membro-itens :global(.tabela-wrap) {
    margin-top: 8px;
  }

  .material {
    display: block;
    margin-bottom: 4px;
  }

  .observacao {
    display: block;
    margin-top: 4px;
    font-size: 0.85rem;
  }

  td :global(.botao),
  td :global(.botao-secundario) {
    margin-top: 6px;
  }

  /* ---------- Celular e telas estreitas: cada linha vira um cartão com os quatro números rotulados ---------- */
  @media (max-width: 900px) {
    .colunas {
      display: none;
    }

    .colunas.com-data,
    .linha-quadro,
    .linha-quadro.com-data {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px 8px;
      position: relative;
    }

    .linha-nome {
      grid-column: 1 / -1;
      padding-right: 28px;
    }

    .metrica {
      align-items: flex-start;
      text-align: left;
    }

    .metrica small {
      position: static;
      width: auto;
      height: auto;
      overflow: visible;
      clip: auto;
      margin-top: 2px;
      font-size: 0.72rem;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: var(--tinta-suave);
    }

    .metrica-data {
      grid-column: 1 / -1;
      text-align: left;
    }

    .metrica .valor {
      font-size: 0.74rem;
    }

    .seta {
      position: absolute;
      top: 12px;
      right: 12px;
    }
  }

  @media (max-width: 640px) {
    .filtros-controle {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
