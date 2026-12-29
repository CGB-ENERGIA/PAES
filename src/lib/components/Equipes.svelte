<script lang="ts">
  import { untrack } from "svelte";
  import materiaisJson from "../data/materiais.json";
  import { api } from "../api";
  import { GRUPOS_EQUIPE, PROCESSOS } from "../compartilhado";
  import { definirGrupos } from "../grupos.svelte";
  import type { CampoEmLote, Colaborador, DadosEquipe, Equipe, Materiais } from "../tipos";
  import { normalizarTexto, numero } from "../format";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";
  import { guardarEstado, lerEstado } from "../estado";
  import { sugerirTipos } from "../sugestaoTipo";
  import Carregando from "./Carregando.svelte";
  import Colaboradores from "./Colaboradores.svelte";
  import Contatos from "./Contatos.svelte";
  import FichaEquipe from "./FichaEquipe.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";

  interface Props {
    ativo: boolean;
  }

  let { ativo }: Props = $props();

  // O cadastro das equipes. Tocar numa abre a ficha dela; marcando várias, um campo é alterado em todas de uma vez.
  // Equipe sem tipo fica em destaque: é o tipo que diz o que a blitz cobra.

  const { tipos } = materiaisJson as Materiais;
  const nomesDosTipos = new Map(tipos.map((tipo) => [tipo.id, tipo.nome]));
  const nomeTipo = (id: string) => nomesDosTipos.get(id) ?? id;

  type Pagina = "equipes" | "colaboradores" | "contatos";
  type Mostrar = "todas" | "sem-tipo" | "inativas";
  type Organizar = "prefixo" | "responsavel" | "base" | "tipo" | "sugestao";

  // Filtros e organização voltam como o usuário deixou. Seleção e ficha aberta não são guardadas.
  const salvo = lerEstado("equipes", {
    pagina: "equipes" as Pagina,
    mostrar: "todas" as Mostrar,
    busca: "",
    filtroProcesso: "",
    filtroBase: "",
    filtroTipo: "",
    filtroGrupo: "",
    organizar: "prefixo" as Organizar,
  });

  let pagina = $state<Pagina>(salvo.pagina);
  let mostrar = $state<Mostrar>(salvo.mostrar);
  let busca = $state(salvo.busca);
  let filtroProcesso = $state(salvo.filtroProcesso);
  let filtroBase = $state(salvo.filtroBase);
  let filtroTipo = $state(salvo.filtroTipo);
  let filtroGrupo = $state(salvo.filtroGrupo);
  let organizar = $state<Organizar>(salvo.organizar);
  let filtrosAbertos = $state(false);

  $effect(() => {
    guardarEstado("equipes", { pagina, mostrar, busca, filtroProcesso, filtroBase, filtroTipo, filtroGrupo, organizar });
  });

  // ---- Dados ----

  let equipes = $state.raw<Equipe[]>([]);
  let colaboradores = $state.raw<Colaborador[]>([]);
  let carregando = $state(false);
  let carregou = $state(false);
  let erro = $state<string | null>(null);

  $effect(() => {
    if (!ativo) return;
    untrack(() => {
      void carregar();
      void carregarColaboradores();
    });
  });

  function definirEquipes(lista: Equipe[]) {
    equipes = [...lista].sort((a, b) => a.prefixo.localeCompare(b.prefixo));
    // O selo do grupo (SPOT) aparece em outras telas também.
    definirGrupos(equipes);
  }

  async function carregar() {
    carregando = true;
    erro = null;
    try {
      definirEquipes(await api.equipes());
      carregou = true;
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível carregar as equipes.";
    } finally {
      carregando = false;
    }
  }

  async function carregarColaboradores() {
    try {
      colaboradores = await api.colaboradores();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível carregar os colaboradores.");
    }
  }

  const pedidos = $derived(colaboradores.filter((colaborador) => colaborador.status === "pendente").length);

  // ---- Textos ----

  const inteiro = (valor: number) => numero.format(valor);
  const plural = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;

  // Valores já usados num campo, em ordem, para filtros e para completar enquanto digita.
  const usados = (campo: "base" | "responsavel" | "supervisor" | "coordenador" | "gerencia") =>
    [...new Set(equipes.map((equipe) => equipe[campo]).filter((valor): valor is string => Boolean(valor)))].sort((a, b) =>
      a.localeCompare(b, "pt-BR"),
    );
  const bases = $derived(usados("base"));
  const pessoas = $derived({
    responsavel: usados("responsavel"),
    supervisor: usados("supervisor"),
    coordenador: usados("coordenador"),
    gerencia: usados("gerencia"),
  });

  // ---- Filtros ----

  const sugestoes = $derived(sugerirTipos(equipes));
  const semTipo = $derived(equipes.filter((equipe) => !equipe.tipoId).length);
  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));

  interface Filtros {
    mostrar: Mostrar;
    processo: string;
    base: string;
    tipo: string;
    grupo: string;
  }

  const filtros = $derived<Filtros>({ mostrar, processo: filtroProcesso, base: filtroBase, tipo: filtroTipo, grupo: filtroGrupo });

  function passa(equipe: Equipe, f: Filtros): boolean {
    if (f.mostrar === "sem-tipo" && equipe.tipoId) return false;
    if (f.mostrar === "inativas" && equipe.status !== "inativo") return false;
    if (f.processo && equipe.processo !== f.processo) return false;
    if (f.base && equipe.base !== f.base) return false;
    if (f.tipo && equipe.tipoId !== f.tipo) return false;
    if (f.grupo && equipe.grupo !== f.grupo) return false;
    if (palavras.length === 0) return true;
    const texto = normalizarTexto(
      [equipe.prefixo, equipe.prefixoAntigo, equipe.nome, equipe.responsavel, equipe.supervisor, equipe.coordenador, equipe.gerencia, equipe.base].join(" "),
    );
    return palavras.every((palavra) => texto.includes(palavra));
  }

  // Quantas equipes cada opção traria, mantendo os outros filtros.
  const contarCom = (mudanca: Partial<Filtros>) =>
    equipes.reduce((n, equipe) => n + Number(passa(equipe, { ...filtros, ...mudanca })), 0);

  const visiveis = $derived(equipes.filter((equipe) => passa(equipe, filtros)));

  const filtrosLigados = $derived([filtroProcesso, filtroBase, filtroTipo, filtroGrupo].filter(Boolean).length);
  const temFiltro = $derived(filtrosLigados > 0 || palavras.length > 0);

  function limparFiltros() {
    busca = "";
    filtroProcesso = "";
    filtroBase = "";
    filtroTipo = "";
    filtroGrupo = "";
  }

  // Na lista das sem tipo, cada linha oferece a sugestão dela. Revisando todas juntas, quem aplica é a barra do pé.
  const comBotaoDeSugestao = $derived(podeEditar() && mostrar === "sem-tipo" && organizar !== "sugestao" && sugestoes.size > 0);

  function escolherMostrar(nova: Mostrar) {
    mostrar = nova;
    // Sem tipo e um tipo escolhido não combinam. A sugestão só existe para quem está sem tipo.
    if (nova === "sem-tipo") filtroTipo = "";
    else if (organizar === "sugestao") organizar = "prefixo";
  }

  const blocos = $derived.by(() => {
    if (organizar === "prefixo") return visiveis.length > 0 ? [{ titulo: "", equipes: visiveis }] : [];
    const tituloDe: Record<Exclude<Organizar, "prefixo">, (equipe: Equipe) => string> = {
      responsavel: (equipe) => equipe.responsavel ?? "Sem responsável",
      base: (equipe) => (equipe.base ? `Base ${equipe.base}` : "Sem base"),
      tipo: (equipe) => (equipe.tipoId ? nomeTipo(equipe.tipoId) : "Sem tipo"),
      sugestao: (equipe) => {
        const sugestao = sugestoes.get(equipe.prefixo);
        return sugestao ? `Parece ${nomeTipo(sugestao)}` : "Sem sugestão";
      },
    };
    const mapa = new Map<string, Equipe[]>();
    for (const equipe of visiveis) {
      const titulo = tituloDe[organizar](equipe);
      mapa.set(titulo, [...(mapa.get(titulo) ?? []), equipe]);
    }
    const porUltimo = (titulo: string) => Number(titulo.startsWith("Sem "));
    return [...mapa]
      .map(([titulo, lista]) => ({ titulo, equipes: lista }))
      .sort((a, b) => porUltimo(a.titulo) - porUltimo(b.titulo) || a.titulo.localeCompare(b.titulo, "pt-BR"));
  });

  // ---- Seleção ----

  let marcadas = $state<string[]>([]);
  // Só vale o que está na tela: uma equipe escondida pelo filtro nunca é alterada sem ser vista.
  const naTela = $derived.by(() => {
    const conjunto = new Set(marcadas);
    return visiveis.filter((equipe) => conjunto.has(equipe.prefixo));
  });
  const marcada = $derived(new Set(naTela.map((equipe) => equipe.prefixo)));

  function alternar(prefixo: string) {
    marcadas = marcadas.includes(prefixo) ? marcadas.filter((p) => p !== prefixo) : [...marcadas, prefixo];
  }

  function alternarVarias(lista: Equipe[]) {
    const prefixos = lista.map((equipe) => equipe.prefixo);
    const todas = prefixos.every((prefixo) => marcada.has(prefixo));
    marcadas = todas ? marcadas.filter((p) => !prefixos.includes(p)) : [...new Set([...marcadas, ...prefixos])];
  }

  function revisarSugestoes() {
    limparFiltros();
    mostrar = "sem-tipo";
    organizar = "sugestao";
    marcadas = [...sugestoes.keys()];
    campoLote = "tipoId";
    valorEscolhido = USAR_SUGESTAO;
  }

  // ---- Alterações ----

  const USAR_SUGESTAO = "*sugestao";
  const ROTULO_CAMPO: Record<CampoEmLote, string> = {
    tipoId: "Tipo de equipe",
    processo: "Processo",
    base: "Base",
    grupo: "Grupo",
    status: "Situação",
    supervisor: "Supervisor",
    coordenador: "Coordenador",
    gerencia: "Gerência",
  };
  const CAMPOS_DE_TEXTO: CampoEmLote[] = ["base", "supervisor", "coordenador", "gerencia"];

  let campoLote = $state<CampoEmLote>("tipoId");
  // Valor escolhido; nulo = nada escolhido ainda, e vazio = deixar sem.
  let valorEscolhido = $state<string | null>(null);
  let ocupado = $state(false);

  const comSugestao = $derived(naTela.filter((equipe) => sugestoes.has(equipe.prefixo)).length);
  // Se todas as marcadas têm sugestão de tipo, ela já vem escolhida.
  const valorLote = $derived(
    valorEscolhido ?? (campoLote === "tipoId" && comSugestao > 0 && comSugestao === naTela.length ? USAR_SUGESTAO : null),
  );
  const opcoesLote = $derived.by((): { valor: string; rotulo: string }[] => {
    if (campoLote === "tipoId") {
      return [
        ...(comSugestao > 0 ? [{ valor: USAR_SUGESTAO, rotulo: `Usar a sugestão (${inteiro(comSugestao)})` }] : []),
        ...tipos.map((tipo) => ({ valor: tipo.id, rotulo: tipo.nome })),
      ];
    }
    if (campoLote === "processo") return PROCESSOS.map((valor) => ({ valor, rotulo: valor }));
    if (campoLote === "grupo") return [...GRUPOS_EQUIPE.map((valor) => ({ valor, rotulo: valor })), { valor: "", rotulo: "Sem grupo" }];
    if (campoLote === "status") return [{ valor: "ativo", rotulo: "Ativa" }, { valor: "inativo", rotulo: "Inativa" }];
    return [];
  });
  const loteCompleto = $derived(
    CAMPOS_DE_TEXTO.includes(campoLote)
      ? Boolean(valorLote?.trim())
      : valorLote !== null && opcoesLote.some((opcao) => opcao.valor === valorLote),
  );
  const alcanceLote = $derived(campoLote === "tipoId" && valorLote === USAR_SUGESTAO ? comSugestao : naTela.length);

  // A última alteração pode ser desfeita por 15 segundos.
  let ultimaAcao = $state.raw<{ texto: string; desfazer: () => Promise<void> } | null>(null);
  let relogio: ReturnType<typeof setTimeout> | undefined;

  function avisarComDesfazer(texto: string, desfazer: () => Promise<void>) {
    clearTimeout(relogio);
    ultimaAcao = { texto, desfazer };
    relogio = setTimeout(() => (ultimaAcao = null), 15_000);
  }

  function trocarNaLista(novas: Equipe[]) {
    const mapa = new Map(novas.map((equipe) => [equipe.prefixo, equipe]));
    definirEquipes([...equipes.filter((equipe) => !mapa.has(equipe.prefixo)), ...novas]);
  }

  // Uma chamada por valor: as equipes que recebem o mesmo valor vão juntas.
  async function gravarEmLote(campo: CampoEmLote, pares: { prefixo: string; valor: string | null }[]): Promise<number> {
    const porValor = new Map<string | null, string[]>();
    for (const { prefixo, valor } of pares) porValor.set(valor, [...(porValor.get(valor) ?? []), prefixo]);
    let total = 0;
    for (const [valor, prefixos] of porValor) {
      const alteradas = await api.alterarEquipes(prefixos, campo, valor);
      trocarNaLista(alteradas);
      total += alteradas.length;
    }
    return total;
  }

  async function executar(acao: () => Promise<void>) {
    if (ocupado) return;
    ocupado = true;
    try {
      await acao();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível salvar.");
      // Parte pode ter sido gravada antes da falha: a lista volta a mostrar o que está no banco.
      await carregar();
    } finally {
      ocupado = false;
    }
  }

  const aplicarLote = () =>
    executar(async () => {
      const campo = campoLote;
      const valor = valorLote?.trim() || null;
      const pares = naTela.flatMap((equipe) => {
        if (valor !== USAR_SUGESTAO) return [{ prefixo: equipe.prefixo, valor }];
        const sugestao = sugestoes.get(equipe.prefixo);
        return sugestao ? [{ prefixo: equipe.prefixo, valor: sugestao }] : [];
      });
      const antes = naTela.map((equipe) => ({ prefixo: equipe.prefixo, valor: equipe[campo] }));
      const mexidas = new Set(pares.map((par) => par.prefixo));
      const total = await gravarEmLote(campo, pares);
      marcadas = [];
      valorEscolhido = null;
      avisarComDesfazer(`${ROTULO_CAMPO[campo]} alterado em ${plural(total, "equipe", "equipes")}`, async () => {
        await gravarEmLote(campo, antes.filter((par) => mexidas.has(par.prefixo)));
      });
    });

  const usarSugestao = (equipe: Equipe, tipoId: string) =>
    executar(async () => {
      await gravarEmLote("tipoId", [{ prefixo: equipe.prefixo, valor: tipoId }]);
      avisarComDesfazer(`${equipe.prefixo} agora é ${nomeTipo(tipoId)}`, async () => {
        await gravarEmLote("tipoId", [{ prefixo: equipe.prefixo, valor: null }]);
      });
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

  // ---- Ficha ----

  let ficha = $state.raw<{ equipe: Equipe | null } | null>(null);

  const dadosDe = ({ prefixo: _prefixo, ...dados }: Equipe): DadosEquipe => dados;

  async function salvarFicha(prefixo: string, dados: DadosEquipe) {
    const antes = ficha?.equipe ?? null;
    if (antes) {
      trocarNaLista([await api.atualizarEquipe(antes.prefixo, dados)]);
      avisarComDesfazer(`${antes.prefixo} salva`, async () => trocarNaLista([await api.atualizarEquipe(antes.prefixo, dadosDe(antes))]));
    } else {
      trocarNaLista([await api.criarEquipe({ prefixo, ...dados })]);
      mostrarAviso("ok", `Equipe ${prefixo} cadastrada.`);
    }
    ficha = null;
  }

  async function removerFicha() {
    const equipe = ficha?.equipe;
    if (!equipe || !confirm(`Remover a equipe ${equipe.prefixo} do cadastro?`)) return;
    await api.removerEquipe(equipe.prefixo);
    definirEquipes(equipes.filter((outra) => outra.prefixo !== equipe.prefixo));
    avisarComDesfazer(`${equipe.prefixo} removida do cadastro`, async () =>
      trocarNaLista([await api.criarEquipe({ prefixo: equipe.prefixo, ...dadosDe(equipe) })]),
    );
    ficha = null;
  }

  // ---- Planilha ----

  let exportando = $state(false);
  let importando = $state(false);
  let entradaArquivo: HTMLInputElement | undefined = $state();

  async function exportar() {
    exportando = true;
    try {
      const url = URL.createObjectURL(await api.exportarEquipes());
      const link = document.createElement("a");
      link.href = url;
      link.download = `equipes-paes-${new Date().toISOString().slice(0, 10)}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível exportar.");
    } finally {
      exportando = false;
    }
  }

  // Lê a planilha selecionada: cria e atualiza equipes, mas nunca remove nenhuma.
  async function importarArquivo(evento: Event) {
    const campo = evento.currentTarget as HTMLInputElement;
    const arquivo = campo.files?.[0];
    campo.value = ""; // permite escolher o mesmo arquivo de novo, se precisar reimportar
    if (!arquivo) return;
    const pergunta =
      `Importar equipes de "${arquivo.name}"?\n\nA planilha precisa ter as mesmas colunas da exportada. ` +
      "Prefixo já cadastrado é atualizado, prefixo novo é criado e nenhuma equipe é removida. " +
      "Tipo em branco mantém o que está no cadastro.";
    if (!confirm(pergunta)) return;

    importando = true;
    try {
      const resultado = await api.importarEquipes(arquivo);
      const partes = [plural(resultado.criadas, "criada", "criadas"), plural(resultado.atualizadas, "atualizada", "atualizadas")];
      if (resultado.ignoradas > 0) partes.push(plural(resultado.ignoradas, "linha ignorada", "linhas ignoradas"));
      mostrarAviso(resultado.ignoradas > 0 ? "info" : "ok", `Importação concluída: ${partes.join(", ")}.`);
      // Os erros de linha viram um só aviso, para não empilhar vários na tela.
      if (resultado.erros.length > 0) {
        const restantes = resultado.erros.length - 3;
        mostrarAviso("erro", `${resultado.erros.slice(0, 3).join(" ")}${restantes > 0 ? ` E mais ${plural(restantes, "erro", "erros")}.` : ""}`);
      }
      await carregar();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível importar.");
    } finally {
      importando = false;
    }
  }

  const situacoes: { valor: Mostrar; rotulo: string }[] = [
    { valor: "todas", rotulo: "Todas" },
    { valor: "sem-tipo", rotulo: "Sem tipo" },
    { valor: "inativas", rotulo: "Inativas" },
  ];
</script>

{#snippet caixa(lista: Equipe[], rotulo: string)}
  {@const n = lista.filter((equipe) => marcada.has(equipe.prefixo)).length}
  <label class="caixa">
    <input
      type="checkbox"
      checked={n > 0 && n === lista.length}
      indeterminate={n > 0 && n < lista.length}
      onchange={() => alternarVarias(lista)}
      aria-label={rotulo}
    />
  </label>
{/snippet}

<section class="equipes">
  <header class="topo-pagina">
    <div>
      <h2>Equipes</h2>
      {#if carregou}
        <p>
          <strong>{plural(equipes.length, "equipe", "equipes")}</strong> em {plural(bases.length, "base", "bases")}{#if semTipo > 0}, <strong>{inteiro(semTipo)}</strong> sem tipo definido{/if}
        </p>
      {/if}
    </div>
    <div class="acoes-pagina">
      <div class="alternador" role="group" aria-label="Cadastro">
        <button type="button" aria-pressed={pagina === "equipes"} onclick={() => (pagina = "equipes")}>Equipes</button>
        <button type="button" aria-pressed={pagina === "colaboradores"} onclick={() => (pagina = "colaboradores")}>
          Colaboradores{#if pedidos > 0} <span class="pedidos" aria-label={plural(pedidos, "pedido", "pedidos")}>{inteiro(pedidos)}</span>{/if}
        </button>
        <button type="button" aria-pressed={pagina === "contatos"} onclick={() => (pagina = "contatos")}>Contatos</button>
      </div>
      {#if pagina === "equipes"}
        <button class="botao-secundario" type="button" onclick={exportar} disabled={exportando}>{exportando ? "Exportando..." : "Exportar planilha"}</button>
        {#if podeEditar()}
          <input bind:this={entradaArquivo} type="file" accept=".xlsx" hidden onchange={importarArquivo} />
          <button class="botao-secundario" type="button" onclick={() => entradaArquivo?.click()} disabled={importando}>
            {importando ? "Importando..." : "Importar planilha"}
          </button>
          <button class="botao" type="button" onclick={() => (ficha = { equipe: null })}>Nova equipe</button>
        {/if}
      {/if}
    </div>
  </header>

  {#if pagina === "colaboradores"}
    <Colaboradores {colaboradores} carregar={carregarColaboradores} />
  {:else if pagina === "contatos"}
    <Contatos />
  {:else}
    {#if erro}
      <div class="mensagem mensagem-erro falha" role="alert">
        <span>{erro}</span>
        <button type="button" class="botao-secundario" onclick={carregar}>Tentar de novo</button>
      </div>
    {/if}

    {#if carregando && !carregou}
      <Carregando mensagem="Carregando as equipes..." linhas={4} />
    {:else if carregou}
      {#if podeEditar() && sugestoes.size > 0 && organizar !== "sugestao"}
        <div class="sugestoes">
          <p>
            <strong>Dá para definir o tipo de {plural(sugestoes.size, "equipe", "equipes")} pelo prefixo e pela função.</strong>
            Sem o tipo, quem faz a blitz precisa escolhê-lo no app de campo.
          </p>
          <button type="button" class="botao" onclick={revisarSugestoes}>Revisar sugestões</button>
        </div>
      {/if}

      <div class="filtros" role="search" aria-label="Filtros das equipes">
        <div class="alternador" role="group" aria-label="Mostrar">
          {#each situacoes as s (s.valor)}
            <button type="button" aria-pressed={mostrar === s.valor} onclick={() => escolherMostrar(s.valor)}>
              {s.rotulo} <span class="conta">{inteiro(contarCom({ mostrar: s.valor, ...(s.valor === "sem-tipo" ? { tipo: "" } : {}) }))}</span>
            </button>
          {/each}
        </div>
        <input type="search" class="busca" bind:value={busca} placeholder="Buscar Equipe Campo, Equipe GPM, pessoa ou base" aria-label="Buscar equipe" />
        <button
          type="button"
          class="botao-secundario alternar-filtros"
          aria-expanded={filtrosAbertos}
          aria-controls="mais-filtros-equipes"
          onclick={() => (filtrosAbertos = !filtrosAbertos)}
        >
          Filtros{filtrosLigados > 0 ? ` (${filtrosLigados})` : ""}
        </button>
        <div class="mais-filtros" class:recolhidos={!filtrosAbertos} id="mais-filtros-equipes">
          <select bind:value={filtroProcesso} aria-label="Processo">
            <option value="">Todos os processos</option>
            {#each PROCESSOS as p (p)}<option value={p}>{p} ({inteiro(contarCom({ processo: p }))})</option>{/each}
          </select>
          <select bind:value={filtroBase} aria-label="Base">
            <option value="">Todas as bases</option>
            {#each bases as b (b)}<option value={b}>{b} ({inteiro(contarCom({ base: b }))})</option>{/each}
          </select>
          {#if mostrar !== "sem-tipo"}
            <select bind:value={filtroTipo} aria-label="Tipo de equipe">
              <option value="">Todos os tipos</option>
              {#each tipos as t (t.id)}<option value={t.id}>{t.nome} ({inteiro(contarCom({ tipo: t.id }))})</option>{/each}
            </select>
          {/if}
          <select bind:value={filtroGrupo} aria-label="Grupo">
            <option value="">Todos os grupos</option>
            {#each GRUPOS_EQUIPE as g (g)}<option value={g}>{g} ({inteiro(contarCom({ grupo: g }))})</option>{/each}
          </select>
        </div>
        {#if temFiltro}
          <button type="button" class="botao-texto" onclick={limparFiltros}>Limpar filtros</button>
        {/if}
      </div>

      <section class="lista cartao" aria-label="Equipes">
        <div class="lista-topo">
          {#if podeEditar() && visiveis.length > 0}{@render caixa(visiveis, "Selecionar todas as equipes da lista")}{/if}
          <strong>{plural(visiveis.length, "equipe", "equipes")}</strong>
          <label class="organizar">
            <span>Organizar por</span>
            <select bind:value={organizar}>
              <option value="prefixo">Equipe Campo</option>
              <option value="responsavel">Responsável</option>
              <option value="base">Base</option>
              <option value="tipo">Tipo de equipe</option>
              {#if mostrar === "sem-tipo"}<option value="sugestao">Tipo sugerido</option>{/if}
            </select>
          </label>
        </div>

        {#if visiveis.length === 0}
          <p class="vazio">
            {equipes.length === 0
              ? "Nenhuma equipe cadastrada ainda."
              : temFiltro
                ? "Nenhuma equipe com esses filtros."
                : mostrar === "sem-tipo"
                  ? "Todas as equipes têm tipo definido."
                  : "Nenhuma equipe inativa."}
          </p>
        {/if}

        <!-- Só na tela larga: em telas menores cada linha identifica a Equipe GPM ao lado do código -->
        {#if visiveis.length > 0}
          <div class="titulos" class:com-caixa={podeEditar()} class:com-sugestao={comBotaoDeSugestao} aria-hidden="true">
            <span>Equipe Campo</span>
            <span>Equipe GPM</span>
            <span>Tipo de equipe</span>
            <span>Processo e base</span>
            <span>Responsável</span>
          </div>
        {/if}

        {#each blocos as bloco (bloco.titulo)}
          <section aria-label={bloco.titulo || "Equipes"}>
            {#if bloco.titulo}
              <div class="bloco-topo">
                {#if podeEditar()}{@render caixa(bloco.equipes, `Selecionar todas: ${bloco.titulo}`)}{/if}
                <h3>{bloco.titulo} <span class="conta">{inteiro(bloco.equipes.length)}</span></h3>
              </div>
            {/if}
            <ul>
              {#each bloco.equipes as equipe (equipe.prefixo)}
                {@const sugestao = sugestoes.get(equipe.prefixo)}
                <li class="item" class:marcado={marcada.has(equipe.prefixo)}>
                  {#if podeEditar()}
                    <label class="caixa">
                      <input
                        type="checkbox"
                        checked={marcada.has(equipe.prefixo)}
                        onchange={() => alternar(equipe.prefixo)}
                        aria-label={`Selecionar ${equipe.prefixo}`}
                      />
                    </label>
                  {/if}
                  <button type="button" class="linha" onclick={() => (ficha = { equipe })}>
                    <span class="quem">
                      <strong class="prefixo">{equipe.prefixo}</strong>
                      <SeloGrupo grupo={equipe.grupo} />
                      {#if equipe.status === "inativo"}<span class="chip">Inativa</span>{/if}
                    </span>
                    <span class="gpm" class:suave={!equipe.prefixoAntigo}>
                      <span class="gpm-rotulo">Equipe GPM:</span>
                      {equipe.prefixoAntigo ?? "não informada"}
                    </span>
                    <span class="tipo" class:falta={!equipe.tipoId}>{equipe.tipoId ? nomeTipo(equipe.tipoId) : "Sem tipo"}</span>
                    <span class="onde">{equipe.processo ?? "Sem processo"}{equipe.base ? `, base ${equipe.base}` : ""}</span>
                    <span class="responde">
                      {equipe.responsavel ?? "Sem responsável"}
                      {#if equipe.supervisor && equipe.supervisor !== equipe.responsavel}<span class="suave">supervisão de {equipe.supervisor}</span>{/if}
                    </span>
                    <svg class="seta" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
                  </button>
                  {#if comBotaoDeSugestao}
                    <span class="usar">
                      {#if sugestao}
                        <button type="button" class="botao-secundario" disabled={ocupado} onclick={() => usarSugestao(equipe, sugestao)}>
                          Usar {nomeTipo(sugestao)}
                        </button>
                      {/if}
                    </span>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
        {/each}

        {#if naTela.length > 0}
          <form
            class="barra"
            aria-label="Alterar as equipes selecionadas"
            onsubmit={(evento) => {
              evento.preventDefault();
              if (loteCompleto) void aplicarLote();
            }}
          >
            <strong>{plural(naTela.length, "selecionada", "selecionadas")}</strong>
            <select bind:value={campoLote} onchange={() => (valorEscolhido = null)} aria-label="O que alterar">
              {#each Object.entries(ROTULO_CAMPO) as [campo, rotulo] (campo)}<option value={campo}>{rotulo}</option>{/each}
            </select>
            {#if CAMPOS_DE_TEXTO.includes(campoLote)}
              <input bind:value={valorEscolhido} list="valores-lote" maxlength={campoLote === "base" ? 40 : 120} placeholder="Novo valor" aria-label={`Novo valor: ${ROTULO_CAMPO[campoLote]}`} autocomplete="off" />
              <datalist id="valores-lote">
                {#each campoLote === "base" ? bases : pessoas[campoLote as "supervisor" | "coordenador" | "gerencia"] as valor (valor)}<option value={valor}></option>{/each}
              </datalist>
            {:else}
              <select bind:value={() => valorLote, (valor) => (valorEscolhido = valor)} aria-label={`Novo valor: ${ROTULO_CAMPO[campoLote]}`}>
                <option value={null} disabled>Escolha</option>
                {#each opcoesLote as opcao (opcao.valor)}<option value={opcao.valor}>{opcao.rotulo}</option>{/each}
              </select>
            {/if}
            <span class="barra-acoes">
              <button type="button" class="botao-texto" onclick={() => ((marcadas = []), (valorEscolhido = null))}>Cancelar</button>
              <button type="submit" class="botao" disabled={!loteCompleto || ocupado}>
                {ocupado ? "Salvando..." : loteCompleto ? `Aplicar em ${inteiro(alcanceLote)}` : "Aplicar"}
              </button>
            </span>
          </form>
        {:else if ultimaAcao}
          <div class="barra" role="status">
            <strong>{ultimaAcao.texto}</strong>
            <span class="barra-acoes">
              <button type="button" class="botao-secundario" disabled={ocupado} onclick={desfazer}>Desfazer</button>
            </span>
          </div>
        {/if}
      </section>
    {/if}
  {/if}
</section>

{#if ficha}
  {#key ficha}
    <FichaEquipe
      equipe={ficha.equipe}
      {tipos}
      {bases}
      {pessoas}
      sugestao={ficha.equipe ? (sugestoes.get(ficha.equipe.prefixo) ?? null) : null}
      editavel={podeEditar()}
      salvar={salvarFicha}
      remover={removerFicha}
      fechar={() => (ficha = null)}
    />
  {/key}
{/if}

<style>
  .equipes {
    --colunas: minmax(170px, 1fr) minmax(190px, 1.1fr) minmax(150px, 1fr) minmax(140px, 0.9fr) minmax(160px, 1.1fr) 18px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .equipes :where(ul, p) {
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

  .conta {
    font-size: 0.88em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .suave {
    color: var(--tinta-suave);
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
  }

  .acoes-pagina {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .acoes-pagina > button {
    min-height: 44px;
  }

  .pedidos {
    display: inline-block;
    min-width: 20px;
    margin-left: 4px;
    padding: 0 6px;
    background: var(--atencao);
    border-radius: 10px;
    color: var(--atencao-tinta);
    font-size: 0.82rem;
    line-height: 20px;
    text-align: center;
  }

  .sugestoes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
    padding: 14px 14px 14px 20px;
    background: var(--atencao-suave);
    border-radius: var(--raio);
  }

  .sugestoes p {
    flex: 1 1 320px;
  }

  .sugestoes strong {
    display: block;
    font-weight: 600;
  }

  /* ---------- Filtros ---------- */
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
    max-width: 220px;
  }

  .busca {
    flex: 1 1 240px;
  }

  .alternar-filtros {
    display: none;
    min-height: 44px;
  }

  /* ---------- Lista ---------- */
  .lista-topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    min-height: 60px;
    padding: 8px 14px 8px 20px;
  }

  .organizar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-left: auto;
    color: var(--tinta-suave);
  }

  .organizar select {
    height: 44px;
    color: var(--tinta);
  }

  .bloco-topo {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 46px;
    padding: 0 20px;
    background: var(--superficie);
    border-top: 1px solid var(--borda);
  }

  .bloco-topo h3 {
    font-size: 1.1rem;
    letter-spacing: 0.02em;
  }

  .vazio {
    padding: 22px 20px;
    border-top: 1px solid var(--borda);
    color: var(--tinta-suave);
  }

  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding-left: 20px;
    border-top: 1px solid var(--borda);
    transition: background-color 160ms ease;
  }

  .item:hover {
    background: color-mix(in srgb, var(--primaria) 7%, transparent);
  }

  .item.marcado {
    background: var(--primaria-suave);
  }

  /* A área de toque passa do desenho da caixa */
  .caixa {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    margin-left: -12px;
    cursor: pointer;
  }

  .caixa input {
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--primaria);
    cursor: inherit;
  }

  .linha {
    display: grid;
    flex: 1;
    grid-template-columns: var(--colunas);
    align-items: center;
    gap: 2px 18px;
    min-width: 0;
    min-height: 54px;
    padding: 8px 14px 8px 0;
    background: none;
    border: 0;
    text-align: left;
  }

  .linha:focus-visible {
    outline-offset: -3px;
  }

  .quem {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
  }

  /* A fonte de código só tem o peso médio */
  .prefixo {
    font-family: var(--fonte-codigo);
    font-weight: 500;
    letter-spacing: -0.01em;
  }

  .gpm {
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .gpm-rotulo {
    display: none;
    color: var(--tinta-suave);
  }

  /* Os mesmos recuos da linha: caixa de seleção à esquerda e, na lista das sem tipo, o botão da sugestão à direita */
  .titulos {
    display: grid;
    grid-template-columns: var(--colunas);
    gap: 2px 18px;
    padding: 9px 14px 9px 20px;
    background: var(--superficie);
    border-top: 1px solid var(--borda);
    color: var(--tinta-suave);
    font-size: 0.88rem;
    font-weight: 600;
  }

  .titulos.com-caixa {
    padding-left: 62px;
  }

  .titulos.com-sugestao {
    padding-right: 264px;
  }

  .tipo {
    font-weight: 500;
  }

  .falta {
    color: var(--atencao-texto);
    font-weight: 600;
  }

  .onde {
    color: var(--tinta-suave);
  }

  .responde {
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .responde .suave {
    display: block;
    font-size: 0.88rem;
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

  /* A mesma largura em todas as linhas, com ou sem sugestão: as colunas continuam alinhadas */
  .usar {
    flex: none;
    width: 226px;
    margin-right: 14px;
    text-align: right;
  }

  .usar button {
    min-height: 40px;
  }

  /* Alteração em várias ou desfazer: acompanha a rolagem no pé da lista */
  .barra {
    position: sticky;
    bottom: 12px;
    z-index: 4;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin: 12px;
    padding: 10px 10px 10px 16px;
    background: var(--superficie);
    border: 1px solid var(--borda-forte);
    border-radius: var(--raio);
    box-shadow: var(--sombra-envio);
  }

  .barra select,
  .barra input {
    height: 44px;
  }

  .barra-acoes {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .barra button {
    min-height: 44px;
  }

  @media (max-width: 1320px) {
    .titulos {
      display: none;
    }

    .gpm-rotulo {
      display: inline;
    }

    .linha {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 18px;
    }

    .seta {
      grid-row: 1 / 4;
      grid-column: 3;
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

    .alternador button {
      flex: 1;
      min-height: 44px;
      padding: 0 6px;
    }

    .acoes-pagina > button {
      flex: 1 1 40%;
    }

    .acoes-pagina > .botao {
      flex-basis: 100%;
    }

    .sugestoes {
      padding: 14px 16px;
    }

    .sugestoes button {
      width: 100%;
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

    .lista-topo,
    .bloco-topo,
    .item {
      padding-left: 16px;
    }

    .organizar span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    .item {
      flex-wrap: wrap;
      gap: 0 6px;
    }

    .linha {
      flex-basis: 70%;
      grid-template-columns: minmax(0, 1fr) 18px;
      padding-block: 10px;
    }

    .linha > :not(.seta) {
      grid-column: 1;
    }

    .seta {
      grid-row: 1 / 6;
      grid-column: 2;
    }

    .gpm,
    .onde,
    .responde {
      font-size: 0.92rem;
    }

    /* Alinhado ao texto, depois da caixa de seleção */
    .usar {
      flex: 1 1 100%;
      width: auto;
      margin: 0 0 0 38px;
      text-align: left;
    }

    .usar button {
      min-height: 44px;
      margin-bottom: 12px;
    }

    .barra select,
    .barra input {
      flex: 1 1 130px;
      min-width: 0;
    }

    .barra > strong,
    .barra-acoes {
      flex: 1 1 100%;
    }

    .barra-acoes > .botao,
    .barra-acoes > .botao-secundario {
      flex: 1;
    }

    /* A barra de abas do app fica no rodapé: esta para logo acima */
    .barra {
      bottom: calc(70px + env(safe-area-inset-bottom));
    }
  }
</style>
