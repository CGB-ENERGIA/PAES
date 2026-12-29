<script lang="ts">
  import { onMount, tick } from "svelte";
  import materiaisJson from "../lib/data/materiais.json";
  import { dataHoje, formatarData } from "../lib/format";
  import {
    blitzDoEncarregado,
    FOTOS_MAXIMO,
    FOTOS_MINIMO,
    INSPETOR_MAXIMO,
    INSPETOR_MINIMO,
    PROCESSOS,
  } from "../lib/compartilhado";
  import { mostrarAviso } from "../lib/avisos.svelte";
  import { fila, type BlitzPendente, type FotoPendente } from "../lib/fila";
  import {
    apagarConclusao,
    guardarAviso,
    guardarConclusao,
    lerConclusao,
    linkWhatsapp,
    listarAvisos,
    removerAviso,
    type AvisoPendente,
    type Conclusao,
    type Relatorio,
  } from "./conclusao";
  import Camera, { temCamera } from "./Camera.svelte";
  import { reduzirFoto } from "./foto";
  import TelaEnvio from "./TelaEnvio.svelte";
  import type { AvisoBlitz, EscopoBlitz, ItemCampo, Materiais, MateriaisCampo, NovaBlitz, NovoItemBlitz, SituacaoEpi } from "../lib/tipos";
  import BuscaEquipe from "../lib/components/BuscaEquipe.svelte";
  import BuscaColaborador from "../lib/components/BuscaColaborador.svelte";
  import Avisos from "../lib/components/Avisos.svelte";
  import { apiCampo, envioAdiavel, type EquipeCampo } from "./api";
  import { guardarPedido, listarPedidos, removerPedido } from "./pedidos";
  import { aoTerNovaVersao } from "./pwa";
  import { apagarRascunho, fotosDoRascunho, guardarRascunho, lerRascunho, type Rascunho } from "./rascunho";

  type Situacao = "ok" | "nao_ok" | "faltante" | "na";
  interface Escolha {
    situacao: Situacao;
    quantidade: number;
    observacao: string;
  }

  // A lista de materiais vem da API e muda quando um administrador edita o catálogo. Até ela chegar (ou sem sinal e
  // sem cópia guardada), vale a do arquivo do código. A versão vai junto com a blitz, para o servidor saber qual lista
  // o celular viu.
  const arquivo = materiaisJson as Materiais;
  let materiais = $state<MateriaisCampo>({ tipos: arquivo.tipos, itens: arquivo.itens, versao: null });
  const LIMITE_COLABORADORES = 30;
  // N/A (não se aplica) só aparece quando o servidor já sabe guardar.
  const opcoes = $derived<{ valor: Situacao; rotulo: string }[]>([
    { valor: "ok", rotulo: "OK" },
    { valor: "nao_ok", rotulo: "Troca" },
    { valor: "faltante", rotulo: "Faltante" },
    ...(materiais.naoSeAplica ? [{ valor: "na" as const, rotulo: "N/A" }] : []),
  ]);

  let equipes = $state<EquipeCampo[]>([]);
  let online = $state(navigator.onLine);

  let data = $state(dataHoje());
  let prefixo = $state("");
  let tipoEscolhido = $state("");
  let processoEscolhido = $state("");
  let colaboradores = $state<string[]>([""]);
  // Nomes aprovados, para sugestão. Vazio enquanto não carrega ou se o servidor não responder.
  let sugestoes = $state<string[]>([]);
  let solicitando = $state(false);
  // Situação de cada item, pelo código do item. EPC é da equipe; EPI é de um colaborador por blitz. Os códigos de EPI e
  // de EPC não se repetem, então uma lista só serve aos dois.
  let escolhas = $state<Record<number, Escolha>>({});
  // EPI individual: o colaborador desta blitz.
  let pessoa = $state("");

  let pendentes = $state<BlitzPendente[]>([]);
  let enviando = $state(false);
  let enviandoFila = $state(false);

  // Quem faz a inspeção. O nome fica guardado no celular: o encarregado costuma ser o mesmo a cada blitz.
  const CHAVE_INSPETOR = "paes:inspetor";
  function lerInspetor(): string {
    try {
      return localStorage.getItem(CHAVE_INSPETOR) ?? "";
    } catch {
      return "";
    }
  }
  let inspetor = $state(lerInspetor());
  const inspetorNormalizado = $derived(inspetor.replace(/\s+/g, " ").trim());
  const inspetorValido = $derived(
    inspetorNormalizado.length >= INSPETOR_MINIMO && inspetorNormalizado.length <= INSPETOR_MAXIMO,
  );

  $effect(() => {
    const nome = inspetorNormalizado;
    try {
      if (nome) localStorage.setItem(CHAVE_INSPETOR, nome);
    } catch {
      // Sem armazenamento: o nome só precisa ser digitado de novo na próxima blitz.
    }
  });

  // Fotos de evidência, tiradas ao final da inspeção. Cada uma já é um JPEG reduzido; a miniatura usa um endereço
  // temporário do navegador, que é liberado quando a foto sai da tela.
  interface FotoTirada {
    id: string;
    blob: Blob;
    url: string;
  }
  let fotos = $state.raw<FotoTirada[]>([]);
  // Foto de cada item em Troca, pelo código do item: o inspetor fotografa o que vai ser trocado. É obrigatória.
  let fotosTroca = $state.raw<Record<number, FotoTirada>>({});

  // Para onde vai a próxima foto: a evidência da inspeção ou um item em Troca (o código dele).
  type AlvoFoto = "evidencia" | number;
  let alvoFoto = $state<AlvoFoto | null>(null);
  let cameraAberta = $state(false);
  let processandoFoto = $state(false);
  let erroFoto = $state<{ alvo: AlvoFoto; mensagem: string } | null>(null);
  // Câmera do celular, em outro aplicativo: só quando a de dentro da página não funciona.
  let entradaFoto: HTMLInputElement | undefined = $state();

  function pedirFoto(alvo: AlvoFoto) {
    if (processandoFoto) return;
    alvoFoto = alvo;
    erroFoto = null;
    if (temCamera()) cameraAberta = true;
    else entradaFoto?.click();
  }

  function usarCameraDoCelular() {
    cameraAberta = false;
    entradaFoto?.click();
  }

  async function receberFoto(blob: Blob) {
    cameraAberta = false;
    const alvo = alvoFoto;
    if (alvo === null) return;
    const foto: FotoTirada = { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) };
    if (alvo === "evidencia") {
      if (fotos.length >= FOTOS_MAXIMO) return URL.revokeObjectURL(foto.url);
      fotos = [...fotos, foto];
    } else {
      removerFotoTroca(alvo);
      fotosTroca = { ...fotosTroca, [alvo]: foto };
    }
    await fotosDoRascunho.guardar(foto.id, blob);
  }

  async function aoEscolherArquivo(evento: Event) {
    const entrada = evento.currentTarget as HTMLInputElement;
    const arquivo = entrada.files?.[0];
    entrada.value = "";
    const alvo = alvoFoto;
    if (!arquivo || alvo === null) return;
    processandoFoto = true;
    try {
      await receberFoto(await reduzirFoto(arquivo));
    } catch (falha) {
      erroFoto = { alvo, mensagem: falha instanceof Error ? falha.message : "Não foi possível preparar a foto." };
    } finally {
      processandoFoto = false;
    }
  }

  function largarFoto(foto: FotoTirada) {
    URL.revokeObjectURL(foto.url);
    void fotosDoRascunho.apagar(foto.id);
  }

  function removerFoto(id: string) {
    const foto = fotos.find((f) => f.id === id);
    if (foto) largarFoto(foto);
    fotos = fotos.filter((f) => f.id !== id);
    erroFoto = null;
  }

  function limparFotos() {
    fotos.forEach(largarFoto);
    fotos = [];
    erroFoto = null;
  }

  function removerFotoTroca(itemId: number) {
    const foto = fotosTroca[itemId];
    if (!foto) return;
    largarFoto(foto);
    const { [itemId]: _removida, ...resto } = fotosTroca;
    fotosTroca = resto;
  }

  function limparFotosTroca() {
    Object.values(fotosTroca).forEach(largarFoto);
    fotosTroca = {};
    erroFoto = null;
  }

  const caminhoDaFoto = (id: string) => `campo/${id}.jpg`;

  // Envia as fotos antes da blitz. O identificador vem do celular, então reenviar a mesma foto não duplica.
  async function enviarFotos(lista: FotoPendente[], aoEnviar?: (feitas: number) => void) {
    for (const [posicao, foto] of lista.entries()) {
      await apiCampo.enviarFoto(foto.id, foto.blob);
      aoEnviar?.(posicao + 1);
    }
  }

  // ---- Tela de envio e conclusão ----

  // Aberta ao registrar: mostra o envio e, no fim, o resultado, o aviso no WhatsApp e o PDF.
  let relatorio = $state.raw<Relatorio | null>(null);
  let envio = $state.raw<{ feitas: number; total: number } | null>(null);
  let conclusao = $state.raw<Conclusao | null>(null);
  // As fotos da inspeção concluída, que saem do formulário mas ainda servem à tela e ao PDF.
  let fotosConcluidas = $state.raw<FotoTirada[]>([]);
  const miniaturas = $derived(
    Object.fromEntries([...fotosConcluidas, ...fotos, ...Object.values(fotosTroca)].map((foto) => [foto.id, foto.url])),
  );
  const lerFotoConcluida = async (id: string) =>
    fotosConcluidas.find((foto) => foto.id === id)?.blob ?? (await fotosDoRascunho.ler(id));

  // Avisos de pendência que ainda não foram abertos no WhatsApp.
  let avisosPendentes = $state.raw<AvisoPendente[]>(listarAvisos());

  function definirConclusao(nova: Conclusao) {
    conclusao = nova;
    guardarConclusao(nova);
  }

  // Chega quando a blitz é gravada: na hora ou, sem sinal, quando a fila do celular consegue enviar.
  function receberAviso(blitz: NovaBlitz, aviso: AvisoBlitz | null) {
    const id = blitz.idCliente;
    if (!id) return;
    if (aviso) {
      avisosPendentes = guardarAviso({
        id,
        prefixo: blitz.prefixo,
        data: blitz.data,
        nomes: blitz.colaboradores,
        criadoEm: Date.now(),
        aviso,
      });
    }
    if (conclusao?.relatorio.id === id) definirConclusao({ ...conclusao, enviada: true, aviso });
  }

  function aoAvisar() {
    if (!conclusao) return;
    avisosPendentes = removerAviso(conclusao.relatorio.id);
    definirConclusao({ ...conclusao, avisado: true });
  }

  function dispensarAviso(item: AvisoPendente) {
    if (!confirm(`Dispensar o aviso da equipe ${item.prefixo}? A pendência continua no Controle.`)) return;
    avisosPendentes = removerAviso(item.id);
  }

  function fecharConclusao() {
    apagarConclusao();
    fotosConcluidas.forEach(largarFoto);
    fotosConcluidas = [];
    conclusao = null;
    relatorio = null;
    window.scrollTo({ top: 0 });
  }

  function montarRelatorio(id: string): Relatorio {
    return {
      id,
      escopo: modo === "epi" ? "epi" : "epc",
      data,
      concluidoEm: Date.now(),
      prefixo: prefixoNormalizado,
      tipo: nomeTipo(tipoId),
      processo: processoDaBlitz ?? "",
      rotuloNomes: modo === "epi" ? "Colaborador" : porEncarregado ? "Encarregado" : "Colaboradores",
      nomes: nomesDaBlitz,
      inspetor: inspetorNormalizado,
      itens: itensDoModo.map((item) => {
        const escolha = escolhas[item.id];
        return {
          descricao: item.descricao,
          situacao: escolha.situacao,
          exigida: exigidaDe(item),
          quantidade: escolha.quantidade,
          observacao: item.grupo === "EPC" && escolha.situacao !== "ok" && escolha.situacao !== "na" ? escolha.observacao.trim() : "",
          prioridade: item.prioridade ?? false,
          ...(escolha.situacao === "nao_ok" && fotosTroca[item.id] ? { foto: fotosTroca[item.id].id } : {}),
        };
      }),
      fotos: fotos.map((foto) => foto.id),
    };
  }

  const prefixoNormalizado = $derived(prefixo.trim().toUpperCase());
  const equipeCadastrada = $derived(equipes.find((equipe) => equipe.prefixo === prefixoNormalizado));
  // Equipe cadastrada com tipo usa o tipo do cadastro. Equipe nova, ou sem tipo, usa o tipo escolhido na tela.
  const tipoId = $derived(equipeCadastrada?.tipoId ?? (tipoEscolhido || null));
  // Processo do cadastro quando existe; equipe nova precisa escolher um.
  const processoDaBlitz = $derived(equipeCadastrada?.processo ?? (processoEscolhido || null));
  const itens = $derived(
    tipoId ? materiais.itens.filter((item) => (item.quantidades[tipoId] ?? 0) > 0) : [],
  );
  const colaboradoresValidos = $derived(colaboradores.map((nome) => nome.trim()).filter(Boolean));
  const itensEpi = $derived(itens.filter((item) => item.grupo === "EPI"));
  const itensEpc = $derived(itens.filter((item) => item.grupo === "EPC"));

  // Primeira escolha da blitz: EPI (um colaborador de cada vez) ou EPC (a equipe e os nomes dos membros). Só o
  // escolhido é exigido e enviado; o outro vira outra blitz.
  let modo = $state<"epi" | "epc" | null>(null);
  const escopo = $derived<EscopoBlitz>(modo === "epi" ? "epi" : "epc");
  const incluiEpi = $derived(modo === "epi");
  const incluiEpc = $derived(modo === "epc");
  const itensDoModo = $derived(modo === "epi" ? itensEpi : modo === "epc" ? itensEpc : []);

  const pessoaNormalizada = $derived(pessoa.replace(/\s+/g, " ").trim());
  const pessoaValida = $derived(pessoaNormalizada.length >= 3 && pessoaNormalizada.length <= 120);

  // GOMAN com EPC: pede o nome do encarregado no lugar dos colaboradores. O servidor guarda o nome na lista de nomes
  // da blitz, então ele vale como o único "colaborador" dela.
  const porEncarregado = $derived(blitzDoEncarregado(escopo, modo === "epc" ? processoDaBlitz : null));
  let encarregado = $state("");
  const encarregadoNormalizado = $derived(encarregado.replace(/\s+/g, " ").trim());
  const encarregadoValido = $derived(encarregadoNormalizado.length >= 3 && encarregadoNormalizado.length <= 120);
  // Os nomes que a blitz leva: o colaborador do EPI, o encarregado ou os colaboradores digitados.
  const nomesDaBlitz = $derived(
    modo === "epi"
      ? pessoaValida
        ? [pessoaNormalizada]
        : []
      : porEncarregado
        ? encarregadoValido
          ? [encarregadoNormalizado]
          : []
        : colaboradoresValidos,
  );
  const respondidos = $derived(itensDoModo.filter((item) => escolhas[item.id]).length);
  const faltam = $derived(itensDoModo.length - respondidos);
  // Uma blitz com tudo N/A não verificou nada.
  const tudoNa = $derived(itensDoModo.length > 0 && itensDoModo.every((item) => escolhas[item.id]?.situacao === "na"));
  // Itens em Troca ainda sem a foto do item.
  const semFotoTroca = $derived(
    itensDoModo.filter((item) => escolhas[item.id]?.situacao === "nao_ok" && !fotosTroca[item.id]).length,
  );
  const percentual = $derived(itensDoModo.length > 0 ? Math.round((respondidos / itensDoModo.length) * 100) : 0);

  function escolherModo(novo: "epi" | "epc") {
    modo = novo;
    antesDaMarcacao = null;
    caixaQuantidade = null;
    window.scrollTo({ top: 0 });
  }

  // Volta à escolha de EPI ou EPC. O que já foi digitado (equipe, nomes) fica; as respostas do checklist saem.
  function voltarParaEscolha() {
    const temResposta = Object.keys(escolhas).length > 0;
    if (temResposta && !confirm("Voltar à escolha? As respostas do checklist serão descartadas.")) return;
    escolhas = {};
    limparFotosTroca();
    antesDaMarcacao = null;
    caixaQuantidade = null;
    modo = null;
  }

  const podeEnviar = $derived(
    modo !== null &&
      prefixoNormalizado.length > 0 &&
      prefixoNormalizado.length <= 20 &&
      Boolean(tipoId) &&
      Boolean(processoDaBlitz) &&
      nomesDaBlitz.length > 0 &&
      itensDoModo.length > 0 &&
      faltam === 0 &&
      !tudoNa &&
      semFotoTroca === 0 &&
      inspetorValido &&
      fotos.length >= FOTOS_MINIMO &&
      !processandoFoto,
  );

  // O que ainda impede o envio, em termos curtos. Fica sempre visível na barra de envio.
  const faltando = $derived.by(() => {
    const lista: string[] = [];
    if (prefixoNormalizado.length === 0) lista.push("prefixo");
    if (prefixoNormalizado && !tipoId) lista.push("tipo");
    if (prefixoNormalizado && !processoDaBlitz) lista.push("processo");
    if (nomesDaBlitz.length === 0) lista.push(porEncarregado ? "encarregado" : "colaborador");
    if (!inspetorValido) lista.push("inspetor");
    if (tipoId && faltam > 0) lista.push(`${faltam} ${faltam === 1 ? "item" : "itens"}`);
    if (tudoNa) lista.push("um item que não seja N/A");
    if (semFotoTroca > 0) lista.push(`${semFotoTroca} ${semFotoTroca === 1 ? "foto de troca" : "fotos de troca"}`);
    if (fotos.length < FOTOS_MINIMO || processandoFoto) lista.push("foto");
    return lista;
  });
  const resumoFalta = $derived(
    faltando.length === 0 ? "Pronto para registrar" : `Falta: ${faltando.join(", ")}`,
  );
  // Respostas de antes de "Marcar restantes como OK", para desfazer até a próxima ação.
  let antesDaMarcacao = $state<Record<number, Escolha> | null>(null);

  // Troca ou Faltante de um item com mais de uma unidade exigida: o modal pergunta quantas.
  let caixaQuantidade = $state<{ item: ItemCampo; situacao: "nao_ok" | "faltante"; quantidade: number } | null>(null);

  function nomeTipo(id: string | null): string {
    if (!id) return "Sem tipo";
    return materiais.tipos.find((tipo) => tipo.id === id)?.nome ?? id;
  }

  function exigidaDe(item: ItemCampo): number {
    return tipoId ? (item.quantidades[tipoId] ?? 0) : 0;
  }

  // Converte a escolha da tela nas duas contagens que o servidor usa para derivar o status do item.
  function paraEnvio(item: ItemCampo): NovoItemBlitz | null {
    const escolha = escolhas[item.id];
    // N/A vai numa lista à parte.
    if (!escolha || escolha.situacao === "na") return null;
    const exigida = exigidaDe(item);
    const observacao = escolha.observacao.trim() || undefined;
    if (escolha.situacao === "ok") return { itemId: item.id, encontrada: exigida, naoConforme: 0 };
    if (escolha.situacao === "nao_ok") {
      const foto = fotosTroca[item.id];
      return {
        itemId: item.id,
        encontrada: exigida,
        naoConforme: escolha.quantidade,
        observacao,
        ...(foto ? { foto: caminhoDaFoto(foto.id) } : {}),
      };
    }
    return { itemId: item.id, encontrada: exigida - escolha.quantidade, naoConforme: 0, observacao };
  }

  // Situação de EPI no formato do servidor: Não OK vira Troca.
  function situacaoEpi(situacao: Exclude<Situacao, "na">): SituacaoEpi {
    return situacao === "nao_ok" ? "troca" : situacao;
  }

  function escolher(item: ItemCampo, situacao: Situacao) {
    antesDaMarcacao = null;
    const atual = escolhas[item.id];
    const exigida = exigidaDe(item);
    if ((situacao === "nao_ok" || situacao === "faltante") && exigida > 1) {
      const anterior = atual?.situacao === "nao_ok" || atual?.situacao === "faltante" ? atual.quantidade : 1;
      caixaQuantidade = { item, situacao, quantidade: Math.min(Math.max(anterior, 1), exigida) };
      return;
    }
    if (situacao !== "nao_ok") removerFotoTroca(item.id);
    escolhas[item.id] = { situacao, quantidade: 1, observacao: atual?.observacao ?? "" };
  }

  function ajustarQuantidade(delta: number) {
    if (!caixaQuantidade) return;
    const exigida = exigidaDe(caixaQuantidade.item);
    caixaQuantidade = {
      ...caixaQuantidade,
      quantidade: Math.min(Math.max(caixaQuantidade.quantidade + delta, 1), exigida),
    };
  }

  function confirmarQuantidade() {
    if (!caixaQuantidade) return;
    const { item, situacao, quantidade } = caixaQuantidade;
    if (situacao !== "nao_ok") removerFotoTroca(item.id);
    escolhas[item.id] = { situacao, quantidade, observacao: escolhas[item.id]?.observacao ?? "" };
    caixaQuantidade = null;
  }

  // Marca como OK só os itens ainda sem resposta, depois de confirmar a quantidade.
  // Os que já têm situação não são alterados. Um desfazer fica disponível até a próxima ação.
  function marcarRestantesOk() {
    if (faltam === 0) return;
    const alvo = modo === "epi" ? `de EPI de ${pessoaNormalizada || "colaborador"}` : "de EPC";
    if (!confirm(`Marcar ${faltam} ${faltam === 1 ? "item" : "itens"} ${alvo} como OK?`)) return;
    const anteriores = $state.snapshot(escolhas) as Record<number, Escolha>;
    for (const item of itensDoModo) {
      if (!escolhas[item.id]) escolher(item, "ok");
    }
    antesDaMarcacao = anteriores;
  }

  function desfazerMarcacao() {
    if (!antesDaMarcacao) return;
    escolhas = antesDaMarcacao;
    antesDaMarcacao = null;
  }

  // Depois de registrar. No EPI individual a equipe fica e só o colaborador muda, para a próxima pessoa; no EPC
  // volta tudo à escolha de EPI ou EPC.
  function limparFormulario() {
    envioPendente = null;
    escolhas = {};
    limparFotosTroca();
    antesDaMarcacao = null;
    caixaQuantidade = null;
    // O nome do inspetor fica: a próxima equipe costuma ser inspecionada por quem acabou de registrar.
    limparFotos();
    if (modo === "epi") {
      pessoa = "";
      return;
    }
    prefixo = "";
    tipoEscolhido = "";
    processoEscolhido = "";
    colaboradores = [""];
    encarregado = "";
    pessoa = "";
    modo = null;
  }

  // ---- Rascunho ----

  // Nada é gravado antes de o rascunho anterior ser lido, para não apagá-lo com a tela ainda vazia.
  let recuperado = $state(false);
  let envioPendente: Rascunho["envio"] = null;

  const temPreenchimento = $derived(
    modo !== null &&
      (Object.keys(escolhas).length > 0 ||
        fotos.length > 0 ||
        pessoa.trim() !== "" ||
        encarregado.trim() !== "" ||
        colaboradores.some((nome) => nome.trim() !== "")),
  );

  function salvarRascunho() {
    guardarRascunho({
      salvoEm: Date.now(),
      modo,
      data,
      prefixo,
      equipe: equipeCadastrada ?? null,
      tipoEscolhido,
      processoEscolhido,
      colaboradores,
      pessoa,
      encarregado,
      escolhas,
      fotos: fotos.map((foto) => foto.id),
      fotosTroca: Object.fromEntries(Object.entries(fotosTroca).map(([itemId, foto]) => [itemId, foto.id])),
      envio: envioPendente,
      rolagem: Math.round(window.scrollY),
    });
  }

  // A cada resposta, nome ou foto. O celular fecha a página sem avisar, então não dá para deixar para depois.
  $effect(() => {
    if (!recuperado) return;
    if (temPreenchimento) salvarRascunho();
    else apagarRascunho();
  });

  const abrirFoto = async (id: string): Promise<FotoTirada | null> => {
    const blob = await fotosDoRascunho.ler(id);
    return blob ? { id, blob, url: URL.createObjectURL(blob) } : null;
  };

  // O celular fechou o PAES com a conclusão aberta (ao ir para o WhatsApp, por exemplo): ela volta, com as fotos.
  async function recuperarConclusao(guardada: Conclusao) {
    const idsDasFotos = [...guardada.relatorio.fotos, ...guardada.relatorio.itens.flatMap((item) => (item.foto ? [item.foto] : []))];
    relatorio = guardada.relatorio;
    conclusao = guardada;
    // No EPI a equipe continua para o próximo colaborador.
    if (guardada.relatorio.escopo === "epi" && modo === null) {
      modo = "epi";
      prefixo = guardada.relatorio.prefixo;
    }
    fotosConcluidas = (await Promise.all(idsDasFotos.map(abrirFoto))).filter((foto) => foto !== null);
  }

  async function recuperarRascunho() {
    const rascunho = lerRascunho();
    const guardada = lerConclusao();
    if (rascunho?.modo) {
      modo = rascunho.modo;
      data = rascunho.data;
      prefixo = rascunho.prefixo;
      if (rascunho.equipe && equipes.length === 0) equipes = [rascunho.equipe];
      tipoEscolhido = rascunho.tipoEscolhido;
      processoEscolhido = rascunho.processoEscolhido;
      colaboradores = rascunho.colaboradores.length > 0 ? rascunho.colaboradores : [""];
      pessoa = rascunho.pessoa;
      encarregado = rascunho.encarregado;
      escolhas = rascunho.escolhas;
      envioPendente = rascunho.envio;

      fotos = (await Promise.all(rascunho.fotos.map(abrirFoto))).filter((foto) => foto !== null);
      const trocas = await Promise.all(
        Object.entries(rascunho.fotosTroca).map(async ([itemId, id]) => [itemId, await abrirFoto(id)] as const),
      );
      fotosTroca = Object.fromEntries(trocas.filter(([, foto]) => foto !== null)) as Record<number, FotoTirada>;

      mostrarAviso("info", "Continuamos de onde você parou. Se estava tirando uma foto, tire de novo.", 9000);
      await tick();
      window.scrollTo(0, rascunho.rolagem);
    } else if (guardada) {
      await recuperarConclusao(guardada);
    }
    if (!conclusao) apagarConclusao();
    recuperado = true;
    await fotosDoRascunho.manterSo([...fotos, ...Object.values(fotosTroca), ...fotosConcluidas].map((foto) => foto.id));
  }

  // O código que impede blitz repetida. Se o envio anterior parou no meio (o app fechou, por exemplo) e nada mudou desde
  // então, vale o mesmo: o servidor reconhece a blitz que já tinha chegado.
  function codigoDoEnvio(blitz: NovaBlitz): string {
    const conteudo = JSON.stringify(blitz);
    if (envioPendente?.conteudo !== conteudo) envioPendente = { idCliente: crypto.randomUUID(), conteudo };
    salvarRascunho();
    return envioPendente.idCliente;
  }

  async function carregarEquipes() {
    try {
      equipes = await apiCampo.equipes();
    } catch {
      // Sem sinal: a lista guardada pelo navegador continua valendo; o prefixo também pode ser digitado.
    }
  }

  async function carregarMateriais() {
    try {
      materiais = await apiCampo.materiais();
    } catch {
      // Sem sinal: vale a última lista guardada pelo navegador ou, na falta dela, a do arquivo do código.
    }
  }

  async function carregarSugestoes() {
    try {
      sugestoes = await apiCampo.colaboradores();
    } catch {
      // Sem sugestões, o nome continua podendo ser digitado.
    }
  }

  // Envia o pedido de cadastro de um nome novo. Ele pode ser usado nesta blitz enquanto espera aprovação.
  async function solicitarCadastro(nome: string) {
    solicitando = true;
    try {
      const resultado = await apiCampo.solicitarColaborador(nome);
      if (resultado.status === "aprovado") {
        mostrarAviso("ok", `${resultado.nome} já está cadastrado.`);
        if (!sugestoes.includes(resultado.nome)) sugestoes = [...sugestoes, resultado.nome];
      } else {
        mostrarAviso(
          "info",
          `Pedido enviado para ${resultado.nome}. Você pode usar o nome nesta blitz; ele vira sugestão depois da aprovação.`,
        );
      }
    } catch (falha) {
      if (envioAdiavel(falha)) {
        // Sem sinal: o pedido fica guardado e vai sozinho quando a conexão voltar.
        guardarPedido(nome);
        mostrarAviso(
          "info",
          `Sem conexão: o pedido de cadastro de ${nome} foi guardado e será enviado quando houver sinal. Você pode usar o nome nesta blitz.`,
        );
      } else {
        mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível enviar o pedido.");
      }
    } finally {
      solicitando = false;
    }
  }

  // Envia os pedidos de cadastro guardados sem sinal. Para ao primeiro sinal de que ainda não há conexão.
  async function enviarPedidosGuardados() {
    for (const nome of listarPedidos()) {
      try {
        const resultado = await apiCampo.solicitarColaborador(nome);
        removerPedido(nome);
        if (resultado.status === "aprovado" && !sugestoes.includes(resultado.nome)) {
          sugestoes = [...sugestoes, resultado.nome];
        }
      } catch (falha) {
        if (envioAdiavel(falha)) return;
        // Recusado pelo servidor (nome inválido): não adianta tentar de novo.
        removerPedido(nome);
      }
    }
  }

  async function carregarPendentes() {
    try {
      pendentes = await fila.listar();
    } catch {
      pendentes = [];
    }
  }

  // Envia as blitz guardadas, na ordem em que foram feitas. Para ao primeiro sinal de que ainda não há conexão.
  async function enviarPendentes(manual: boolean) {
    if (enviandoFila) return;
    enviandoFila = true;
    let enviadas = 0;
    try {
      for (const item of await fila.listar()) {
        if (item.erro && !manual) continue;
        try {
          // Blitz guardada antes da exigência de fotos não tem nenhuma para enviar.
          await enviarFotos(item.fotos ?? []);
          const { aviso } = await apiCampo.registrarBlitz(item.payload);
          await fila.remover(item.id);
          receberAviso(item.payload, aviso ?? null);
          enviadas++;
        } catch (falha) {
          if (envioAdiavel(falha)) break;
          await fila.guardar({
            ...item,
            erro: falha instanceof Error ? falha.message : "Não foi possível enviar esta blitz.",
          });
        }
      }
    } catch {
      // Armazenamento do celular indisponível: nada a enviar agora.
    } finally {
      enviandoFila = false;
    }
    if (enviadas > 0) mostrarAviso("ok", `${enviadas} blitz(es) enviada(s).`);
    await carregarPendentes();
  }

  async function descartar(id: string) {
    if (!confirm("Descartar esta blitz guardada? Ela não será enviada e não pode ser recuperada.")) return;
    await fila.remover(id);
    await carregarPendentes();
  }

  async function registrar() {
    // O botão só fica ativo com tudo preenchido; o que falta aparece ao lado, na barra.
    if (!podeEnviar || !tipoId) return;
    // Evidência da inspeção e fotos das trocas sobem juntas (e ficam juntas na fila sem sinal); só a evidência vai em `fotos`.
    const fotosDaEvidencia: FotoPendente[] = fotos.map((foto) => ({ id: foto.id, blob: foto.blob }));
    const fotosDasTrocas: FotoPendente[] = itensDoModo
      .filter((item) => escolhas[item.id]?.situacao === "nao_ok" && fotosTroca[item.id])
      .map((item) => ({ id: fotosTroca[item.id].id, blob: fotosTroca[item.id].blob }));
    const fotosParaEnvio = [...fotosDaEvidencia, ...fotosDasTrocas];
    const blitz: NovaBlitz = {
      inspetor: inspetorNormalizado,
      // O caminho de cada foto vem do identificador gerado aqui, então vale igual enviando agora ou depois.
      fotos: fotosDaEvidencia.map((foto) => caminhoDaFoto(foto.id)),
      fotosDeTroca: true,
      // A lista de materiais que este celular usou. Itens criados depois dela não são exigidos desta blitz.
      catalogoVersao: materiais.versao ?? undefined,
      data,
      processo: processoDaBlitz,
      prefixo: prefixoNormalizado,
      tipoId,
      colaboradores: nomesDaBlitz,
      escopo,
      naoSeAplica: itensDoModo.filter((item) => escolhas[item.id]?.situacao === "na").map((item) => item.id),
      itens: incluiEpc
        ? itensEpc.map((item) => paraEnvio(item)).filter((item): item is NovoItemBlitz => item !== null)
        : [],
      // EPI individual: as respostas do colaborador. A quantidade vai sempre nas situações Troca e Faltante.
      pessoas: incluiEpi
        ? itensEpi.flatMap((item) => {
            const escolha = escolhas[item.id];
            if (escolha?.situacao === "na") return [];
            const situacao = situacaoEpi(escolha?.situacao ?? "faltante");
            return [
              {
                colaborador: pessoaNormalizada,
                itemId: item.id,
                status: situacao,
                ...(situacao === "ok" ? {} : { quantidade: escolha?.quantidade ?? 1 }),
                ...(situacao === "troca" && fotosTroca[item.id] ? { foto: caminhoDaFoto(fotosTroca[item.id].id) } : {}),
              },
            ];
          })
        : [],
    };
    blitz.idCliente = codigoDoEnvio(blitz);

    const relatorioDaBlitz = montarRelatorio(blitz.idCliente);
    relatorio = relatorioDaBlitz;
    envio = { feitas: 0, total: fotosParaEnvio.length };
    enviando = true;
    // Volta ao formulário, com tudo preenchido, para corrigir ou tentar de novo.
    const desistir = (mensagem: string) => {
      relatorio = null;
      envio = null;
      enviando = false;
      mostrarAviso("erro", mensagem, 8000);
    };

    let enviada = true;
    let aviso: AvisoBlitz | null = null;
    try {
      await enviarFotos(fotosParaEnvio, (feitas) => (envio = { feitas, total: fotosParaEnvio.length }));
      aviso = (await apiCampo.registrarBlitz(blitz)).aviso ?? null;
    } catch (falha) {
      if (!envioAdiavel(falha)) {
        desistir(falha instanceof Error ? falha.message : "Não foi possível registrar a blitz.");
        return;
      }
      // Sem sinal: guarda no celular com o mesmo identificador, para não duplicar no reenvio.
      try {
        await fila.guardar({ id: blitz.idCliente, criadaEm: Date.now(), payload: blitz, fotos: fotosParaEnvio });
        enviada = false;
      } catch {
        desistir("Sem conexão, e não foi possível guardar a blitz neste celular.");
        return;
      }
    }

    // As fotos passam para a conclusão antes de o formulário ser limpo, para continuarem valendo na tela e no PDF.
    const usadas = new Set(fotosParaEnvio.map((foto) => foto.id));
    fotosConcluidas = [...fotos, ...Object.values(fotosTroca)].filter((foto) => usadas.has(foto.id));
    fotos = [];
    fotosTroca = {};
    definirConclusao({ relatorio: relatorioDaBlitz, enviada, aviso: null, avisado: false });
    if (enviada) receberAviso(blitz, aviso);
    envio = null;
    enviando = false;
    limparFormulario();
    window.scrollTo({ top: 0 });
    await Promise.all([carregarEquipes(), carregarPendentes()]);
  }

  // As listas de equipes e de colaboradores seguem o que foi feito no painel: o app confere sozinho a cada
  // meio minuto enquanto está aberto e visível, e de novo ao voltar para o app.
  const INTERVALO_LISTAS_MS = 30_000;

  function atualizarListas() {
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    carregarEquipes();
    carregarSugestoes();
    carregarMateriais();
  }

  // Versão nova do app instalada em segundo plano. Recarrega sozinho quando não há blitz em andamento;
  // com blitz em andamento, mostra um aviso e deixa o encarregado terminar antes.
  let versaoNova = $state(false);
  const formularioVazio = $derived(
    prefixo.trim() === "" &&
      encarregado.trim() === "" &&
      pessoa.trim() === "" &&
      colaboradores.every((nome) => nome.trim() === ""),
  );

  $effect(() => {
    if (!versaoNova || !formularioVazio || enviando || relatorio || caixaQuantidade || cameraAberta) return;
    const espera = setTimeout(() => location.reload(), 5000);
    return () => clearTimeout(espera);
  });

  onMount(() => {
    void recuperarRascunho();
    carregarEquipes();
    carregarSugestoes();
    carregarMateriais();
    carregarPendentes();
    enviarPendentes(false);
    enviarPedidosGuardados();

    const intervalo = setInterval(atualizarListas, INTERVALO_LISTAS_MS);
    const aoVoltar = () => atualizarListas();
    document.addEventListener("visibilitychange", aoVoltar);
    const pararAvisoDeVersao = aoTerNovaVersao(() => (versaoNova = true));

    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", aoVoltar);
      pararAvisoDeVersao();
    };
  });
</script>

<svelte:window
  bind:online
  ononline={() => {
    enviarPendentes(false);
    enviarPedidosGuardados();
    carregarEquipes();
    carregarSugestoes();
    carregarMateriais();
  }}
  onkeydown={(evento) => {
    if (evento.key === "Escape" && caixaQuantidade) caixaQuantidade = null;
  }}
/>

<header class="topo-campo">
  <div class="marca">
    <img class="simbolo" src="/icons/cgb.png" width="396" height="596" alt="CGB" />
    <span class="marca-sigla">PAES</span>
    <span class="marca-nome">Programa de Acompanhamento de Equipamento de Segurança</span>
  </div>
  {#if !online}
    <span class="chip chip-atencao">Sem conexão</span>
  {/if}
</header>

{#if versaoNova && !formularioVazio}
  <div class="aviso-versao" role="status">
    <span>Há uma versão nova do PAES. Termine a blitz em andamento e atualize.</span>
    <button type="button" class="botao-secundario" onclick={() => location.reload()}>Atualizar agora</button>
  </div>
{/if}

{#snippet iconeSituacao(valor: Situacao)}
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if valor === "ok"}
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    {:else if valor === "nao_ok"}
      <path d="M7 7h11l-3-3M17 17H6l3 3" />
    {:else if valor === "na"}
      <circle cx="12" cy="12" r="8" />
      <path d="m6.5 17.5 11-11" />
    {:else}
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 12h7" />
    {/if}
  </svg>
{/snippet}

{#snippet iconeCamera()}
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.2-2h5.6L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
    <circle cx="12" cy="13" r="3.2" />
  </svg>
{/snippet}

<main class="campo">
  {#if pendentes.length > 0}
    <section class="painel pendentes" aria-label="Blitz aguardando envio">
      <div class="cabecalho-painel">
        <div>
          <h2>Aguardando envio ({pendentes.length})</h2>
          <p>Guardadas neste celular. Serão enviadas quando houver conexão.</p>
        </div>
        <button
          type="button"
          class="botao-secundario"
          disabled={enviandoFila || !online}
          onclick={() => enviarPendentes(true)}
        >
          {enviandoFila ? "Enviando..." : "Enviar agora"}
        </button>
      </div>
      <ul class="lista-pendentes">
        {#each pendentes as item (item.id)}
          <li class="etiqueta pendente">
            <div class="pendente-topo">
              <strong class="codigo">{item.payload.prefixo}</strong>
              <span class="texto-suave">{nomeTipo(item.payload.tipoId)} · {formatarData(item.payload.data)}</span>
            </div>
            {#if item.payload.inspetor}
              <p class="texto-suave pendente-detalhe">
                Inspetor {item.payload.inspetor} · {item.fotos?.length ?? 0}
                {(item.fotos?.length ?? 0) === 1 ? "foto" : "fotos"}
              </p>
            {/if}
            {#if item.erro}
              <p class="mensagem mensagem-erro">Não enviada: {item.erro}</p>
            {/if}
            <button type="button" class="botao-perigo" onclick={() => descartar(item.id)}>Descartar</button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if avisosPendentes.length > 0}
    <section class="painel pendentes" aria-label="Avisos por enviar">
      <div class="cabecalho-painel">
        <div>
          <h2>Avisos por enviar ({avisosPendentes.length})</h2>
          <p>Pendências que o responsável ainda não recebeu no WhatsApp.</p>
        </div>
      </div>
      <ul class="lista-pendentes">
        {#each avisosPendentes as item (item.id)}
          <li class="etiqueta pendente">
            <div class="pendente-topo">
              <strong class="codigo">{item.prefixo}</strong>
              <span class="texto-suave">
                {item.aviso.itens} {item.aviso.itens === 1 ? "item" : "itens"} · {formatarData(item.data)}
              </span>
            </div>
            <p class="texto-suave pendente-detalhe">{item.nomes.join(", ")}</p>
            <div class="aviso-acoes">
              <a
                class="botao"
                href={linkWhatsapp(item.aviso)}
                target="_blank"
                rel="noopener noreferrer"
                onclick={() => setTimeout(() => (avisosPendentes = removerAviso(item.id)), 400)}
              >
                Avisar {item.aviso.responsavel ?? "no WhatsApp"}
              </a>
              <button type="button" class="botao-secundario" onclick={() => dispensarAviso(item)}>Dispensar</button>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if modo === null}
    <section class="escolha-modo" aria-labelledby="titulo-modo">
      <header class="escolha-cabecalho">
        <h2 id="titulo-modo">O que você vai verificar?</h2>
        <p>Cada blitz cobre um só tipo. Para fazer os dois, registre uma depois da outra.</p>
      </header>
      <div class="opcoes-modo">
        <button type="button" class="opcao-modo" onclick={() => escolherModo("epi")}>
          <span class="opcao-icone" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M7 20a9 9 0 0 1 18 0" />
              <path d="M12 12v8M20 12v8" />
              <rect x="4" y="20" width="24" height="3.5" rx="1.75" />
            </svg>
          </span>
          <span class="opcao-texto">
            <strong class="opcao-titulo">EPI</strong>
            <span class="opcao-nome">Equipamento de proteção individual</span>
            <span class="opcao-detalhe">Um colaborador por vez. Informe a equipe e o nome da pessoa.</span>
          </span>
          <svg class="opcao-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <button type="button" class="opcao-modo" onclick={() => escolherModo("epc")}>
          <span class="opcao-icone" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 6h4l5 18H9z" />
              <path d="M12.1 13h7.8M10.5 18.5h11" />
              <rect x="6" y="24" width="20" height="3.5" rx="1.75" />
            </svg>
          </span>
          <span class="opcao-texto">
            <strong class="opcao-titulo">EPC</strong>
            <span class="opcao-nome">Equipamento de proteção coletiva</span>
            <span class="opcao-detalhe">Os materiais da equipe e o nome dos membros.</span>
          </span>
          <svg class="opcao-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </section>
  {:else}
  <form
    class="formulario"
    novalidate
    onsubmit={(evento) => {
      evento.preventDefault();
      registrar();
    }}
  >
    <header class="form-topo">
      <button type="button" class="voltar" onclick={voltarParaEscolha}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m15 6-6 6 6 6" />
        </svg>
        Trocar
      </button>
      <h2>Blitz de {modo === "epi" ? "EPI" : "EPC"}</h2>
      <p>
        {#if modo === "epi"}
          Um colaborador por vez: confira os EPIs dele e marque a situação de cada um.
        {:else}
          Confira cada material exigido para a equipe e marque a situação de todos.
        {/if}
      </p>
    </header>

    <section class="bloco" aria-labelledby="titulo-equipe">
      <h3 id="titulo-equipe">Equipe</h3>

      <label class="rotulo">
        Data
        <input type="date" bind:value={data} required />
      </label>

      <div class="rotulo">
        <span>Prefixo da equipe</span>
        <BuscaEquipe id="prefixo-campo" bind:valor={prefixo} {equipes} {nomeTipo} />
      </div>

      <label class="rotulo">
        Tipo de equipe
        <select
          value={tipoId ?? ""}
          onchange={(evento) => (tipoEscolhido = evento.currentTarget.value)}
          disabled={Boolean(equipeCadastrada?.tipoId)}
          required
        >
          <option value="" disabled>Selecione o tipo</option>
          {#each materiais.tipos as tipo (tipo.id)}
            <option value={tipo.id}>{tipo.nome}</option>
          {/each}
        </select>
      </label>
      {#if equipeCadastrada?.tipoId}
        <p class="nota">Equipe cadastrada como <strong>{nomeTipo(tipoId)}</strong>. O tipo vem do cadastro.</p>
      {:else if prefixoNormalizado && tipoId}
        <p class="nota">Equipe nova: o tipo escolhido vai para o cadastro com esta blitz.</p>
      {/if}

      {#if prefixoNormalizado}
        <label class="rotulo">
          Processo
          <select
            value={processoDaBlitz ?? ""}
            onchange={(evento) => (processoEscolhido = evento.currentTarget.value)}
            disabled={Boolean(equipeCadastrada?.processo)}
            required
          >
            <option value="" disabled>Selecione o processo</option>
            {#each PROCESSOS as nome (nome)}
              <option value={nome}>{nome}</option>
            {/each}
          </select>
        </label>
      {/if}
    </section>

    <section class="bloco" aria-labelledby="titulo-pessoas">
      {#if modo === "epi"}
        <!-- EPI individual: uma pessoa por blitz; a equipe fica para a próxima -->
        <h3 id="titulo-pessoas">Colaborador</h3>
        <div class="linha-colaborador">
          <BuscaColaborador id="colaborador-epi" rotulo="Nome do colaborador" {sugestoes} bind:valor={pessoa} />
          {#if pessoaValida && !sugestoes.includes(pessoaNormalizada)}
            <div class="acoes-colaborador">
              <button
                type="button"
                class="botao-secundario"
                disabled={solicitando}
                onclick={() => solicitarCadastro(pessoaNormalizada)}
              >
                Solicitar cadastro
              </button>
            </div>
          {/if}
        </div>
        <p class="nota">
          Cada colaborador é uma blitz. Depois de registrar, a equipe continua preenchida para o próximo.
        </p>
      {:else if porEncarregado}
        <!-- GOMAN, EPC: o encarregado no lugar da lista de colaboradores -->
        <h3 id="titulo-pessoas">Encarregado da equipe</h3>
        <div class="linha-colaborador">
          <BuscaColaborador id="encarregado" rotulo="Nome do encarregado" {sugestoes} bind:valor={encarregado} />
          {#if encarregadoValido && !sugestoes.includes(encarregadoNormalizado)}
            <div class="acoes-colaborador">
              <button
                type="button"
                class="botao-secundario"
                disabled={solicitando}
                onclick={() => solicitarCadastro(encarregadoNormalizado)}
              >
                Solicitar cadastro
              </button>
            </div>
          {/if}
        </div>
        <p class="nota">Checklist de EPC na GOMAN: informe o encarregado da equipe.</p>
      {:else}
        <h3 id="titulo-pessoas">Colaboradores da equipe</h3>
        {#each colaboradores as _nome, indice (indice)}
          <div class="linha-colaborador">
            <BuscaColaborador
              id={`colaborador-${indice}`}
              rotulo={`Colaborador ${indice + 1}`}
              {sugestoes}
              bind:valor={colaboradores[indice]}
            />
            {#if colaboradores[indice]?.trim().length >= 3 && !sugestoes.includes(colaboradores[indice].trim()) || colaboradores.length > 1}
              <div class="acoes-colaborador">
                {#if colaboradores[indice]?.trim().length >= 3 && !sugestoes.includes(colaboradores[indice].trim())}
                  <button
                    type="button"
                    class="botao-secundario"
                    disabled={solicitando}
                    onclick={() => solicitarCadastro(colaboradores[indice].trim())}
                  >
                    Solicitar cadastro
                  </button>
                {/if}
                {#if colaboradores.length > 1}
                  <button
                    type="button"
                    class="botao-perigo"
                    onclick={() => (colaboradores = colaboradores.filter((_item, posicao) => posicao !== indice))}
                  >
                    Remover
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
        {#if colaboradores.length < LIMITE_COLABORADORES}
          <button type="button" class="botao-secundario" onclick={() => (colaboradores = [...colaboradores, ""])}>
            Adicionar colaborador
          </button>
        {/if}
      {/if}
    </section>

    {#if tipoId}
      <section class="checklist-bloco" aria-labelledby="titulo-checklist">
        <div class="checklist-cabecalho">
          <h3 id="titulo-checklist">Checklist de {modo === "epi" ? "EPI" : "EPC"}</h3>
          <span class="codigo contagem">{respondidos}/{itensDoModo.length}</span>
        </div>
        <div
          class="progresso-barra"
          role="progressbar"
          aria-label="Itens respondidos"
          aria-valuemin="0"
          aria-valuemax={itensDoModo.length}
          aria-valuenow={respondidos}
        >
          <span class="progresso-preenchido" style:width={`${percentual}%`}></span>
        </div>
        <div class="checklist-acoes">
          <button type="button" class="botao-secundario" onclick={marcarRestantesOk} disabled={faltam === 0}>
            Marcar restantes como OK
          </button>
          <details class="legenda-situacoes">
            <summary>O que significa cada situação?</summary>
            <dl>
              <dt>OK</dt>
              <dd>a quantidade exigida está na equipe, sem defeito.</dd>
              <dt>Faltante</dt>
              <dd>a unidade não está na equipe.</dd>
              <dt>Troca</dt>
              <dd>a unidade está na equipe, mas danificada e precisa ser trocada.</dd>
            </dl>
          </details>
        </div>

        {#if antesDaMarcacao}
          <p class="desfazer" role="status">
            Itens marcados como OK.
            <button type="button" class="botao-secundario" onclick={desfazerMarcacao}>Desfazer</button>
          </p>
        {/if}

        <ol class="checklist">
          {#each itensDoModo as item (item.id)}
            {@const escolha = escolhas[item.id]}
            {@const exigida = exigidaDe(item)}
            <li class="item-campo" data-estado={escolha?.situacao}>
              <div class="item-topo">
                <span class="numero codigo">{String(itensDoModo.indexOf(item) + 1).padStart(2, "0")}</span>
                <div class="item-texto">
                  <span class="item-descricao">{item.descricao}</span>
                  <span class="item-meta">
                    Exigidos{modo === "epi" ? " por colaborador" : ""}: <strong class="codigo">{exigida}</strong>
                  </span>
                </div>
              </div>

              <div class="segmentos" class:quatro={opcoes.length === 4} role="group" aria-label={`Situação de ${item.descricao}`}>
                {#each opcoes as opcao (opcao.valor)}
                  <button
                    type="button"
                    class="segmento"
                    data-situacao={opcao.valor}
                    class:ativo={escolha?.situacao === opcao.valor}
                    aria-pressed={escolha?.situacao === opcao.valor}
                    onclick={() => escolher(item, opcao.valor)}
                  >
                    {@render iconeSituacao(opcao.valor)}
                    {#if opcao.valor === "na"}<abbr title="Não se aplica">{opcao.rotulo}</abbr>{:else}{opcao.rotulo}{/if}
                  </button>
                {/each}
              </div>

              {#if (escolha?.situacao === "nao_ok" || escolha?.situacao === "faltante") && exigida > 1}
                <p class="quantidade-resumo">
                  {escolha.situacao === "faltante" ? "Faltam" : "Com troca"}:
                  <strong class="codigo">{escolha.quantidade}</strong> de {exigida}
                  <span class="texto-suave">· toque em {escolha.situacao === "faltante" ? "Faltante" : "Troca"} para alterar</span>
                </p>
              {/if}

              {#if escolha?.situacao === "nao_ok"}
                {@const foto = fotosTroca[item.id]}
                <div class="foto-troca">
                  {#if foto}
                    <img src={foto.url} alt={`Foto de ${item.descricao}`} />
                    <div class="foto-troca-texto">
                      <span>Foto do item a trocar</span>
                      <div class="foto-troca-acoes">
                        <button type="button" class="botao-secundario" disabled={processandoFoto} onclick={() => pedirFoto(item.id)}>
                          {processandoFoto && alvoFoto === item.id ? "Preparando..." : "Refazer"}
                        </button>
                        <button type="button" class="botao-perigo" onclick={() => removerFotoTroca(item.id)}>Remover</button>
                      </div>
                    </div>
                  {:else}
                    <button type="button" class="foto-troca-nova" disabled={processandoFoto} onclick={() => pedirFoto(item.id)}>
                      {@render iconeCamera()}
                      <span>
                        {processandoFoto && alvoFoto === item.id ? "Preparando foto..." : "Foto do item a trocar"}
                        <small>Obrigatória</small>
                      </span>
                    </button>
                  {/if}
                  {#if erroFoto?.alvo === item.id}
                    <p class="mensagem mensagem-erro" role="alert">{erroFoto.mensagem}</p>
                  {/if}
                </div>
              {/if}

              {#if (escolha?.situacao === "nao_ok" || escolha?.situacao === "faltante") && item.grupo === "EPC"}
                <input
                  class="observacao"
                  bind:value={escolhas[item.id].observacao}
                  placeholder="Observação (opcional)"
                  aria-label={`Observação sobre ${item.descricao}`}
                  maxlength="500"
                />
              {/if}
            </li>
          {:else}
            <li class="texto-suave">
              Nenhum {modo === "epi" ? "EPI" : "EPC"} exigido para este tipo de equipe.
            </li>
          {/each}
        </ol>
      </section>
    {:else}
      <p class="nota">Escolha a equipe, ou o tipo da equipe nova, para ver os materiais exigidos.</p>
    {/if}

    <section class="bloco evidencia" aria-labelledby="evidencia-titulo">
      <h3 id="evidencia-titulo">Evidência da inspeção</h3>
      <label class="rotulo">
        Inspetor
        <input
          type="text"
          bind:value={inspetor}
          maxlength={INSPETOR_MAXIMO}
          autocomplete="name"
          placeholder="Nome de quem faz a inspeção"
          required
        />
      </label>
      <p class="texto-suave">
        Ao terminar, tire de {FOTOS_MINIMO} a {FOTOS_MAXIMO} fotos {modo === "epi" ? "do colaborador e dos EPIs" : "da equipe e dos materiais"}.
      </p>
      <div class="fotos">
        {#each fotos as foto, posicao (foto.id)}
          <div class="foto">
            <img src={foto.url} alt={`Foto ${posicao + 1} da inspeção`} />
            <button
              type="button"
              class="foto-remover"
              aria-label={`Remover foto ${posicao + 1}`}
              onclick={() => removerFoto(foto.id)}
            >
              Remover
            </button>
          </div>
        {/each}
        {#if fotos.length < FOTOS_MAXIMO}
          <button type="button" class="foto-nova" disabled={processandoFoto} onclick={() => pedirFoto("evidencia")}>
            {@render iconeCamera()}
            <span>{processandoFoto && alvoFoto === "evidencia" ? "Preparando..." : fotos.length === 0 ? "Tirar foto" : "Outra foto"}</span>
          </button>
        {/if}
      </div>
      {#if erroFoto?.alvo === "evidencia"}
        <p class="mensagem mensagem-erro" role="alert">{erroFoto.mensagem}</p>
      {/if}
    </section>

    <div class="barra-envio" aria-live="polite">
      <span class="falta" class:pronto={faltando.length === 0}>{resumoFalta}</span>
      <button class="botao" type="submit" disabled={!podeEnviar || enviando}>
        {enviando ? "Registrando..." : online ? "Registrar blitz" : "Guardar no celular"}
      </button>
    </div>
  </form>
  {/if}
</main>

{#if caixaQuantidade}
  {@const exigida = exigidaDe(caixaQuantidade.item)}
  <div class="caixa-fundo" role="presentation" onclick={() => (caixaQuantidade = null)}></div>
  <div
    class="caixa-epi"
    role="dialog"
    aria-modal="true"
    aria-labelledby="caixa-quantidade-titulo"
    tabindex="-1"
    onkeydown={(evento) => {
      if (evento.key === "Escape") caixaQuantidade = null;
    }}
  >
    <h3 id="caixa-quantidade-titulo">
      {caixaQuantidade.situacao === "faltante" ? "Quantos faltam" : "Quantos com troca"}:
      {caixaQuantidade.item.descricao}?
    </h3>
    <p class="texto-suave">Exigidos{modo === "epi" ? " por colaborador" : ""}: {exigida}.</p>
    <div class="stepper" role="group" aria-label="Quantidade">
      <button type="button" onclick={() => ajustarQuantidade(-1)} disabled={caixaQuantidade.quantidade <= 1} aria-label="Diminuir quantidade">−</button>
      <span class="quantidade-valor codigo" aria-live="polite">{caixaQuantidade.quantidade}</span>
      <button type="button" onclick={() => ajustarQuantidade(1)} disabled={caixaQuantidade.quantidade >= exigida} aria-label="Aumentar quantidade">+</button>
    </div>
    <div class="caixa-acoes">
      <button type="button" class="botao-secundario" onclick={() => (caixaQuantidade = null)}>Cancelar</button>
      <button type="button" class="botao" onclick={confirmarQuantidade}>Confirmar</button>
    </div>
  </div>
{/if}

<input type="file" accept="image/*" capture="environment" hidden bind:this={entradaFoto} onchange={aoEscolherArquivo} />

{#if cameraAberta && alvoFoto !== null}
  <Camera
    titulo={alvoFoto === "evidencia" ? "Foto da inspeção" : `Para troca: ${itens.find((item) => item.id === alvoFoto)?.descricao ?? "item"}`}
    usar={receberFoto}
    usarDoCelular={usarCameraDoCelular}
    fechar={() => (cameraAberta = false)}
  />
{/if}

{#if relatorio}
  <TelaEnvio
    {relatorio}
    {envio}
    {conclusao}
    {miniaturas}
    lerFoto={lerFotoConcluida}
    {aoAvisar}
    fechar={fecharConclusao}
  />
{/if}

<Avisos />

<style>
  .aviso-acoes {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .aviso-acoes > * {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    text-decoration: none;
  }

  /* Evidência: o inspetor (só no EPC) e as fotos, em quadrados; o último quadrado é o botão de tirar mais uma */
  .evidencia p {
    margin: 0;
  }

  .fotos {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: 10px;
  }

  .foto {
    display: grid;
    gap: 6px;
  }

  .foto img {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    background: var(--superficie);
  }

  .foto-remover {
    min-height: 40px;
    background: transparent;
    border: 1px solid var(--borda-forte);
    border-radius: var(--raio);
    color: var(--tinta-suave);
    font: inherit;
    cursor: pointer;
  }

  .foto-nova {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    aspect-ratio: 1;
    min-height: 7.5rem;
    background: var(--superficie);
    border: 1.5px dashed var(--borda-forte);
    border-radius: var(--raio);
    color: var(--tinta-suave);
    font-family: var(--fonte-titulo);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
    transition: border-color 160ms ease, color 160ms ease, background-color 160ms ease;
  }

  .foto-nova svg {
    width: 30px;
    height: 30px;
  }

  @media (hover: hover) {
    .foto-nova:hover {
      border-color: var(--primaria-texto);
      color: var(--primaria-texto);
      background: var(--primaria-suave);
    }
  }

  .pendente-detalhe {
    margin: 0;
  }

  /* Primeira tela da blitz: EPI ou EPC. Duas linhas grandes, cada uma um botão, direto sobre o fundo (sem painel em volta). */
  .escolha-modo {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding-top: 8px;
  }

  .escolha-cabecalho h2 {
    margin: 0 0 8px;
    font-size: 2rem;
    line-height: 1.05;
    text-wrap: balance;
  }

  .escolha-cabecalho p {
    margin: 0;
    max-width: 42ch;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  .opcoes-modo {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .opcao-modo {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    min-height: 112px;
    padding: 16px 14px 16px 16px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: var(--sombra);
    color: var(--tinta);
    text-align: left;
    cursor: pointer;
    transition:
      transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
      border-color 180ms ease,
      background-color 180ms ease,
      box-shadow 180ms ease;
  }

  .opcao-modo:active {
    transform: scale(0.985);
    background: var(--primaria-suave);
    border-color: var(--primaria-texto);
  }

  .opcao-modo:focus-visible {
    outline: 2px solid var(--primaria-texto);
    outline-offset: 3px;
  }

  @media (hover: hover) {
    .opcao-modo:hover {
      transform: translateY(-2px);
      border-color: var(--primaria-texto);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.28);
    }

    .opcao-modo:hover .opcao-seta {
      transform: translateX(3px);
      color: var(--primaria-texto);
    }
  }

  .opcao-icone {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    background: var(--primaria-suave);
    border-radius: var(--raio);
    color: var(--primaria-texto);
  }

  .opcao-icone svg {
    width: 34px;
    height: 34px;
  }

  .opcao-texto {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .opcao-titulo {
    font-family: var(--fonte-titulo);
    font-size: 2.1rem;
    line-height: 1;
    letter-spacing: 0.05em;
  }

  .opcao-nome {
    margin-top: 2px;
    font-family: var(--fonte-titulo);
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--primaria-texto);
  }

  .opcao-detalhe {
    margin-top: 6px;
    font-size: 0.95rem;
    line-height: 1.4;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  .opcao-seta {
    width: 24px;
    height: 24px;
    color: var(--tinta-suave);
    transition:
      transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
      color 180ms ease;
  }

  @media (prefers-reduced-motion: reduce) {
    .opcao-modo,
    .opcao-seta {
      transition: none;
    }

    .opcao-modo:hover,
    .opcao-modo:active {
      transform: none;
    }
  }

  .quantidade-resumo {
    margin: 0;
    font-size: 0.95rem;
  }

  /* Contador dentro do modal de quantidade */
  .caixa-epi .stepper {
    margin: 12px 0;
    max-width: none;
  }

  .aviso-versao {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 10px 16px;
    background: var(--superficie-elevada);
    border-bottom: 1px solid var(--borda-forte);
    font-size: 0.92rem;
  }

  .aviso-versao button {
    min-height: 44px;
  }

  .topo-campo {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: var(--altura-topo);
    padding: 0 16px;
    background: var(--topo-fundo);
    color: var(--topo-texto);
  }

  /* Sigla e nome por extenso lado a lado, com um fio separando; o nome quebra em linhas equilibradas */
  .marca {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .marca-sigla {
    font-family: var(--fonte-titulo);
    font-weight: 700;
    font-size: 1.5rem;
    line-height: 1;
    letter-spacing: 0.05em;
  }

  .marca-nome {
    min-width: 0;
    padding-left: 12px;
    border-left: 1px solid var(--topo-borda);
    font-size: 0.64rem;
    font-weight: 500;
    line-height: 1.35;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-wrap: balance;
    color: var(--topo-suave);
  }

  .campo {
    max-width: 640px;
    margin: 0 auto;
    padding: 16px 12px calc(120px + env(safe-area-inset-bottom));
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .pendentes {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* Nome ocupa a largura toda; as ações ficam numa linha abaixo, sem apertar o campo no celular */
  .linha-colaborador {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .linha-colaborador :global(.busca-colaborador) {
    flex: 1 1 100%;
    min-width: 0;
  }

  .acoes-colaborador {
    display: flex;
    flex: 1 1 100%;
    gap: 8px;
  }

  .acoes-colaborador > button {
    min-height: 44px;
  }

  .acoes-colaborador > button:first-child:not(:last-child) {
    flex: 1 1 0;
  }

  .acoes-colaborador > button:last-child {
    margin-left: auto;
  }

  .checklist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  /* ---------- Formulário da blitz ---------- */

  .formulario {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .form-topo {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  .form-topo h2 {
    margin: 6px 0 0;
    font-size: 2rem;
    line-height: 1.05;
  }

  .form-topo p {
    max-width: 46ch;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  .voltar {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 40px;
    margin-left: -8px;
    padding: 0 10px 0 6px;
    background: transparent;
    border: 0;
    border-radius: var(--raio);
    color: var(--tinta-suave);
    font-weight: 500;
    transition: color 160ms ease, background-color 160ms ease;
  }

  .voltar:hover {
    color: var(--tinta);
    background: var(--superficie-elevada);
  }

  .voltar svg {
    width: 20px;
    height: 20px;
  }

  /* Grupo de campos: uma superfície com o título do grupo */
  .bloco {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: var(--sombra);
  }

  .bloco h3,
  .checklist-cabecalho h3 {
    margin: 0;
    font-family: var(--fonte-titulo);
    font-size: 1.25rem;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .formulario :global(input:not([type="file"]):not([type="checkbox"]):not([type="radio"])),
  .formulario :global(select) {
    min-height: 48px;
    padding: 10px 14px;
    background: var(--superficie);
  }

  .nota {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.45;
    color: var(--tinta-suave);
    text-wrap: pretty;
  }

  /* ---------- Checklist ---------- */

  .checklist-bloco {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .checklist-cabecalho {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .contagem {
    font-size: 1.05rem;
    color: var(--tinta-suave);
  }

  .progresso-barra {
    height: 6px;
    overflow: hidden;
    background: var(--borda);
    border-radius: 3px;
  }

  .progresso-preenchido {
    display: block;
    height: 100%;
    background: var(--primaria);
    border-radius: 3px;
    transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .checklist-acoes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 16px;
  }

  .checklist-acoes .legenda-situacoes {
    margin: 0;
  }

  .item-campo {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    transition: border-color 180ms ease, background-color 180ms ease;
  }

  .item-campo[data-estado="ok"] {
    border-color: var(--ok);
  }

  .item-campo[data-estado="nao_ok"] {
    border-color: var(--atencao);
  }

  .item-campo[data-estado="faltante"] {
    border-color: var(--falta);
  }

  /* Foto obrigatória do item em Troca: uma linha com o botão de tirar a foto, ou a miniatura com refazer e remover */
  .foto-troca {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }

  .foto-troca > img {
    flex: none;
    width: 72px;
    height: 72px;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .foto-troca-texto {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    font-weight: 500;
  }

  .foto-troca-acoes {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .foto-troca-nova {
    display: flex;
    flex: 1 1 100%;
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 8px 14px;
    background: var(--superficie);
    border: 1.5px dashed var(--atencao);
    border-radius: var(--raio);
    color: var(--tinta);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  .foto-troca-nova svg {
    flex: none;
    width: 26px;
    height: 26px;
    color: var(--atencao-texto);
  }

  .foto-troca-nova small {
    display: block;
    font-weight: 400;
    color: var(--tinta-suave);
  }

  @media (hover: hover) {
    .foto-troca-nova:hover {
      background: var(--atencao-suave);
    }
  }

  .item-descricao {
    font-weight: 600;
    font-size: 1.02rem;
    line-height: 1.3;
  }

  /* As situações num controle só: a ativa ganha a cor do estado (verde, âmbar, vermelho; N/A é neutro) */
  .segmentos {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow: hidden;
    background: var(--superficie);
    border: 1px solid var(--borda-forte);
    border-radius: var(--raio);
  }

  /* Com N/A são quatro: cada um na medida do próprio nome, para caber no celular pequeno */
  .segmentos.quatro {
    grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.1fr) minmax(0, 1.4fr) minmax(0, 0.9fr);
  }

  .segmentos.quatro .segmento {
    gap: 4px;
    padding: 0 3px;
    letter-spacing: 0.02em;
  }

  .segmento abbr {
    text-decoration: none;
  }

  .segmento {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 48px;
    padding: 0 6px;
    background: transparent;
    border: 0;
    border-radius: 0;
    color: var(--tinta-suave);
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 1rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    transition: background-color 160ms ease, color 160ms ease;
  }

  .segmento + .segmento {
    border-left: 1px solid var(--borda);
  }

  .segmento svg {
    flex: none;
    width: 18px;
    height: 18px;
  }

  @media (hover: hover) {
    .segmento:not(.ativo):hover {
      background: var(--fundo);
      color: var(--tinta);
    }
  }

  .segmento:focus-visible {
    outline-offset: -3px;
  }

  .segmento[data-situacao="ok"].ativo {
    background: var(--ok);
    color: var(--ok-tinta);
  }

  .segmento[data-situacao="nao_ok"].ativo {
    background: var(--atencao);
    color: var(--atencao-tinta);
  }

  .segmento[data-situacao="faltante"].ativo {
    background: var(--falta);
    color: var(--falta-tinta);
  }

  .segmento[data-situacao="na"].ativo {
    background: var(--tinta-suave);
    color: var(--superficie-elevada);
  }

  /* Tela muito estreita: sem os ícones, os quatro nomes cabem inteiros */
  @media (max-width: 350px) {
    .segmentos.quatro .segmento svg {
      display: none;
    }
  }

  .item-topo {
    display: flex;
    gap: 10px;
    align-items: flex-start;
  }

  .numero {
    padding-top: 2px;
    color: var(--tinta-suave);
  }

  .item-texto {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .item-meta {
    font-size: 0.88rem;
    color: var(--tinta-suave);
  }

  .stepper {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) 52px;
    align-items: stretch;
    max-width: 260px;
  }

  .stepper button {
    min-height: 44px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda-forte);
    color: var(--tinta);
    font-size: 1.2rem;
  }

  .stepper button:disabled {
    opacity: 0.35;
  }

  .quantidade-valor {
    display: grid;
    place-items: center;
    font-weight: 500;
    border-top: 1px solid var(--borda);
    border-bottom: 1px solid var(--borda);
  }

  .observacao {
    width: 100%;
  }

  .barra-envio > button {
    flex: none;
  }

  .barra-envio {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px calc(14px + env(safe-area-inset-bottom));
    margin: 0 -12px;
    background: var(--envio-fundo);
    color: var(--envio-texto);
    border-top: 1px solid var(--borda);
  }

  .lista-pendentes {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .pendente {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .pendente-topo {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
  }

  .falta {
    flex: 1 1 10rem;
    min-width: 0;
    font-size: 0.92rem;
    color: var(--envio-suave);
  }

  .falta.pronto {
    color: var(--envio-texto);
    font-family: var(--fonte-titulo);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .desfazer {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin: 0;
    padding: 10px 14px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio-etiqueta);
    color: var(--tinta-suave);
  }

  @media (min-width: 641px) {
    .campo {
      padding-top: 24px;
    }
  }
</style>
