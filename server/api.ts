import { randomInt } from "node:crypto";
import * as XLSX from "xlsx";
import {
  alertaDePrioridade,
  DIAS_PENDENCIA_ANTIGA,
  ESCOPOS,
  GRUPOS_EQUIPE,
  FOTO_TAMANHO_MAXIMO,
  FOTOS_MAXIMO,
  FOTOS_MINIMO,
  INSPETOR_MAXIMO,
  INSPETOR_MINIMO,
  PROCESSOS,
  type EscopoBlitz,
} from "../src/lib/compartilhado";
import { normalizarTexto } from "../src/lib/format";
import type {
  BlitzResumo,
  CampoEmLote,
  Dashboard,
  Equipe,
  FotoBlitz,
  Item,
  ItemBlitz,
  ItemVerificado,
  ItemCatalogo,
  MaterialEmFalta,
  NovaBlitz,
  ListaPendencias,
  ImportacaoBaixas,
  Pendencia,
  PessoaItem,
  PessoaPendente,
  SituacaoAtual,
  RankingEquipe,
  SituacaoEpi,
  StatusItem,
  UsuarioGerenciado,
} from "../src/lib/tipos";
import {
  cabecalhoCookie,
  criarSessao,
  encerrarSessao,
  encerrarSessoesDoUsuario,
  limparFalhasLogin,
  loginBloqueado,
  lerTokenDoCookie,
  registrarFalhaLogin,
  usuarioDaSessao,
  verificarCredenciais,
  type UsuarioSessao,
} from "./auth";
import { db, lerTodas } from "./db";
import { ErroValidacao } from "./erros";
import { repeticoes, semRepetidas } from "./pendencias";
import { casarBaixas, lerPlanilhaBaixas, reconhecedor } from "./baixas";
import {
  atualizarItem,
  catalogoParaCampo,
  criarItem,
  obterCatalogo,
  removerItem,
  restaurarItem,
  TIPOS,
  validarDadosItem,
  type Catalogo,
} from "./catalogo";

import { montarAviso } from "./aviso";
import { listarContatos, salvarContato } from "./contatos";
import {
  andarPedidos,
  atualizarItemEstoque,
  criarItemEstoque,
  gravarMinimos,
  importarConsumo,
  importarSaldo,
  obterEstoque,
  registrarPedido,
} from "./estoque";

export { ErroValidacao };

const tiposValidos = new Set(TIPOS.map((tipo) => tipo.id));

function resposta(dados: unknown, status = 200): Response {
  return Response.json(dados, { status });
}

function semConteudo(): Response {
  return new Response(null, { status: 204 });
}

// Itens do tipo (quantidade maior que zero), inclusive os removidos: uma blitz montada antes da remoção ainda os traz.
function itensDoTipo(catalogo: Catalogo, tipoId: string): ItemCatalogo[] {
  return catalogo.itens.filter((item) => (item.quantidades[tipoId] ?? 0) > 0);
}

function mesAtual(): string {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
}

function lerMes(url: URL): string {
  const mes = url.searchParams.get("mes") ?? mesAtual();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    throw new ErroValidacao("Mês inválido. Use o formato AAAA-MM.");
  }
  return mes;
}

// ?mes=AAAA-MM, ou ?mes=todos para todas as datas (nulo).
function lerPeriodo(url: URL): string | null {
  return url.searchParams.get("mes") === "todos" ? null : lerMes(url);
}

// Primeiro dia do mês e primeiro dia do mês seguinte: o intervalo é [inicio, fim).
function intervaloDoMes(mes: string): { inicio: string; fim: string } {
  const [ano, numero] = mes.split("-").map(Number);
  const proximoAno = numero === 12 ? ano + 1 : ano;
  const proximoMes = numero === 12 ? 1 : numero + 1;
  return {
    inicio: `${ano}-${String(numero).padStart(2, "0")}-01`,
    fim: `${proximoAno}-${String(proximoMes).padStart(2, "0")}-01`,
  };
}

function normalizarPrefixo(valor: unknown): string {
  const prefixo = typeof valor === "string" ? valor.trim().toUpperCase() : "";
  if (!prefixo || prefixo.length > 20) {
    throw new ErroValidacao("Informe o prefixo da equipe (até 20 caracteres).");
  }
  return prefixo;
}

function validarTipo(tipoId: unknown): string {
  if (typeof tipoId !== "string" || !tiposValidos.has(tipoId)) {
    throw new ErroValidacao("Tipo de equipe inválido.");
  }
  return tipoId;
}

async function lerJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ErroValidacao("Corpo da requisição inválido.");
  }
}

// ---------- Equipes ----------

const COLUNAS_EQUIPE_BASE =
  "prefixo, nome, responsavel, supervisor, coordenador, gerencia, base, processo, grupo, status, tipo_id";

// A coluna prefixo_antigo vem da migração 20261223120000_equipes_prefixo_antigo.sql. Enquanto ela não rodou, o cadastro
// continua funcionando sem ela: a leitura e a gravação tentam com a coluna e, se o banco não a tem, repetem sem.
// Depois de uma falha a coluna só é tentada de novo após alguns segundos, para a migração passar a valer sem reiniciar.
const ESPERA_SEM_COLUNA_ANTIGO_MS = 30_000;
const MENSAGEM_SEM_PREFIXO_ANTIGO =
  "A Equipe GPM (prefixo antigo) ainda não está ativo no banco. Rode a migração 20261223120000_equipes_prefixo_antigo.sql no Supabase.";
let semColunaAntigoAte = 0;
const usarColunaAntigo = () => Date.now() >= semColunaAntigoAte;
const colunasEquipe = (comAntigo: boolean) => (comAntigo ? `${COLUNAS_EQUIPE_BASE}, prefixo_antigo` : COLUNAS_EQUIPE_BASE);

function semAntigoNoBanco(erro: { code?: string } | null): boolean {
  if (!colunaAusente(erro)) return false;
  semColunaAntigoAte = Date.now() + ESPERA_SEM_COLUNA_ANTIGO_MS;
  return true;
}

function retirarAntigo<T extends { prefixo_antigo?: string | null }>(dados: T): Omit<T, "prefixo_antigo"> {
  const { prefixo_antigo: _antigo, ...resto } = dados;
  return resto;
}

// Numa equipe só, um prefixo antigo digitado não pode se perder em silêncio.
function semAntigoDigitado<T extends { prefixo_antigo?: string | null }>(dados: T): Omit<T, "prefixo_antigo"> {
  if (dados.prefixo_antigo) throw new ErroValidacao(MENSAGEM_SEM_PREFIXO_ANTIGO, 503);
  return retirarAntigo(dados);
}

interface LinhaEquipe {
  prefixo: string;
  nome: string | null;
  responsavel: string | null;
  supervisor: string | null;
  coordenador: string | null;
  gerencia: string | null;
  base: string | null;
  processo: string | null;
  grupo: string | null;
  prefixo_antigo?: string | null;
  status: "ativo" | "inativo";
  tipo_id: string | null;
}

function paraEquipe(linha: LinhaEquipe): Equipe {
  return {
    prefixo: linha.prefixo,
    nome: linha.nome,
    responsavel: linha.responsavel,
    supervisor: linha.supervisor,
    coordenador: linha.coordenador,
    gerencia: linha.gerencia,
    base: linha.base,
    processo: linha.processo,
    grupo: linha.grupo,
    prefixoAntigo: linha.prefixo_antigo ?? null,
    status: linha.status,
    tipoId: linha.tipo_id,
  };
}

// Grupo opcional: vazio vira nulo; só vale um dos grupos conhecidos (ANCORA e SPOT), sem diferenciar maiúscula.
function validarGrupo(valor: unknown): string | null {
  const texto = textoOpcional(valor, "Grupo", 40);
  if (texto === null) return null;
  const conhecido = GRUPOS_EQUIPE.find((grupo) => grupo.toLowerCase() === texto.toLowerCase());
  if (!conhecido) throw new ErroValidacao(`Grupo inválido. Use: ${GRUPOS_EQUIPE.join(", ")}.`);
  return conhecido;
}

// Texto opcional: vazio vira nulo. Recusa valores acima do limite.
function textoOpcional(valor: unknown, rotulo: string, limite: number): string | null {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== "string" || valor.trim().length > limite) {
    throw new ErroValidacao(`${rotulo} deve ter até ${limite} caracteres.`);
  }
  return valor.trim() || null;
}

// Campos que o cadastro pode alterar. O prefixo fica de fora: ele é a chave que liga as blitz à equipe.
function validarDadosEquipe(corpo: Record<string, unknown>) {
  const processo = textoOpcional(corpo.processo, "Processo", 20);
  if (processo !== null && !(PROCESSOS as readonly string[]).includes(processo)) {
    throw new ErroValidacao("Processo inválido.");
  }
  const status = corpo.status === undefined ? "ativo" : corpo.status;
  if (status !== "ativo" && status !== "inativo") throw new ErroValidacao("Status inválido.");
  const tipoId = corpo.tipoId === undefined || corpo.tipoId === null || corpo.tipoId === "" ? null : validarTipo(corpo.tipoId);
  // O grupo só entra nos dados quando veio no corpo: uma planilha sem a coluna Grupo não apaga o grupo das equipes.
  const grupo = corpo.grupo === undefined ? {} : { grupo: validarGrupo(corpo.grupo) };
  // O mesmo vale para o prefixo antigo.
  const antigo = corpo.prefixoAntigo === undefined ? {} : { prefixo_antigo: textoOpcional(corpo.prefixoAntigo, "Equipe GPM", 60) };
  return {
    nome: textoOpcional(corpo.nome, "Nome", 120),
    responsavel: textoOpcional(corpo.responsavel, "Responsável", 120),
    supervisor: textoOpcional(corpo.supervisor, "Supervisor", 120),
    coordenador: textoOpcional(corpo.coordenador, "Coordenador", 120),
    gerencia: textoOpcional(corpo.gerencia, "Gerência", 120),
    base: textoOpcional(corpo.base, "Base", 40),
    processo,
    status,
    tipo_id: tipoId,
    ...grupo,
    ...antigo,
  };
}

async function listarEquipes(): Promise<Equipe[]> {
  const consultar = (comAntigo: boolean) =>
    lerTodas<LinhaEquipe>((de, ate) => db.from("equipes").select(colunasEquipe(comAntigo)).order("prefixo").range(de, ate));
  let resultado = await consultar(usarColunaAntigo());
  if (semAntigoNoBanco(resultado.error)) resultado = await consultar(false);
  if (resultado.error) throw resultado.error;
  return resultado.data.map(paraEquipe);
}

// ---------- Exportação e importação do cadastro de equipes ----------

const nomeTipoPorId = new Map(TIPOS.map((tipo) => [tipo.id, tipo.nome]));
const tipoIdPorNome = new Map(TIPOS.map((tipo) => [normalizarTexto(tipo.nome), tipo.id]));

// Colunas da planilha, na ordem em que aparecem. O mesmo texto é usado para ler de volta na importação.
const COLUNAS_PLANILHA = [
  "Equipe Campo",
  "Equipe GPM",
  "Nome",
  "Responsável",
  "Supervisor",
  "Coordenador",
  "Gerência",
  "Base",
  "Processo",
  "Grupo",
  "Tipo de equipe",
  "Status",
] as const;

function equipeParaLinha(equipe: Equipe): Record<(typeof COLUNAS_PLANILHA)[number], string> {
  return {
    "Equipe Campo": equipe.prefixo,
    "Equipe GPM": equipe.prefixoAntigo ?? "",
    Nome: equipe.nome ?? "",
    Responsável: equipe.responsavel ?? "",
    Supervisor: equipe.supervisor ?? "",
    Coordenador: equipe.coordenador ?? "",
    Gerência: equipe.gerencia ?? "",
    Base: equipe.base ?? "",
    Processo: equipe.processo ?? "",
    Grupo: equipe.grupo ?? "",
    "Tipo de equipe": equipe.tipoId ? (nomeTipoPorId.get(equipe.tipoId) ?? equipe.tipoId) : "",
    Status: equipe.status === "inativo" ? "Inativa" : "Ativa",
  };
}

async function exportarEquipes(): Promise<Response> {
  const equipes = await listarEquipes();
  const linhas = equipes.map(equipeParaLinha);
  const planilha = XLSX.utils.json_to_sheet(linhas, { header: [...COLUNAS_PLANILHA] });
  planilha["!cols"] = COLUNAS_PLANILHA.map((coluna) => ({ wch: Math.max(coluna.length + 2, 14) }));
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, planilha, "Equipes");
  // O tipo de retorno do XLSX não bate com o BodyInit mais recente do TypeScript (ArrayBufferLike vs.
  // ArrayBuffer), mas o Bun aceita o Uint8Array normalmente como corpo da resposta.
  const bytes = XLSX.write(livro, { type: "buffer", bookType: "xlsx" }) as BodyInit;
  const data = new Date().toISOString().slice(0, 10);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="equipes-paes-${data}.xlsx"`,
    },
  });
}

// Lê os cabeçalhos da planilha sem exigir grafia exata: sem acento, sem maiúsculas, com variações aceitas.
const CABECALHOS_ACEITOS: Record<string, string> = {
  "equipe campo": "Equipe Campo",
  "equipe gpm": "Equipe GPM",
  // Nomes das planilhas de antes.
  prefixo: "Equipe Campo",
  "prefixo novo": "Equipe Campo",
  "prefixo antigo": "Equipe GPM",
  "prefixos antigos": "Equipe GPM",
  nome: "Nome",
  responsavel: "Responsável",
  supervisor: "Supervisor",
  coordenador: "Coordenador",
  gerencia: "Gerência",
  base: "Base",
  processo: "Processo",
  grupo: "Grupo",
  tipo: "Tipo de equipe",
  "tipo de equipe": "Tipo de equipe",
  status: "Status",
};

function linhaDaPlanilha(bruta: Record<string, unknown>): Partial<Record<(typeof COLUNAS_PLANILHA)[number], string>> {
  const linha: Partial<Record<(typeof COLUNAS_PLANILHA)[number], string>> = {};
  for (const [cabecalho, valor] of Object.entries(bruta)) {
    const canonico = CABECALHOS_ACEITOS[normalizarTexto(cabecalho).replace(/\s+/g, " ").trim()];
    if (!canonico) continue;
    linha[canonico as (typeof COLUNAS_PLANILHA)[number]] = valor === null || valor === undefined ? "" : String(valor).trim();
  }
  return linha;
}

const TAMANHO_MAXIMO_IMPORTACAO = 10 * 1024 * 1024;
const LIMITE_LINHAS_IMPORTACAO = 5000;
const TAMANHO_LOTE_IMPORTACAO = 200;

interface ResultadoImportacaoEquipes {
  processadas: number;
  criadas: number;
  atualizadas: number;
  ignoradas: number;
  erros: string[];
}

// Cria e atualiza equipes a partir da planilha exportada (ou de uma planilha no mesmo formato).
// Nunca remove: uma equipe que sai da planilha continua cadastrada, até ser removida manualmente.
async function importarEquipes(req: Request): Promise<Response> {
  let formulario: FormData;
  try {
    formulario = await req.formData();
  } catch {
    throw new ErroValidacao("Não foi possível ler o arquivo enviado.");
  }

  const arquivo = formulario.get("arquivo");
  if (!(arquivo instanceof File)) {
    throw new ErroValidacao('Envie um arquivo .xlsx no campo "arquivo".');
  }
  if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO) {
    throw new ErroValidacao(`O arquivo não pode passar de ${Math.round(TAMANHO_MAXIMO_IMPORTACAO / 1_000_000)} MB.`);
  }

  let livro: XLSX.WorkBook;
  try {
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    livro = XLSX.read(bytes, { type: "array" });
  } catch {
    throw new ErroValidacao("Não foi possível ler a planilha. Confira se é um arquivo .xlsx válido.");
  }

  const primeiraAba = livro.SheetNames[0];
  if (!primeiraAba) throw new ErroValidacao("A planilha não tem nenhuma aba.");
  const linhasBrutas = XLSX.utils.sheet_to_json<Record<string, unknown>>(livro.Sheets[primeiraAba], { defval: "" });
  if (linhasBrutas.length === 0) throw new ErroValidacao("A planilha não tem nenhuma linha de dados.");
  if (linhasBrutas.length > LIMITE_LINHAS_IMPORTACAO) {
    throw new ErroValidacao(`A planilha tem mais de ${LIMITE_LINHAS_IMPORTACAO} linhas. Importe em partes menores.`);
  }

  const { data: existentes, error: erroExistentes } = await lerTodas<{ prefixo: string; tipo_id: string | null }>((de, ate) =>
    db.from("equipes").select("prefixo, tipo_id").order("prefixo").range(de, ate),
  );
  if (erroExistentes) throw erroExistentes;
  const tiposAtuais = new Map(existentes.map((linha) => [linha.prefixo, linha.tipo_id]));

  // Sem a coluna do prefixo é a planilha errada: um aviso só, em vez de um erro por linha.
  if (!linhasBrutas.some((linha) => linhaDaPlanilha(linha)["Equipe Campo"])) {
    throw new ErroValidacao("A planilha precisa ter a coluna Equipe Campo (ou Prefixo).");
  }

  const erros: string[] = [];
  const prefixosNaPlanilha = new Set<string>();
  const registros: Array<{ prefixo: string } & ReturnType<typeof validarDadosEquipe>> = [];

  linhasBrutas.forEach((bruta, indice) => {
    const numeroLinha = indice + 2; // a linha 1 é o cabeçalho
    const linha = linhaDaPlanilha(bruta);

    const prefixo = (linha["Equipe Campo"] ?? "").toUpperCase();
    if (!prefixo) {
      erros.push(`Linha ${numeroLinha}: prefixo em branco.`);
      return;
    }
    if (prefixo.length > 20) {
      erros.push(`Linha ${numeroLinha}: prefixo "${prefixo}" passa de 20 caracteres.`);
      return;
    }
    if (prefixosNaPlanilha.has(prefixo)) {
      erros.push(`Linha ${numeroLinha}: prefixo "${prefixo}" repetido na planilha.`);
      return;
    }

    const tipoTexto = linha["Tipo de equipe"] ?? "";
    // Tipo em branco não apaga o do cadastro: uma planilha antiga desfaria a classificação feita depois dela.
    let tipoId: string | null = tiposAtuais.get(prefixo) ?? null;
    if (tipoTexto) {
      const encontrado = tipoIdPorNome.get(normalizarTexto(tipoTexto));
      if (!encontrado) {
        erros.push(`Linha ${numeroLinha}: tipo de equipe "${tipoTexto}" não existe.`);
        return;
      }
      tipoId = encontrado;
    }

    const statusTexto = normalizarTexto(linha.Status ?? "");
    let status: "ativo" | "inativo" = "ativo";
    if (statusTexto === "inativa" || statusTexto === "inativo") {
      status = "inativo";
    } else if (statusTexto && statusTexto !== "ativa" && statusTexto !== "ativo") {
      erros.push(`Linha ${numeroLinha}: status "${linha.Status}" inválido (use Ativa ou Inativa).`);
      return;
    }

    try {
      const dados = validarDadosEquipe({
        nome: linha.Nome,
        responsavel: linha.Responsável,
        supervisor: linha.Supervisor,
        coordenador: linha.Coordenador,
        gerencia: linha.Gerência,
        base: linha.Base,
        processo: linha.Processo,
        // Sem a coluna Grupo na planilha, o grupo das equipes não muda.
        grupo: linha.Grupo,
        // Nem o prefixo antigo.
        prefixoAntigo: linha["Equipe GPM"],
        status,
        tipoId,
      });
      prefixosNaPlanilha.add(prefixo);
      registros.push({ prefixo, ...dados });
    } catch (falha) {
      const mensagem = falha instanceof ErroValidacao ? falha.message : "dados inválidos.";
      erros.push(`Linha ${numeroLinha}: ${mensagem}`);
    }
  });

  if (registros.length === 0) {
    throw new ErroValidacao(
      "Nenhuma linha válida para importar." + (erros.length > 0 ? ` ${erros[0]}` : ""),
    );
  }

  for (let inicio = 0; inicio < registros.length; inicio += TAMANHO_LOTE_IMPORTACAO) {
    const lote = registros.slice(inicio, inicio + TAMANHO_LOTE_IMPORTACAO);
    let { error } = await db.from("equipes").upsert(usarColunaAntigo() ? lote : lote.map(retirarAntigo), { onConflict: "prefixo" });
    if (semAntigoNoBanco(error)) {
      ({ error } = await db.from("equipes").upsert(lote.map(retirarAntigo), { onConflict: "prefixo" }));
    }
    if (error) throw error;
  }

  if (!usarColunaAntigo() && registros.some((registro) => registro.prefixo_antigo)) erros.unshift(MENSAGEM_SEM_PREFIXO_ANTIGO);

  const criadas = registros.filter((registro) => !tiposAtuais.has(registro.prefixo)).length;
  const resultado: ResultadoImportacaoEquipes = {
    processadas: linhasBrutas.length,
    criadas,
    atualizadas: registros.length - criadas,
    ignoradas: linhasBrutas.length - registros.length,
    erros: erros.slice(0, 50),
  };
  return resposta(resultado);
}

// ---------- Colaboradores ----------

const LIMITE_NOME_COLABORADOR = 120;
const TAMANHO_MAXIMO_IMPORTACAO_COLABORADORES = 5 * 1024 * 1024;

function nomeColaboradorValido(valor: unknown): string {
  const nome = typeof valor === "string" ? valor.replace(/\s+/g, " ").trim() : "";
  if (nome.length < 3) throw new ErroValidacao("Informe o nome completo do colaborador.");
  if (nome.length > LIMITE_NOME_COLABORADOR) {
    throw new ErroValidacao(`O nome passa de ${LIMITE_NOME_COLABORADOR} caracteres.`);
  }
  return nome;
}

// Chave para comparar nomes sem acento, sem maiúsculas e com espaços normalizados.
function chaveColaborador(nome: string): string {
  return normalizarTexto(nome).replace(/\s+/g, " ").trim();
}

// Sugestões do app de campo: só os aprovados, e só o nome.
// O Supabase devolve no máximo 1000 linhas por consulta, então lê em páginas.
const TAMANHO_PAGINA_COLABORADORES = 1000;

async function listarColaboradoresAprovados(): Promise<string[]> {
  const nomes: string[] = [];
  for (let inicio = 0; ; inicio += TAMANHO_PAGINA_COLABORADORES) {
    const { data, error } = await db
      .from("colaboradores")
      .select("nome")
      .eq("status", "aprovado")
      .order("nome")
      .range(inicio, inicio + TAMANHO_PAGINA_COLABORADORES - 1);
    if (error) throw error;
    nomes.push(...data.map((linha) => linha.nome as string));
    if (data.length < TAMANHO_PAGINA_COLABORADORES) break;
  }
  return nomes;
}

// Pedido do app de campo: o nome entra como pendente e só vira sugestão depois de aprovado.
async function solicitarColaborador(corpo: Record<string, unknown>): Promise<Response> {
  const nome = nomeColaboradorValido(corpo.nome);
  const chave = chaveColaborador(nome);
  const { data: existente, error: erroBusca } = await db
    .from("colaboradores")
    .select("nome, status")
    .eq("nome_normalizado", chave)
    .maybeSingle();
  if (erroBusca) throw erroBusca;
  if (existente) return resposta({ nome: existente.nome, status: existente.status });

  const { error } = await db.from("colaboradores").insert({ nome, nome_normalizado: chave, status: "pendente" });
  if (error?.code === "23505") return resposta({ nome, status: "pendente" });
  if (error) throw error;
  return resposta({ nome, status: "pendente" }, 201);
}

async function listarColaboradores(status: string | null): Promise<Response> {
  const linhas: unknown[] = [];
  for (let inicio = 0; ; inicio += TAMANHO_PAGINA_COLABORADORES) {
    let consulta = db
      .from("colaboradores")
      .select("id, nome, status, criado_em, aprovado_em")
      .order("nome")
      .range(inicio, inicio + TAMANHO_PAGINA_COLABORADORES - 1);
    if (status === "aprovado" || status === "pendente") consulta = consulta.eq("status", status);
    const { data, error } = await consulta;
    if (error) throw error;
    linhas.push(...data);
    if (data.length < TAMANHO_PAGINA_COLABORADORES) break;
  }
  return resposta(linhas);
}

async function atualizarColaborador(id: number, corpo: Record<string, unknown>): Promise<Response> {
  if (corpo.status !== "aprovado" && corpo.status !== "pendente") throw new ErroValidacao("Status inválido.");
  const { data, error } = await db
    .from("colaboradores")
    .update({
      status: corpo.status,
      aprovado_em: corpo.status === "aprovado" ? new Date().toISOString() : null,
    })
    .eq("id", id)
    .select("id, nome, status");
  if (error) throw error;
  if (data.length === 0) throw new ErroValidacao("Colaborador não encontrado.", 404);
  return resposta(data[0]);
}

// Recusar um pedido pendente é apagar o nome.
async function removerColaborador(id: number): Promise<Response> {
  const { data, error } = await db.from("colaboradores").delete().eq("id", id).select("id");
  if (error) throw error;
  if (data.length === 0) throw new ErroValidacao("Colaborador não encontrado.", 404);
  return semConteudo();
}

// Importa uma lista de nomes (coluna "Nome"), já aprovados. Nomes repetidos ou inválidos são ignorados.
async function importarColaboradores(req: Request): Promise<Response> {
  let formulario: FormData;
  try {
    formulario = await req.formData();
  } catch {
    throw new ErroValidacao("Não foi possível ler o arquivo enviado.");
  }
  const arquivo = formulario.get("arquivo");
  if (!(arquivo instanceof File)) throw new ErroValidacao('Envie um arquivo .xlsx no campo "arquivo".');
  if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO_COLABORADORES) throw new ErroValidacao("O arquivo é grande demais.");

  let livro: XLSX.WorkBook;
  try {
    livro = XLSX.read(new Uint8Array(await arquivo.arrayBuffer()), { type: "array" });
  } catch {
    throw new ErroValidacao("Não foi possível ler a planilha. Confira se é um .xlsx válido.");
  }
  const primeiraAba = livro.SheetNames[0];
  if (!primeiraAba) throw new ErroValidacao("A planilha não tem nenhuma aba.");
  const linhas = XLSX.utils.sheet_to_json<Record<string, unknown>>(livro.Sheets[primeiraAba], { defval: "" });

  const agora = new Date().toISOString();
  const vistos = new Set<string>();
  const registros: { nome: string; nome_normalizado: string; status: "aprovado"; aprovado_em: string }[] = [];
  let ignoradas = 0;
  for (const linha of linhas) {
    const coluna = Object.keys(linha).find((cabecalho) => normalizarTexto(cabecalho).trim() === "nome");
    const nome = coluna ? String(linha[coluna] ?? "").replace(/\s+/g, " ").trim() : "";
    if (nome.length < 3 || nome.length > LIMITE_NOME_COLABORADOR) {
      ignoradas++;
      continue;
    }
    const chave = chaveColaborador(nome);
    if (vistos.has(chave)) {
      ignoradas++;
      continue;
    }
    vistos.add(chave);
    registros.push({ nome, nome_normalizado: chave, status: "aprovado", aprovado_em: agora });
  }
  if (registros.length === 0) throw new ErroValidacao('Nenhum nome válido. A planilha precisa de uma coluna "Nome".');

  for (let inicio = 0; inicio < registros.length; inicio += TAMANHO_LOTE_IMPORTACAO) {
    const lote = registros.slice(inicio, inicio + TAMANHO_LOTE_IMPORTACAO);
    const { error } = await db.from("colaboradores").upsert(lote, { onConflict: "nome_normalizado" });
    if (error) throw error;
  }
  return resposta({ processados: linhas.length, importados: registros.length, ignorados: ignoradas });
}

// O app de campo recebe só o que usa para identificar a equipe. Responsável, supervisor, coordenador e
// gerência ficam de fora: são dados de gestão, que não precisam sair do sistema administrativo.
async function listarEquipesCampo(): Promise<Pick<Equipe, "prefixo" | "nome" | "base" | "processo" | "status" | "tipoId">[]> {
  const { data, error } = await lerTodas<{
    prefixo: string;
    nome: string;
    base: string;
    processo: Equipe["processo"];
    status: Equipe["status"];
    tipo_id: string | null;
  }>((de, ate) =>
    db.from("equipes").select("prefixo, nome, base, processo, status, tipo_id").order("prefixo").range(de, ate),
  );
  if (error) throw error;
  return data.map((linha) => ({
    prefixo: linha.prefixo,
    nome: linha.nome,
    base: linha.base,
    processo: linha.processo,
    status: linha.status,
    tipoId: linha.tipo_id,
  }));
}

// Limite de envios por IP para o app de campo, que não tem login: evita que um laço ou um abuso
// encha a base de registros. Vale para cada instância da função.
const JANELA_ENVIOS_CAMPO_MS = 60_000;
const MAXIMO_ENVIOS_CAMPO = 30;
const enviosCampo = new Map<string, number[]>();

function limitarEnviosCampo(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "desconhecido").split(",")[0].trim();
  const agora = Date.now();
  const recentes = (enviosCampo.get(ip) ?? []).filter((momento) => agora - momento < JANELA_ENVIOS_CAMPO_MS);
  if (recentes.length >= MAXIMO_ENVIOS_CAMPO) {
    throw new ErroValidacao("Muitos envios em pouco tempo. Aguarde um minuto e tente de novo.", 429);
  }
  recentes.push(agora);
  enviosCampo.set(ip, recentes);
}

async function criarEquipe(corpo: Record<string, unknown>): Promise<Response> {
  const prefixo = normalizarPrefixo(corpo.prefixo);
  const dados = validarDadosEquipe(corpo);
  const inserir = (comAntigo: boolean) =>
    db
      .from("equipes")
      .insert({ prefixo, ...(comAntigo ? dados : semAntigoDigitado(dados)) })
      .select(colunasEquipe(comAntigo))
      .single();
  let resultado = await inserir(usarColunaAntigo());
  if (semAntigoNoBanco(resultado.error)) resultado = await inserir(false);
  const { data, error } = resultado;
  if (error?.code === "23505") throw new ErroValidacao(`A equipe ${prefixo} já está cadastrada.`, 409);
  if (error) throw error;
  return resposta(paraEquipe(data as unknown as LinhaEquipe), 201);
}

// Substitui os campos editáveis da equipe. Os campos não enviados ficam vazios.
async function atualizarEquipe(prefixoAtual: string, corpo: Record<string, unknown>): Promise<Response> {
  const dados = validarDadosEquipe(corpo);
  const atualizar = (comAntigo: boolean) =>
    db
      .from("equipes")
      .update(comAntigo ? dados : semAntigoDigitado(dados))
      .eq("prefixo", prefixoAtual)
      .select(colunasEquipe(comAntigo));
  let resultado = await atualizar(usarColunaAntigo());
  if (semAntigoNoBanco(resultado.error)) resultado = await atualizar(false);
  const { data, error } = resultado;
  if (error) throw error;
  if (data.length === 0) throw new ErroValidacao("Equipe não encontrada.", 404);
  return resposta(paraEquipe((data as unknown as LinhaEquipe[])[0]));
}

// Altera um campo em várias equipes de uma vez. Os outros campos de cada uma não são tocados.
const COLUNA_DO_CAMPO = {
  tipoId: "tipo_id",
  processo: "processo",
  base: "base",
  grupo: "grupo",
  status: "status",
  supervisor: "supervisor",
  coordenador: "coordenador",
  gerencia: "gerencia",
} as const satisfies Record<CampoEmLote, string>;
const LIMITE_EQUIPES_EM_LOTE = 1000;

async function alterarEquipesEmLote(corpo: Record<string, unknown>): Promise<Response> {
  const campo = corpo.campo;
  if (typeof campo !== "string" || !Object.hasOwn(COLUNA_DO_CAMPO, campo)) throw new ErroValidacao("Campo inválido.");
  const prefixos = Array.isArray(corpo.prefixos) ? [...new Set(corpo.prefixos)] : [];
  if (prefixos.length === 0 || prefixos.length > LIMITE_EQUIPES_EM_LOTE || prefixos.some((p) => typeof p !== "string" || !p)) {
    throw new ErroValidacao(`Escolha de 1 a ${LIMITE_EQUIPES_EM_LOTE} equipes.`);
  }
  if (campo === "status" && typeof corpo.valor !== "string") throw new ErroValidacao("Status inválido.");

  const coluna = COLUNA_DO_CAMPO[campo as CampoEmLote];
  const valor = (validarDadosEquipe({ [campo]: corpo.valor ?? null, ...(campo === "status" ? {} : { status: "ativo" }) }) as Record<string, unknown>)[coluna];
  const alteradas = new Set<string>();
  for (let inicio = 0; inicio < prefixos.length; inicio += LOTE_IDS_BLITZ) {
    const { data, error } = await db
      .from("equipes")
      .update({ [coluna]: valor })
      .in("prefixo", prefixos.slice(inicio, inicio + LOTE_IDS_BLITZ) as string[])
      .select("prefixo");
    if (error) throw error;
    for (const linha of data) alteradas.add(linha.prefixo);
  }
  return resposta((await listarEquipes()).filter((equipe) => alteradas.has(equipe.prefixo)));
}

async function removerEquipe(prefixo: string): Promise<Response> {
  const { data, error } = await db.from("equipes").delete().eq("prefixo", prefixo).select("prefixo");
  // 23503: violação de chave estrangeira, a equipe ainda tem blitz registrada.
  if (error?.code === "23503") {
    throw new ErroValidacao(`A equipe ${prefixo} já possui blitz registrada e não pode ser removida.`, 409);
  }
  if (error) throw error;
  if (data.length === 0) throw new ErroValidacao("Equipe não encontrada.", 404);
  return semConteudo();
}

// ---------- Blitz ----------

interface LinhaItemBlitz {
  blitz_id: number;
  item_id: number;
  status: StatusItem;
  observacao: string | null;
  quantidade_exigida: number;
  quantidade_encontrada: number;
  quantidade_nao_conforme: number;
  foto?: string | null;
}

// Lê as ids em lotes: com muitas blitz (todos os meses) a lista de ids estouraria o tamanho do endereço da consulta.
const LOTE_IDS_BLITZ = 150;

async function lerPorLotes<T>(
  ids: number[],
  ler: (lote: number[]) => Promise<{ data: T[]; error: null } | { data: null; error: { code?: string; message?: string } }>,
): Promise<{ data: T[]; error: null } | { data: null; error: { code?: string; message?: string } }> {
  const todas: T[] = [];
  for (let inicio = 0; inicio < ids.length; inicio += LOTE_IDS_BLITZ) {
    const leitura = await ler(ids.slice(inicio, inicio + LOTE_IDS_BLITZ));
    if (leitura.error) return leitura;
    todas.push(...leitura.data);
  }
  return { data: todas, error: null };
}

// mes nulo = todos os meses.
async function carregarBlitzes(mes: string | null): Promise<BlitzResumo[]> {
  const intervalo = mes ? intervaloDoMes(mes) : null;
  const lerBlitzes = (colunas: string) =>
    lerTodas<Record<string, unknown>>((de, ate) => {
      let consulta = db.from("blitzes").select(colunas);
      if (intervalo) consulta = consulta.gte("data", intervalo.inicio).lt("data", intervalo.fim);
      return consulta
        .order("data", { ascending: false })
        .order("id", { ascending: false })
        .range(de, ate);
    });
  // Sem as migrações do escopo e do inspetor/fotos as colunas não existem: lê sem elas, tratando todas as blitz como
  // completas e sem evidência.
  const base = "id, data, processo, prefixo, tipo_id, colaboradores";
  let leitura = await lerBlitzes(`${base}, escopo, inspetor, fotos, nao_se_aplica`);
  if (leitura.error?.code === "42703") leitura = await lerBlitzes(`${base}, escopo, inspetor, fotos`);
  if (leitura.error?.code === "42703") leitura = await lerBlitzes(`${base}, escopo`);
  if (leitura.error?.code === "42703") leitura = await lerBlitzes(base);
  if (leitura.error) throw leitura.error;
  const blitzes = leitura.data as unknown as Array<{
    id: number;
    data: string;
    processo: string | null;
    prefixo: string;
    tipo_id: string;
    colaboradores: unknown;
    escopo?: EscopoBlitz;
    inspetor?: string | null;
    fotos?: unknown;
    nao_se_aplica?: number[];
  }>;
  if (blitzes.length === 0) return [];
  const catalogo = await obterCatalogo();

  // O banco devolve no máximo 1000 linhas por consulta e um mês passa disso (cada blitz tem dezenas de itens): lê em
  // páginas, na mesma ordem, senão as blitz mais novas chegam sem itens e aparecem como "Todos OK".
  const idsBlitz = blitzes.map((b) => b.id);
  // Foto da troca: sem a migração a coluna não existe, e o painel mostra a blitz sem as fotos.
  const colunasItem =
    "blitz_id, item_id, status, observacao, quantidade_exigida, quantidade_encontrada, quantidade_nao_conforme";
  const lerItens = (colunas: string) =>
    lerPorLotes(idsBlitz, (lote) =>
      lerTodas<LinhaItemBlitz>((de, ate) =>
        db
          .from("blitz_itens")
          .select(colunas)
          .in("blitz_id", lote)
          .order("blitz_id")
          .order("item_id")
          .range(de, ate),
      ),
    );
  let leituraItens = await lerItens(`${colunasItem}, foto`);
  if (colunaAusente(leituraItens.error)) leituraItens = await lerItens(colunasItem);
  if (leituraItens.error) throw leituraItens.error;
  const itens = leituraItens.data;

  const itensPorBlitz = new Map<number, LinhaItemBlitz[]>();
  for (const item of itens) {
    const lista = itensPorBlitz.get(item.blitz_id) ?? [];
    lista.push(item);
    itensPorBlitz.set(item.blitz_id, lista);
  }

  // EPI por colaborador (blitz do app de campo): quem está com Troca ou Faltante em cada item.
  type LinhaPessoaBlitz = {
    blitz_id: number;
    item_id: number;
    colaborador: string;
    status: "troca" | "faltante";
    quantidade?: number;
    foto?: string | null;
  };
  const lerPessoas = (colunas: string) =>
    lerPorLotes(idsBlitz, (lote) =>
      lerTodas<LinhaPessoaBlitz>((de, ate) =>
        db
          .from("blitz_epi_pessoas")
          .select(colunas)
          .in("blitz_id", lote)
          .neq("status", "ok")
          .order("id")
          .range(de, ate),
      ),
    );
  // Sem a migração da quantidade ou da foto a coluna não existe: lê sem ela (cada pendência vale 1 unidade, sem foto).
  const colunasPessoa = "id, blitz_id, item_id, colaborador, status";
  let leituraPessoas = await lerPessoas(`${colunasPessoa}, quantidade, foto`);
  if (colunaAusente(leituraPessoas.error)) leituraPessoas = await lerPessoas(`${colunasPessoa}, quantidade`);
  if (colunaAusente(leituraPessoas.error)) leituraPessoas = await lerPessoas(colunasPessoa);
  if (leituraPessoas.error) throw leituraPessoas.error;
  const pessoasEpi = leituraPessoas.data;

  const pessoasPorItem = new Map<string, PessoaPendente[]>();
  for (const linha of pessoasEpi) {
    const chave = `${linha.blitz_id}:${linha.item_id}`;
    const lista = pessoasPorItem.get(chave) ?? [];
    lista.push({
      colaborador: linha.colaborador,
      status: linha.status,
      ...(linha.quantidade && linha.quantidade > 1 ? { quantidade: linha.quantidade } : {}),
      ...(linha.foto ? { foto: { caminho: linha.foto } } : {}),
    });
    pessoasPorItem.set(chave, lista);
  }

  return blitzes.map((blitz) => {
    const itensBlitz = itensPorBlitz.get(blitz.id) ?? [];
    const naoConformes = itensBlitz
      .filter((item) => item.status !== "ok")
      .map((item): ItemBlitz & { descricao: string; grupo: Item["grupo"]; prioridade: boolean; pessoas?: PessoaPendente[] } => {
        const material = catalogo.porId.get(item.item_id);
        return {
          itemId: item.item_id,
          status: item.status,
          exigida: item.quantidade_exigida,
          encontrada: item.quantidade_encontrada,
          naoConforme: item.quantidade_nao_conforme,
          observacao: item.observacao ?? undefined,
          ...(item.foto ? { foto: { caminho: item.foto } } : {}),
          descricao: material?.descricao ?? `Item ${item.item_id}`,
          grupo: material?.grupo ?? "EPC",
          prioridade: material?.prioridade ?? false,
          pessoas: pessoasPorItem
            .get(`${blitz.id}:${item.item_id}`)
            ?.sort((a, b) => a.colaborador.localeCompare(b.colaborador)),
        };
      });

    return {
      id: blitz.id,
      data: blitz.data,
      processo: blitz.processo,
      prefixo: blitz.prefixo,
      tipoId: blitz.tipo_id,
      colaboradores: blitz.colaboradores as string[],
      escopo: blitz.escopo ?? "todos",
      inspetor: blitz.inspetor ?? null,
      fotos: (Array.isArray(blitz.fotos) ? blitz.fotos : [])
        .filter((caminho): caminho is string => typeof caminho === "string")
        .map((caminho) => ({ caminho })),
      totalItens: itensBlitz.length,
      naoSeAplica: (blitz.nao_se_aplica ?? []).map((itemId) => ({
        itemId,
        descricao: catalogo.porId.get(itemId)?.descricao ?? `Item ${itemId}`,
        grupo: catalogo.porId.get(itemId)?.grupo ?? "EPC",
      })),
      naoConformes: naoConformes.length,
      conforme: naoConformes.length === 0,
      itensNaoConformes: naoConformes,
    };
  });
}

// Evidência da blitz: o nome de quem inspecionou e de 1 a 3 fotos já enviadas. Uma blitz que não traz nenhum dos dois
// campos é de antes da exigência (ficou na fila do celular durante a atualização) e é aceita sem evidência; basta
// um deles para a blitz ser tratada como nova e exigir os dois.
const CAMINHO_FOTO = /^campo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

function validarEvidencia(corpo: Partial<NovaBlitz>): { inspetor?: string; fotos?: string[] } {
  if (corpo.inspetor === undefined && corpo.fotos === undefined) return {};
  const inspetor = typeof corpo.inspetor === "string" ? corpo.inspetor.trim().replace(/\s+/g, " ") : "";
  if (inspetor.length < INSPETOR_MINIMO || inspetor.length > INSPETOR_MAXIMO) {
    throw new ErroValidacao(`Informe o nome de quem fez a inspeção (de ${INSPETOR_MINIMO} a ${INSPETOR_MAXIMO} letras).`);
  }
  const fotos = Array.isArray(corpo.fotos) ? corpo.fotos : [];
  if (fotos.length < FOTOS_MINIMO || fotos.length > FOTOS_MAXIMO) {
    throw new ErroValidacao(`Anexe de ${FOTOS_MINIMO} a ${FOTOS_MAXIMO} fotos como evidência da blitz.`);
  }
  if (fotos.some((caminho) => typeof caminho !== "string" || !CAMINHO_FOTO.test(caminho))) {
    throw new ErroValidacao("Foto de evidência inválida.");
  }
  if (new Set(fotos).size !== fotos.length) throw new ErroValidacao("A mesma foto foi anexada mais de uma vez.");
  return { inspetor, fotos };
}

function validarBlitz(corpo: Partial<NovaBlitz>, catalogo: Catalogo): NovaBlitz {
  const data = corpo.data;
  if (typeof data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data))) {
    throw new ErroValidacao("Data da blitz inválida.");
  }

  // Processo é opcional: o app de campo grava o tipo, e o processo vem do cadastro da equipe quando existe.
  const processo = corpo.processo === undefined || corpo.processo === null || corpo.processo === "" ? null : corpo.processo;
  if (processo !== null && (typeof processo !== "string" || !(PROCESSOS as readonly string[]).includes(processo))) {
    throw new ErroValidacao("Processo inválido.");
  }

  const prefixo = normalizarPrefixo(corpo.prefixo);
  const tipoId = validarTipo(corpo.tipoId);

  const colaboradores = Array.isArray(corpo.colaboradores)
    ? corpo.colaboradores
        .map((nome) => (typeof nome === "string" ? nome.trim() : ""))
        .filter((nome) => nome.length > 0)
    : [];
  if (colaboradores.length === 0) {
    throw new ErroValidacao("Informe ao menos um colaborador.");
  }
  if (colaboradores.length > 30) {
    throw new ErroValidacao("A equipe não pode ter mais de 30 colaboradores.");
  }

  // O catálogo muda: um item pode ser criado ou removido entre a hora em que a blitz foi montada (às vezes sem sinal,
  // no celular) e a hora em que ela chega aqui. Aceita-se qualquer item do tipo, inclusive um removido depois, e
  // exige-se só o que estava ativo na lista que o app de campo viu (catalogoVersao). Sem versão, exige todos os ativos.
  const versaoVista = typeof corpo.catalogoVersao === "string" ? Date.parse(corpo.catalogoVersao) : Number.NaN;
  const doTipo = itensDoTipo(catalogo, tipoId);
  const exigidosDoTipo = doTipo.filter(
    (item) => item.ativo && (Number.isNaN(versaoVista) || (catalogo.criadoEmMs.get(item.id) ?? 0) <= versaoVista),
  );

  // O encarregado escolhe verificar tudo, só o EPI ou só o EPC. Só o escolhido é exigido, e o resto não é aceito.
  const escopo: EscopoBlitz = corpo.escopo === undefined ? "todos" : corpo.escopo;
  if (!(ESCOPOS as readonly unknown[]).includes(escopo)) throw new ErroValidacao("Escopo da blitz inválido.");
  const incluiEpi = escopo !== "epc";
  const incluiEpc = escopo !== "epi";

  // Com o detalhe por pessoa (app de campo), os EPIs vêm por colaborador e os itens enviados são só EPC.
  const porPessoa = Array.isArray(corpo.pessoas);
  const dosItensEnviados = (itens: ItemCatalogo[]) =>
    itens
      .filter((item) => !porPessoa || item.grupo === "EPC")
      .filter((item) => (item.grupo === "EPC" ? incluiEpc : incluiEpi));
  const permitidos = new Set(dosItensEnviados(doTipo).map((item) => item.id));
  const esperados = new Set(dosItensEnviados(exigidosDoTipo).map((item) => item.id));
  const recebidos = Array.isArray(corpo.itens) ? corpo.itens : [];
  const vistos = new Set<number>();

  for (const item of recebidos) {
    if (!permitidos.has(item.itemId)) {
      throw new ErroValidacao(`O item ${item.itemId} não pertence ao tipo de equipe ${tipoId}.`);
    }
    if (vistos.has(item.itemId)) {
      throw new ErroValidacao(`O item ${item.itemId} foi informado mais de uma vez.`);
    }
    if (!Number.isInteger(item.encontrada) || item.encontrada < 0 || item.encontrada > 999) {
      throw new ErroValidacao(`Quantidade encontrada inválida para o item ${item.itemId}.`);
    }
    if (!Number.isInteger(item.naoConforme) || item.naoConforme < 0 || item.naoConforme > item.encontrada) {
      throw new ErroValidacao(
        `Unidades com defeito do item ${item.itemId} não podem ser negativas nem maiores que as encontradas.`,
      );
    }
    if (item.observacao != null && (typeof item.observacao !== "string" || item.observacao.length > 500)) {
      throw new ErroValidacao(`Observação inválida para o item ${item.itemId}.`);
    }
    vistos.add(item.itemId);
  }

  // N/A: vale como resposta, mas não junto com outra para o mesmo item.
  const doEscopo = new Set(doTipo.filter((item) => (item.grupo === "EPC" ? incluiEpc : incluiEpi)).map((item) => item.id));
  const semAplicar = new Set<number>();
  for (const id of Array.isArray(corpo.naoSeAplica) ? corpo.naoSeAplica : []) {
    if (!doEscopo.has(id)) throw new ErroValidacao(`O item ${String(id)}, marcado como N/A, não pertence a esta blitz.`);
    if (vistos.has(id)) throw new ErroValidacao(`O item ${id} foi marcado como N/A e respondido ao mesmo tempo.`);
    semAplicar.add(id);
  }

  const faltando = [...esperados].filter((id) => !vistos.has(id) && !semAplicar.has(id));
  if (faltando.length > 0) {
    throw new ErroValidacao(`Informe a quantidade encontrada de ${faltando.length} item(ns).`);
  }

  // Foto de cada Troca: exigida quando o app que enviou já a pede (fotosDeTroca). App antigo, sem o campo, passa sem.
  const exigeFotoTroca = corpo.fotosDeTroca === true;

  const idCliente = typeof corpo.idCliente === "string" && corpo.idCliente.trim() ? corpo.idCliente.trim() : null;
  if (idCliente && idCliente.length > 64) {
    throw new ErroValidacao("Identificador da blitz inválido.");
  }

  const itensEnviados = recebidos.map((item) => ({
    itemId: item.itemId,
    encontrada: item.encontrada,
    naoConforme: item.naoConforme,
    observacao: item.observacao?.trim() || undefined,
    foto: fotoDaTroca(item.foto, exigeFotoTroca && item.naoConforme > 0, item.naoConforme > 0, item.itemId),
  }));
  const { inspetor, fotos } = validarEvidencia(corpo);
  const base = {
    idCliente: idCliente ?? undefined,
    data,
    processo,
    prefixo,
    tipoId,
    colaboradores,
    escopo,
    inspetor,
    fotos,
    naoSeAplica: [...semAplicar].sort((a, b) => a - b),
  };
  const semNadaVerificado = "Todos os itens estão como N/A. Responda ao menos um.";
  if (semAplicar.size > 0 && itensEnviados.length === 0 && !(Array.isArray(corpo.pessoas) && corpo.pessoas.length > 0)) {
    throw new ErroValidacao(semNadaVerificado);
  }
  if (!porPessoa) return { ...base, itens: itensEnviados };

  // Blitz só de EPC não leva EPI por colaborador.
  if (!incluiEpi) {
    if ((corpo.pessoas as unknown[]).length > 0) {
      throw new ErroValidacao("Uma blitz só de EPC não leva EPI por colaborador.");
    }
    return { ...base, itens: itensEnviados, pessoas: [] };
  }

  // Totais de EPI derivados do detalhe por pessoa: encontrado = presente (OK ou Troca), defeito = Troca.
  const pessoas = validarPessoas(corpo.pessoas, colaboradores, doTipo, exigidosDoTipo, tipoId, exigeFotoTroca, semAplicar);
  // A quantidade é por colaborador (de 1 até o exigido por pessoa). Sem ela (app antigo no celular), vale o exigido todo.
  const itensEpi = doTipo
    .filter((item) => item.grupo === "EPI" && pessoas.some((p) => p.itemId === item.id))
    .map((item) => {
      const exigida = item.quantidades[tipoId] ?? 0;
      const dele = pessoas.filter((p) => p.itemId === item.id);
      const somar = (status: SituacaoEpi) =>
        dele.filter((p) => p.status === status).reduce((soma, p) => soma + (p.quantidade ?? exigida), 0);
      return { itemId: item.id, encontrada: exigida * dele.length - somar("faltante"), naoConforme: somar("troca") };
    });
  return { ...base, itens: [...itensEnviados, ...itensEpi], pessoas };
}

// Foto de uma Troca: o caminho que o app de campo gerou ao enviar a foto (campo/<uuid>.jpg). Só existe para Troca;
// quando a foto é exigida e não veio, a blitz é recusada.
function fotoDaTroca(bruto: unknown, exigida: boolean, emTroca: boolean, itemId: number): string | undefined {
  if (!emTroca) return undefined;
  if (bruto === undefined || bruto === null || bruto === "") {
    if (exigida) throw new ErroValidacao(`Tire a foto do item ${itemId} que será trocado.`);
    return undefined;
  }
  if (typeof bruto !== "string" || !CAMINHO_FOTO.test(bruto)) {
    throw new ErroValidacao(`Foto inválida para o item ${itemId}.`);
  }
  return bruto;
}

// Valida o EPI de cada colaborador: nome da equipe, EPI do tipo, situação válida e nenhum EPI faltando.
function validarPessoas(
  bruto: unknown,
  colaboradores: string[],
  doTipo: ItemCatalogo[],
  exigidosDoTipo: ItemCatalogo[],
  tipoId: string,
  exigeFotoTroca: boolean,
  semAplicar: Set<number>,
): PessoaItem[] {
  if (!Array.isArray(bruto)) throw new ErroValidacao("Detalhe de EPI inválido.");
  const porId = new Map(doTipo.map((item) => [item.id, item]));
  const epis = new Set(doTipo.filter((item) => item.grupo === "EPI").map((item) => item.id));
  const episExigidos = new Set(exigidosDoTipo.filter((item) => item.grupo === "EPI").map((item) => item.id));
  const nomes = new Set(colaboradores);
  const vistos = new Set<string>();
  const pessoas: PessoaItem[] = [];
  for (const registro of bruto as Array<Record<string, unknown>>) {
    const colaborador = typeof registro?.colaborador === "string" ? registro.colaborador.trim() : "";
    const itemId = registro?.itemId;
    const status = registro?.status;
    if (!nomes.has(colaborador)) throw new ErroValidacao("EPI informado para um colaborador que não está na equipe.");
    if (typeof itemId !== "number" || !epis.has(itemId)) {
      throw new ErroValidacao(`O item ${String(itemId)} não é um EPI deste tipo de equipe.`);
    }
    if (semAplicar.has(itemId)) throw new ErroValidacao(`O item ${itemId} foi marcado como N/A e respondido ao mesmo tempo.`);
    if (status !== "ok" && status !== "faltante" && status !== "troca") {
      throw new ErroValidacao("Situação de EPI inválida.");
    }
    const chave = `${colaborador}|${itemId}`;
    if (vistos.has(chave)) throw new ErroValidacao("Um EPI foi informado mais de uma vez para o mesmo colaborador.");
    vistos.add(chave);
    // Quantas unidades estão em Troca ou Faltante: de 1 até o exigido por pessoa. Em OK não há o que contar.
    let quantidade: number | undefined;
    if (status !== "ok" && registro.quantidade !== undefined) {
      const maxima = Math.max(porId.get(itemId)?.quantidades[tipoId] ?? 1, 1);
      const informada = registro.quantidade;
      if (typeof informada !== "number" || !Number.isInteger(informada) || informada < 1 || informada > maxima) {
        throw new ErroValidacao(`Quantidade inválida para o item ${itemId}: use de 1 a ${maxima}.`);
      }
      quantidade = informada;
    }
    const foto = fotoDaTroca(registro.foto, exigeFotoTroca && status === "troca", status === "troca", itemId);
    pessoas.push({
      colaborador,
      itemId,
      status,
      ...(quantidade === undefined ? {} : { quantidade }),
      ...(foto === undefined ? {} : { foto }),
    });
  }
  const faltando = [...nomes].flatMap((nome) => [...episExigidos].filter((id) => !semAplicar.has(id) && !vistos.has(`${nome}|${id}`)));
  if (faltando.length > 0) {
    throw new ErroValidacao(`Falta informar ${faltando.length} EPI(s) de colaborador.`);
  }
  return pessoas;
}

const MENSAGEM_SEM_MIGRACAO_NA =
  "A opção N/A ainda não está ativa no banco. Rode a migração 20261223140000_blitz_nao_se_aplica.sql no Supabase.";

// O banco já tem onde guardar o N/A? Depois do primeiro sim não pergunta mais; um não vale por alguns segundos, para a
// migração passar a valer sem reiniciar.
const ESPERA_SEM_COLUNA_NA_MS = 15_000;
let colunaNa: { existe: boolean; conferidaEm: number } | null = null;

async function aceitaNaoSeAplica(): Promise<boolean> {
  if (colunaNa && (colunaNa.existe || Date.now() - colunaNa.conferidaEm < ESPERA_SEM_COLUNA_NA_MS)) return colunaNa.existe;
  const { error } = await db.from("blitzes").select("nao_se_aplica").limit(1);
  if (error && !colunaAusente(error)) throw error;
  colunaNa = { existe: !error, conferidaEm: Date.now() };
  return colunaNa.existe;
}

const MENSAGEM_SEM_MIGRACAO_QUANTIDADE =
  "A quantidade de EPI por colaborador ainda não está ativa no banco. Rode a migração 20261222100000_epi_quantidade.sql no Supabase.";

const MENSAGEM_SEM_MIGRACAO_FOTO_TROCA =
  "A foto da troca ainda não está ativa no banco. Rode a migração 20261222120000_foto_troca.sql no Supabase.";

const BUCKET_EVIDENCIAS = "evidencias";
const MENSAGEM_SEM_MIGRACAO_FOTOS =
  "Inspetor e fotos de evidência ainda não estão ativos no banco. Rode a migração 20261111100000_inspetor_fotos.sql no Supabase.";

// Bucket ausente: a migração das fotos ainda não foi rodada.
function bucketAusente(erro: { message?: string; statusCode?: string | number } | null): boolean {
  return !!erro && (/bucket not found/i.test(erro.message ?? "") || String(erro.statusCode) === "404");
}

// Foto de evidência: o app de campo envia o JPEG já reduzido, como corpo binário, antes de registrar a blitz.
// O nome vem do celular (um uuid por foto), então reenviar a mesma foto não duplica nada.
async function receberFoto(req: Request, id: string | null): Promise<Response> {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    throw new ErroValidacao("Identificador da foto inválido.");
  }
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length === 0) throw new ErroValidacao("Foto vazia.");
  if (bytes.length > FOTO_TAMANHO_MAXIMO) throw new ErroValidacao("Foto grande demais.", 413);
  // Só JPEG (o celular converte antes de enviar): confere a assinatura do arquivo, não o que o cliente diz.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new ErroValidacao("A foto precisa ser JPEG.", 415);

  const caminho = `campo/${id}.jpg`;
  const { error } = await db.storage.from(BUCKET_EVIDENCIAS).upload(caminho, bytes, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (bucketAusente(error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_FOTOS, 503);
  if (error) throw error;
  return resposta({ caminho }, 201);
}

// Confere, antes de gravar a blitz, que todas as fotos citadas estão mesmo no bucket.
async function conferirFotos(fotos: string[]): Promise<void> {
  for (const caminho of fotos) {
    const nome = caminho.slice("campo/".length);
    const { data, error } = await db.storage.from(BUCKET_EVIDENCIAS).list("campo", { limit: 5, search: nome });
    if (bucketAusente(error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_FOTOS, 503);
    if (error) throw error;
    if (!data.some((arquivo) => arquivo.name === nome)) {
      throw new ErroValidacao("Uma das fotos de evidência não foi enviada. Tire e envie as fotos de novo.", 409);
    }
  }
}

// Links assinados (1 hora) para o painel abrir as fotos do bucket privado.
// Links assinados (1 hora) para os caminhos dados. Vazio se o bucket não respondeu: o painel só não abre as fotos.
async function assinarCaminhos(caminhos: string[]): Promise<Map<string, string>> {
  if (caminhos.length === 0) return new Map();
  const { data, error } = await db.storage.from(BUCKET_EVIDENCIAS).createSignedUrls(caminhos, 3600);
  if (error || !data) return new Map();
  return new Map(data.filter((item) => item.signedUrl && item.path).map((item) => [item.path as string, item.signedUrl as string]));
}

async function assinarFotos(blitzes: BlitzResumo[]): Promise<BlitzResumo[]> {
  const caminhos = new Set<string>();
  for (const blitz of blitzes) {
    for (const foto of blitz.fotos) caminhos.add(foto.caminho);
    for (const item of blitz.itensNaoConformes) {
      if (item.foto) caminhos.add(item.foto.caminho);
      for (const pessoa of item.pessoas ?? []) if (pessoa.foto) caminhos.add(pessoa.foto.caminho);
    }
  }
  if (caminhos.size === 0) return blitzes;
  const links = await assinarCaminhos([...caminhos]);
  if (links.size === 0) return blitzes;
  const assinada = (foto: FotoBlitz): FotoBlitz => ({ ...foto, url: links.get(foto.caminho) ?? undefined });
  return blitzes.map((blitz) => ({
    ...blitz,
    fotos: blitz.fotos.map(assinada),
    itensNaoConformes: blitz.itensNaoConformes.map((item) => ({
      ...item,
      ...(item.foto ? { foto: assinada(item.foto) } : {}),
      ...(item.pessoas
        ? { pessoas: item.pessoas.map((pessoa) => (pessoa.foto ? { ...pessoa, foto: assinada(pessoa.foto) } : pessoa)) }
        : {}),
    })),
  }));
}

// Foto pelo link curto que vai na mensagem do WhatsApp. Não pede login, porque quem recebe a abre do celular; o endereço
// tem o identificador da foto (um uuid), que não dá para adivinhar. O link assinado de cada abertura vale 1 hora.
async function abrirFoto(id: string): Promise<Response> {
  const { data } = await db.storage.from(BUCKET_EVIDENCIAS).createSignedUrl(`campo/${id}.jpg`, 3600);
  if (!data?.signedUrl) throw new ErroValidacao("Foto não encontrada.", 404);
  return new Response(null, {
    status: 302,
    headers: { Location: data.signedUrl, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

// O endereço por onde o celular chegou: é com ele que os links das fotos são montados.
function origemPublica(req: Request, url: URL): string {
  const host = req.headers.get("x-forwarded-host") ?? url.host;
  const protocolo = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? url.protocol.replace(":", "");
  return `${protocolo}://${host}`;
}

async function registrarBlitz(corpo: Partial<NovaBlitz>, origem: string): Promise<Response> {
  const catalogo = await obterCatalogo();
  const blitz = validarBlitz(corpo, catalogo);

  // Antes de gravar qualquer coisa, garante que o banco e o bucket já têm onde guardar a evidência.
  if (blitz.inspetor !== undefined) {
    const sonda = await db.from("blitzes").select("inspetor, fotos").limit(1);
    if (colunaAusente(sonda.error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_FOTOS, 503);
    if (sonda.error) throw sonda.error;
    await conferirFotos(blitz.fotos ?? []);
  }

  const naoSeAplica = blitz.naoSeAplica ?? [];
  if (naoSeAplica.length > 0 && !(await aceitaNaoSeAplica())) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_NA, 503);

  // Fotos das Trocas: confere as colunas antes de gravar e, mais abaixo, grava os caminhos depois do registro.
  const fotosDosItens = blitz.itens.filter((item) => item.foto);
  const fotosDasPessoas = (blitz.pessoas ?? []).filter((p) => p.foto);
  if (fotosDosItens.length + fotosDasPessoas.length > 0) {
    for (const tabela of ["blitz_itens", "blitz_epi_pessoas"] as const) {
      const sonda = await db.from(tabela).select("foto").limit(1);
      if (colunaAusente(sonda.error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_FOTO_TROCA, 503);
      if (sonda.error) throw sonda.error;
    }
    await conferirFotos([...fotosDosItens, ...fotosDasPessoas].map((registro) => registro.foto!));
  }

  // Quantidade de EPI por colaborador (só acima de 1, que é o padrão da coluna): confere a coluna antes de gravar.
  const comQuantidade = (blitz.pessoas ?? []).filter((p) => (p.quantidade ?? 1) > 1);
  if (comQuantidade.length > 0) {
    const sonda = await db.from("blitz_epi_pessoas").select("quantidade").limit(1);
    if (colunaAusente(sonda.error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_QUANTIDADE, 503);
    if (sonda.error) throw sonda.error;
  }

  // A função do banco grava equipe (se for nova), blitz e itens numa única transação.
  const { data, error } = await db.rpc("registrar_blitz", {
    p_data: blitz.data,
    p_processo: blitz.processo,
    p_prefixo: blitz.prefixo,
    p_tipo_id: blitz.tipoId,
    p_colaboradores: blitz.colaboradores,
    p_id_cliente: blitz.idCliente ?? null,
    p_pessoas: blitz.pessoas ?? [],
    // Só vai quando a blitz é parcial: assim a função antiga do banco (sem o parâmetro) continua valendo para "todos".
    ...(blitz.escopo && blitz.escopo !== "todos" ? { p_escopo: blitz.escopo } : {}),
    p_itens: blitz.itens.map((item) => ({
      itemId: item.itemId,
      // EPI por pessoa: a quantidade exigida é por colaborador, então o total é multiplicado pela equipe.
      exigida:
        (catalogo.porId.get(item.itemId)?.quantidades[blitz.tipoId] ?? 0) *
        (blitz.pessoas && catalogo.porId.get(item.itemId)?.grupo === "EPI" ? blitz.colaboradores.length : 1),
      encontrada: item.encontrada,
      naoConforme: item.naoConforme,
      observacao: item.observacao ?? null,
    })),
  });

  if (error) {
    // PGRST202: a função de registro ainda não conhece p_escopo (a migração do escopo não rodou).
    if (error.code === "PGRST202" && blitz.escopo && blitz.escopo !== "todos") {
      throw new ErroValidacao(
        "Blitz só de EPI ou só de EPC ainda não está ativa no banco. Rode a migração 20261108120000_blitz_escopo.sql no Supabase.",
        503,
      );
    }
    if (error.message.includes("TIPO_DIVERGENTE")) {
      throw new ErroValidacao(
        `A equipe ${blitz.prefixo} está cadastrada com outro tipo de equipe. Ajuste o cadastro antes de registrar a blitz.`,
        409,
      );
    }
    throw error;
  }

  const id = Number(data);
  if (naoSeAplica.length > 0) {
    const { error: erroNa } = await db.from("blitzes").update({ nao_se_aplica: naoSeAplica }).eq("id", id);
    if (erroNa) throw erroNa;
  }
  // Gravada depois do registro, como o inspetor, para não mexer na função do banco; repetir é seguro.
  for (let inicio = 0; inicio < comQuantidade.length; inicio += 10) {
    const resultados = await Promise.all(
      comQuantidade
        .slice(inicio, inicio + 10)
        .map((p) =>
          db
            .from("blitz_epi_pessoas")
            .update({ quantidade: p.quantidade })
            .eq("blitz_id", id)
            .eq("colaborador", p.colaborador)
            .eq("item_id", p.itemId),
        ),
    );
    const falha = resultados.find((resultado) => resultado.error)?.error;
    if (falha) throw falha;
  }
  for (let inicio = 0; inicio < fotosDosItens.length; inicio += 10) {
    const resultados = await Promise.all(
      fotosDosItens
        .slice(inicio, inicio + 10)
        .map((item) => db.from("blitz_itens").update({ foto: item.foto }).eq("blitz_id", id).eq("item_id", item.itemId)),
    );
    const falha = resultados.find((resultado) => resultado.error)?.error;
    if (falha) throw falha;
  }
  for (let inicio = 0; inicio < fotosDasPessoas.length; inicio += 10) {
    const resultados = await Promise.all(
      fotosDasPessoas
        .slice(inicio, inicio + 10)
        .map((p) =>
          db
            .from("blitz_epi_pessoas")
            .update({ foto: p.foto })
            .eq("blitz_id", id)
            .eq("colaborador", p.colaborador)
            .eq("item_id", p.itemId),
        ),
    );
    const falha = resultados.find((resultado) => resultado.error)?.error;
    if (falha) throw falha;
  }
  if (blitz.inspetor !== undefined) {
    // Gravado depois do registro para não mexer na função do banco; repetir é seguro (mesmos valores).
    const { error: erroEvidencia } = await db
      .from("blitzes")
      .update({ inspetor: blitz.inspetor, fotos: blitz.fotos ?? [] })
      .eq("id", id);
    if (colunaAusente(erroEvidencia)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO_FOTOS, 503);
    if (erroEvidencia) throw erroEvidencia;
  }
  return resposta({ id, aviso: await montarAviso(blitz, catalogo, origem) }, 201);
}

// A lista completa de uma blitz, na ordem do checklist. A listagem da aba Blitzes só traz o que não estava OK.
async function listarItensDaBlitz(id: number): Promise<ItemVerificado[]> {
  const [catalogo, blitz, itens, pessoas] = await Promise.all([
    obterCatalogo(),
    db.from("blitzes").select("colaboradores").eq("id", id).maybeSingle(),
    lerTodas<{ item_id: number; status: StatusItem; quantidade_exigida: number }>((de, ate) =>
      db.from("blitz_itens").select("item_id, status, quantidade_exigida").eq("blitz_id", id).order("item_id").range(de, ate),
    ),
    lerTodas<{ item_id: number; status: SituacaoEpi; colaborador: string }>((de, ate) =>
      db.from("blitz_epi_pessoas").select("item_id, status, colaborador").eq("blitz_id", id).order("id").range(de, ate),
    ),
  ]);
  if (blitz.error) throw blitz.error;
  if (itens.error) throw itens.error;
  if (pessoas.error) throw pessoas.error;
  if (!blitz.data) throw new ErroValidacao("Blitz não encontrada.", 404);

  // O EPI por colaborador grava o exigido da equipe toda.
  const quantos = Math.max(1, Array.isArray(blitz.data.colaboradores) ? blitz.data.colaboradores.length : 1);
  const porItem = new Map<number, { status: SituacaoEpi; colaborador: string }[]>();
  for (const { item_id, ...pessoa } of pessoas.data) porItem.set(item_id, [...(porItem.get(item_id) ?? []), pessoa]);
  const posicao = new Map(catalogo.itens.map((item, indice) => [item.id, indice]));

  return itens.data
    .sort((a, b) => (posicao.get(a.item_id) ?? Infinity) - (posicao.get(b.item_id) ?? Infinity) || a.item_id - b.item_id)
    .flatMap((item): ItemVerificado[] => {
      const comum = { itemId: item.item_id, descricao: catalogo.porId.get(item.item_id)?.descricao ?? `Item ${item.item_id}` };
      const deCada = porItem.get(item.item_id);
      if (!deCada) return [{ ...comum, exigida: item.quantidade_exigida, status: item.status, colaborador: null }];
      return deCada.map(({ status, colaborador }) => ({
        ...comum,
        exigida: Math.round(item.quantidade_exigida / quantos),
        status: status === "troca" ? "nao_ok" : status,
        colaborador,
      }));
    });
}

// Exclui a blitz e as fotos dela (as da inspeção e as dos itens). A blitz sai primeiro: se as fotos falharem, o que
// sobra são arquivos sem uso, nunca uma blitz sem as fotos.
async function removerBlitz(id: number): Promise<Response> {
  const [blitz, itens, pessoas] = await Promise.all([
    db.from("blitzes").select("fotos").eq("id", id).maybeSingle(),
    db.from("blitz_itens").select("foto").eq("blitz_id", id).not("foto", "is", null),
    db.from("blitz_epi_pessoas").select("foto").eq("blitz_id", id).not("foto", "is", null),
  ]);
  const falha = blitz.error ?? itens.error ?? pessoas.error;
  if (falha) throw falha;
  if (!blitz.data) throw new ErroValidacao("Blitz não encontrada.", 404);
  const caminhos = [
    ...new Set<string>([
      ...((blitz.data.fotos ?? []) as string[]),
      ...[...(itens.data ?? []), ...(pessoas.data ?? [])].map((linha) => linha.foto as string),
    ]),
  ];

  const { data, error } = await db.from("blitzes").delete().eq("id", id).select("id");
  if (error) throw error;
  if (data.length === 0) throw new ErroValidacao("Blitz não encontrada.", 404);

  try {
    return resposta({ fotos: await apagarFotosSemUso(caminhos), fotosPendentes: false });
  } catch (erro) {
    console.error(`Blitz ${id} excluída, mas as fotos ficaram no armazenamento:`, erro);
    return resposta({ fotos: 0, fotosPendentes: true });
  }
}

// Apaga do bucket as fotos que nenhuma blitz usa mais. Devolve quantas saíram.
async function apagarFotosSemUso(caminhos: string[]): Promise<number> {
  const emUso = await Promise.all(
    caminhos.map(async (caminho) => {
      const usos = await Promise.all([
        db.from("blitzes").select("id").contains("fotos", JSON.stringify([caminho])).limit(1),
        db.from("blitz_itens").select("blitz_id").eq("foto", caminho).limit(1),
        db.from("blitz_epi_pessoas").select("blitz_id").eq("foto", caminho).limit(1),
      ]);
      for (const uso of usos) if (uso.error) throw uso.error;
      return usos.some((uso) => (uso.data ?? []).length > 0);
    }),
  );
  const livres = caminhos.filter((_, indice) => !emUso[indice]);
  if (livres.length === 0) return 0;
  const { data, error } = await db.storage.from(BUCKET_EVIDENCIAS).remove(livres);
  if (error) throw error;
  return data.length;
}

// ---------- Controle de pendências ----------

const MENSAGEM_SEM_MIGRACAO =
  "O controle de pendências ainda não está ativo no banco. Rode a migração 20261106100000_pendencias_resolvidas.sql no Supabase.";

// Coluna inexistente: a migração do controle ainda não foi rodada.
function colunaAusente(erro: { code?: string } | null): boolean {
  return erro?.code === "42703" || erro?.code === "PGRST204";
}

const TAMANHO_PAGINA_PENDENCIAS = 1000;
const LOTE_BLITZES_PENDENCIAS = 200;

interface LinhaPessoaPendente {
  id: number;
  blitz_id: number;
  item_id: number;
  colaborador: string;
  status: "troca" | "faltante";
  quantidade?: number;
  foto?: string | null;
  resolvido_em: string | null;
  resolvido_por: string | null;
}

interface LinhaItemPendente {
  blitz_id: number;
  item_id: number;
  status: "nao_ok" | "faltante";
  observacao: string | null;
  quantidade_exigida: number;
  quantidade_encontrada: number;
  quantidade_nao_conforme: number;
  foto?: string | null;
  resolvido_em: string | null;
  resolvido_por: string | null;
}

// Todas as Trocas e Faltantes já registrados, em aberto ou resolvidos, do mais recente para o mais antigo.
// A mesma pendência vista em blitz diferentes da equipe conta uma vez só (ver server/pendencias.ts).
export async function carregarPendencias(): Promise<Pendencia[]> {
  return semRepetidas(await carregarOcorrencias()).sort(
    (a, b) =>
      b.data.localeCompare(a.data) ||
      a.prefixo.localeCompare(b.prefixo) ||
      a.descricao.localeCompare(b.descricao) ||
      (a.colaborador ?? "").localeCompare(b.colaborador ?? ""),
  );
}

// Toda Troca e todo Faltante de cada blitz, inclusive os que se repetem em blitz mais novas.
async function carregarOcorrencias(): Promise<Pendencia[]> {
  const catalogo = await obterCatalogo();
  const lerPessoas = (colunas: string) =>
    lerTodas<LinhaPessoaPendente>((de, ate) =>
      db.from("blitz_epi_pessoas").select(colunas).neq("status", "ok").order("id").range(de, ate),
    );
  const colunasPessoa = "id, blitz_id, item_id, colaborador, status, resolvido_em, resolvido_por";
  // Sem a migração da quantidade ou da foto a coluna não existe: lê sem ela (1 unidade por pendência, sem foto).
  let leituraPessoas = await lerPessoas(`${colunasPessoa}, quantidade, foto`);
  if (colunaAusente(leituraPessoas.error)) leituraPessoas = await lerPessoas(`${colunasPessoa}, quantidade`);
  if (colunaAusente(leituraPessoas.error)) leituraPessoas = await lerPessoas(colunasPessoa);
  if (colunaAusente(leituraPessoas.error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO, 503);
  if (leituraPessoas.error) throw leituraPessoas.error;
  const pessoas = leituraPessoas.data;

  const colunasItem =
    "blitz_id, item_id, status, observacao, quantidade_exigida, quantidade_encontrada, quantidade_nao_conforme, resolvido_em, resolvido_por";
  const lerItens = (colunas: string) =>
    lerTodas<LinhaItemPendente>((de, ate) =>
      db
        .from("blitz_itens")
        .select(colunas)
        .neq("status", "ok")
        .order("blitz_id")
        .order("item_id")
        .range(de, ate),
    );
  let leituraItens = await lerItens(`${colunasItem}, foto`);
  if (colunaAusente(leituraItens.error)) leituraItens = await lerItens(colunasItem);
  if (colunaAusente(leituraItens.error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO, 503);
  if (leituraItens.error) throw leituraItens.error;
  const itens = leituraItens.data;

  // O EPI de blitz do app de campo já aparece por colaborador; a linha da equipe seria uma repetição.
  const coberto = new Set(pessoas.map((linha) => `${linha.blitz_id}:${linha.item_id}`));
  const itensDaEquipe = itens.filter((linha) => !coberto.has(`${linha.blitz_id}:${linha.item_id}`));

  const idsBlitz = [...new Set([...pessoas.map((l) => l.blitz_id), ...itensDaEquipe.map((l) => l.blitz_id)])];
  const blitzes = new Map<number, { data: string; prefixo: string; processo: string | null; inspetor: string | null }>();
  // Sem a migração do inspetor a coluna não existe: lê sem ela e o Controle mostra a blitz sem inspetor.
  let comInspetor = true;
  for (let inicio = 0; inicio < idsBlitz.length; inicio += LOTE_BLITZES_PENDENCIAS) {
    const ids = idsBlitz.slice(inicio, inicio + LOTE_BLITZES_PENDENCIAS);
    const colunas = comInspetor ? "id, data, prefixo, processo, inspetor" : "id, data, prefixo, processo";
    let leitura: { data: unknown; error: { code?: string; message?: string } | null } = await db
      .from("blitzes")
      .select(colunas)
      .in("id", ids);
    if (comInspetor && colunaAusente(leitura.error)) {
      comInspetor = false;
      leitura = await db.from("blitzes").select("id, data, prefixo, processo").in("id", ids);
    }
    if (leitura.error) throw leitura.error;
    for (const blitz of leitura.data as {
      id: number;
      data: string;
      prefixo: string;
      processo: string | null;
      inspetor?: string | null;
    }[]) {
      blitzes.set(blitz.id, {
        data: blitz.data,
        prefixo: blitz.prefixo,
        processo: blitz.processo,
        inspetor: blitz.inspetor ?? null,
      });
    }
  }

  const pendencias: Pendencia[] = [];
  const base = (blitzId: number, itemId: number) => {
    const material = catalogo.porId.get(itemId);
    const blitz = blitzes.get(blitzId);
    return {
      blitzId,
      itemId,
      descricao: material?.descricao ?? `Item ${itemId}`,
      grupo: material?.grupo ?? ("EPC" as Item["grupo"]),
      prioridade: material?.prioridade ?? false,
      prefixo: blitz?.prefixo ?? "",
      processo: blitz?.processo ?? null,
      data: blitz?.data ?? "",
      inspetor: blitz?.inspetor ?? null,
      // Preço unitário atual do catálogo; o valor da pendência é preço × quantidade.
      preco: material?.preco ?? 0,
    };
  };

  for (const linha of pessoas) {
    pendencias.push({
      ...base(linha.blitz_id, linha.item_id),
      chave: `epi:${linha.id}`,
      status: linha.status,
      quantidade: Math.max(1, linha.quantidade ?? 1),
      colaborador: linha.colaborador,
      observacao: null,
      ...(linha.foto ? { foto: { caminho: linha.foto } } : {}),
      resolvidaEm: linha.resolvido_em,
      resolvidaPor: linha.resolvido_por,
    });
  }
  for (const linha of itensDaEquipe) {
    const faltante = linha.status === "faltante";
    pendencias.push({
      ...base(linha.blitz_id, linha.item_id),
      chave: `item:${linha.blitz_id}:${linha.item_id}`,
      status: faltante ? "faltante" : "troca",
      quantidade: Math.max(1, faltante ? linha.quantidade_exigida - linha.quantidade_encontrada : linha.quantidade_nao_conforme),
      colaborador: null,
      observacao: linha.observacao,
      ...(linha.foto ? { foto: { caminho: linha.foto } } : {}),
      resolvidaEm: linha.resolvido_em,
      resolvidaPor: linha.resolvido_por,
    });
  }

  return pendencias;
}

// Blitzes da aba Blitzes: além do que foi encontrado no dia, como cada item está no Controle agora. A soma das abertas
// de todas as blitz é o total em aberto do Controle.
async function listarBlitzes(mes: string | null): Promise<BlitzResumo[]> {
  const [blitzes, ocorrencias] = await Promise.all([
    carregarBlitzes(mes),
    // Nulo enquanto a migração do controle não foi rodada: a lista sai sem a situação de agora.
    carregarOcorrencias().catch(() => null),
  ]);
  if (!ocorrencias) return assinarFotos(blitzes);

  const repetidas = repeticoes(ocorrencias);
  const chaveDe = (blitzId: number, itemId: number, colaborador: string | null) => `${blitzId}|${itemId}|${colaborador ?? ""}`;
  const porChave = new Map(ocorrencias.map((p) => [chaveDe(p.blitzId, p.itemId, p.colaborador), p]));

  return assinarFotos(
    blitzes.map((blitz) => {
      const contas = { abertas: 0, resolvidas: 0, repetidas: 0 };
      const situacao = (itemId: number, colaborador: string | null): SituacaoAtual => {
        const original = porChave.get(chaveDe(blitz.id, itemId, colaborador));
        if (!original) return {};
        // Vista de novo numa blitz mais nova: vale o que aconteceu com ela lá.
        const nova = repetidas.get(original);
        if (nova && nova.resolvidaEm === null) {
          contas.repetidas += 1;
          return { repetidaEm: nova.data };
        }
        const p = nova ?? original;
        if (p.resolvidaEm === null) {
          contas.abertas += 1;
          return {};
        }
        contas.resolvidas += 1;
        return { resolvidaEm: p.resolvidaEm, ...(p.resolvidaPor ? { resolvidaPor: p.resolvidaPor } : {}) };
      };
      const itensNaoConformes = blitz.itensNaoConformes.map((item) =>
        item.pessoas && item.pessoas.length > 0
          ? { ...item, pessoas: item.pessoas.map((pessoa) => ({ ...pessoa, ...situacao(item.itemId, pessoa.colaborador) })) }
          : { ...item, ...situacao(item.itemId, null) },
      );
      return { ...blitz, itensNaoConformes, pendencias: contas };
    }),
  );
}

type FiltroSituacao = "abertas" | "resolvidas" | "todas";

function lerFiltroPendencias(url: URL): FiltroSituacao {
  const valor = url.searchParams.get("situacao") ?? "abertas";
  if (valor !== "abertas" && valor !== "resolvidas" && valor !== "todas") {
    throw new ErroValidacao("Filtro de situação inválido.");
  }
  return valor;
}

function filtrarPendencias(todas: Pendencia[], filtro: FiltroSituacao): Pendencia[] {
  if (filtro === "abertas") return todas.filter((p) => p.resolvidaEm === null);
  if (filtro === "resolvidas") return todas.filter((p) => p.resolvidaEm !== null);
  return todas;
}

async function listarPendencias(filtro: FiltroSituacao): Promise<ListaPendencias> {
  const todas = await carregarPendencias();
  const abertas = todas.filter((p) => p.resolvidaEm === null).length;
  const lista = filtrarPendencias(todas, filtro);

  // Evidência da inspeção das blitz que aparecem na lista. Sem a migração das fotos a coluna não existe: sem evidências.
  const idsBlitz = [...new Set(lista.map((p) => p.blitzId))];
  const caminhosPorBlitz = new Map<number, string[]>();
  for (let inicio = 0; inicio < idsBlitz.length; inicio += LOTE_IDS_BLITZ) {
    const { data, error } = await db
      .from("blitzes")
      .select("id, fotos")
      .in("id", idsBlitz.slice(inicio, inicio + LOTE_IDS_BLITZ));
    if (colunaAusente(error)) break;
    if (error) throw error;
    for (const blitz of data as unknown as { id: number; fotos: unknown }[]) {
      const caminhos = (Array.isArray(blitz.fotos) ? blitz.fotos : []).filter((c): c is string => typeof c === "string");
      if (caminhos.length > 0) caminhosPorBlitz.set(blitz.id, caminhos);
    }
  }

  // Só o que vai para a tela leva links assinados: as fotos da troca e as da evidência.
  const links = await assinarCaminhos([
    ...new Set([
      ...lista.flatMap((p) => (p.foto ? [p.foto.caminho] : [])),
      ...[...caminhosPorBlitz.values()].flat(),
    ]),
  ]);
  const pendencias =
    links.size === 0
      ? lista
      : lista.map((p) => (p.foto ? { ...p, foto: { ...p.foto, url: links.get(p.foto.caminho) ?? undefined } } : p));
  const evidencias: Record<number, FotoBlitz[]> = {};
  for (const [id, caminhos] of caminhosPorBlitz) {
    evidencias[id] = caminhos.map((caminho) => ({ caminho, url: links.get(caminho) ?? undefined }));
  }
  return { pendencias, abertas, resolvidas: todas.length - abertas, evidencias };
}

// Marca como resolvida (item trocado ou entregue) ou reabre uma pendência.
async function resolverPendencia(corpo: Record<string, unknown>, usuario: UsuarioSessao): Promise<Response> {
  const chave = typeof corpo.chave === "string" ? corpo.chave : "";
  if (typeof corpo.resolvida !== "boolean") throw new ErroValidacao("Informe se a pendência foi resolvida.");
  const alteracao = corpo.resolvida
    ? { resolvido_em: new Date().toISOString(), resolvido_por: usuario.nome }
    : { resolvido_em: null, resolvido_por: null };

  const pessoa = chave.match(/^epi:(\d+)$/);
  const item = chave.match(/^item:(\d+):(\d+)$/);
  if (!pessoa && !item) throw new ErroValidacao("Pendência inválida.");

  const consulta = pessoa
    ? db.from("blitz_epi_pessoas").update(alteracao).eq("id", Number(pessoa[1])).neq("status", "ok").select("id")
    : db
        .from("blitz_itens")
        .update(alteracao)
        .eq("blitz_id", Number(item![1]))
        .eq("item_id", Number(item![2]))
        .neq("status", "ok")
        .select("blitz_id");
  const { data, error } = await consulta;
  if (colunaAusente(error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO, 503);
  if (error) throw error;
  if (data.length === 0) throw new ErroValidacao("Pendência não encontrada.", 404);
  return resposta({ chave, resolvidaEm: alteracao.resolvido_em, resolvidaPor: alteracao.resolvido_por });
}

// ---------- Importação da planilha de baixas ----------

const LOTE_RESOLUCOES = 10;

// Grava só em pendência ainda aberta, para não trocar a data de uma que alguém já resolveu.
async function gravarBaixa(chave: string, momento: string, por: string): Promise<void> {
  const alteracao = { resolvido_em: momento, resolvido_por: por };
  const pessoa = chave.match(/^epi:(\d+)$/);
  const item = chave.match(/^item:(\d+):(\d+)$/);
  const consulta = pessoa
    ? db.from("blitz_epi_pessoas").update(alteracao).eq("id", Number(pessoa[1])).is("resolvido_em", null)
    : db
        .from("blitz_itens")
        .update(alteracao)
        .eq("blitz_id", Number(item![1]))
        .eq("item_id", Number(item![2]))
        .is("resolvido_em", null);
  const { error } = await consulta;
  if (colunaAusente(error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO, 503);
  if (error) throw error;
}

// Sem "aplicar=1" só mostra o que seria resolvido; com ele, grava. O mesmo arquivo é enviado nas duas vezes.
async function importarBaixas(req: Request, url: URL, usuario: UsuarioSessao): Promise<Response> {
  let formulario: FormData;
  try {
    formulario = await req.formData();
  } catch {
    throw new ErroValidacao("Não foi possível ler o arquivo enviado.");
  }
  const arquivo = formulario.get("arquivo");
  if (!(arquivo instanceof File)) throw new ErroValidacao('Envie um arquivo .xlsx no campo "arquivo".');
  if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO) {
    throw new ErroValidacao(`O arquivo não pode passar de ${Math.round(TAMANHO_MAXIMO_IMPORTACAO / 1_000_000)} MB.`);
  }

  // O GPM continua com os prefixos antigos: a tabela do cadastro diz qual é a equipe de hoje.
  const reconhecer = reconhecedor(await listarEquipes());
  let leitura: ReturnType<typeof lerPlanilhaBaixas>;
  try {
    leitura = lerPlanilhaBaixas(new Uint8Array(await arquivo.arrayBuffer()), reconhecer);
  } catch {
    throw new ErroValidacao("Não foi possível ler a planilha. Confira se é um arquivo .xlsx válido.");
  }
  if (!leitura) {
    throw new ErroValidacao("A planilha precisa das colunas PREFIXO PAES (equipe ou colaborador), material e data_baixa.");
  }
  const total = leitura.linhas.length + leitura.invalidas.length;
  if (total > LIMITE_LINHAS_IMPORTACAO) {
    throw new ErroValidacao(`A planilha tem mais de ${LIMITE_LINHAS_IMPORTACAO} linhas. Importe em partes menores.`);
  }

  const { resolver, ignoradas } = casarBaixas(leitura.linhas, await carregarPendencias(), reconhecer);
  const aplicar = url.searchParams.get("aplicar") === "1";
  if (aplicar) {
    const por = `${usuario.nome} (planilha de baixas)`;
    for (let inicio = 0; inicio < resolver.length; inicio += LOTE_RESOLUCOES) {
      await Promise.all(resolver.slice(inicio, inicio + LOTE_RESOLUCOES).map((r) => gravarBaixa(r.chave, r.momento, por)));
    }
  }

  const resultado: ImportacaoBaixas = {
    aplicado: aplicar,
    linhas: total,
    resolver: resolver.map(({ chave: _chave, momento: _momento, ...baixa }) => baixa),
    ignoradas: [...leitura.invalidas, ...ignoradas].sort((a, b) => a.linha - b.linha),
  };
  return resposta(resultado);
}

const COLUNAS_PENDENCIAS = [
  "Data da blitz",
  "Inspetor",
  "Equipe",
  "Processo",
  "Material",
  "Grupo",
  "Prioridade",
  "Situação",
  "Quantidade",
  "Valor (R$)",
  "Colaborador",
  "Observação",
  "Controle",
  "Resolvida em",
  "Resolvida por",
] as const;

async function exportarPendencias(filtro: FiltroSituacao): Promise<Response> {
  // As de prioridade em aberto vêm primeiro, como na tela.
  const urgente = (p: Pendencia) => Number(p.prioridade && p.resolvidaEm === null);
  const lista = filtrarPendencias(await carregarPendencias(), filtro).sort((a, b) => urgente(b) - urgente(a));
  const formatarDia = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
  const linhas = lista.map((p) => ({
    "Data da blitz": formatarDia(p.data),
    Inspetor: p.inspetor ?? "",
    Equipe: p.prefixo,
    Processo: p.processo ?? "",
    Material: p.descricao,
    Grupo: p.grupo,
    Prioridade: p.prioridade ? "Sim" : "",
    Situação: p.status === "faltante" ? "Faltante" : "Troca",
    Quantidade: p.quantidade,
    "Valor (R$)": Math.round(p.preco * p.quantidade * 100) / 100,
    Colaborador: p.colaborador ?? "Equipe",
    Observação: p.observacao ?? "",
    Controle: p.resolvidaEm ? "Resolvida" : "Em aberto",
    "Resolvida em": p.resolvidaEm ? formatarDia(p.resolvidaEm) : "",
    "Resolvida por": p.resolvidaPor ?? "",
  }));
  const planilha = XLSX.utils.json_to_sheet(linhas, { header: [...COLUNAS_PENDENCIAS] });
  planilha["!cols"] = COLUNAS_PENDENCIAS.map((coluna) => ({ wch: coluna === "Material" ? 60 : Math.max(coluna.length + 2, 14) }));
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, planilha, "Pendências");
  const bytes = XLSX.write(livro, { type: "buffer", bookType: "xlsx" }) as BodyInit;
  const data = new Date().toISOString().slice(0, 10);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="pendencias-paes-${data}.xlsx"`,
    },
  });
}

// ---------- Dashboard ----------

function situacaoDasPendencias(
  contagem: { abertas: number; resolvidas: number; ultima: string | null } | null,
): Pick<RankingEquipe, "pendenciasAbertas" | "pendenciasResolvidas" | "regularizadaEm"> {
  if (!contagem) return { pendenciasAbertas: null, pendenciasResolvidas: null, regularizadaEm: null };
  return {
    pendenciasAbertas: contagem.abertas,
    pendenciasResolvidas: contagem.resolvidas,
    // Dia no horário de Brasília (o banco guarda em UTC, e uma resolução à noite cairia no dia seguinte).
    regularizadaEm:
      contagem.abertas === 0 && contagem.ultima
        ? new Date(contagem.ultima).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })
        : null,
  };
}

function mesAnteriorA(mes: string): string {
  const [ano, numero] = mes.split("-").map(Number);
  return numero === 1 ? `${ano - 1}-12` : `${ano}-${String(numero - 1).padStart(2, "0")}`;
}

// Prefixo e data de toda blitz até o fim do mês (nulo: de todas as datas), da mais antiga para a mais recente:
// a comparação com o mês anterior e a última inspeção de cada equipe.
async function historicoDeBlitzes(mes: string | null): Promise<{ prefixo: string; data: string }[]> {
  const { data, error } = await lerTodas<{ prefixo: string; data: string }>((de, ate) => {
    const consulta = db.from("blitzes").select("prefixo, data");
    return (mes ? consulta.lt("data", intervaloDoMes(mes).fim) : consulta).order("data").order("id").range(de, ate);
  });
  if (error) throw error;
  return data;
}

// Um mês, ou todas as datas de uma vez (mes nulo).
async function montarDashboard(mes: string | null): Promise<Dashboard> {
  const [blitzes, equipes, historico, pendencias] = await Promise.all([
    carregarBlitzes(mes),
    listarEquipes(),
    historicoDeBlitzes(mes),
    // Nulo enquanto a migração do controle não foi rodada: o dashboard continua funcionando sem o número.
    carregarPendencias().catch(() => null),
  ]);

  const porEquipe = new Map<string, BlitzResumo[]>();
  for (const blitz of blitzes) {
    const lista = porEquipe.get(blitz.prefixo) ?? [];
    lista.push(blitz);
    porEquipe.set(blitz.prefixo, lista);
  }

  // Situação das pendências por equipe, de qualquer blitz: o que ainda está em aberto e o que já foi resolvido no Controle.
  const pendenciasPorEquipe = new Map<string, { abertas: number; resolvidas: number; ultima: string | null }>();
  const prioritariasPorEquipe = new Map<string, number>();
  for (const p of pendencias ?? []) {
    const atual = pendenciasPorEquipe.get(p.prefixo) ?? { abertas: 0, resolvidas: 0, ultima: null };
    if (p.resolvidaEm === null && p.prioridade) prioritariasPorEquipe.set(p.prefixo, (prioritariasPorEquipe.get(p.prefixo) ?? 0) + 1);
    if (p.resolvidaEm === null) atual.abertas += 1;
    else {
      atual.resolvidas += 1;
      if (atual.ultima === null || p.resolvidaEm > atual.ultima) atual.ultima = p.resolvidaEm;
    }
    pendenciasPorEquipe.set(p.prefixo, atual);
  }

  // Em ordem de data: a última gravada é a mais recente.
  const ultimaDeTodas = new Map(historico.map((blitz) => [blitz.prefixo, blitz.data]));
  const mesAnterior = mes ? mesAnteriorA(mes) : null;
  const doMesAnterior = mesAnterior ? historico.filter((blitz) => blitz.data.startsWith(mesAnterior)) : [];

  const ranking: RankingEquipe[] = equipes.map((equipe) => {
    // blitzes chegam em ordem decrescente de data: a primeira é a mais recente
    const lista = porEquipe.get(equipe.prefixo) ?? [];
    const ultima = lista[0];
    // O EPI é registrado por colaborador, então a equipe pode ter várias blitz no mesmo dia: vale o dia todo.
    const doUltimoDia = ultima ? lista.filter((blitz) => blitz.data === ultima.data) : [];
    const escopos = new Set(doUltimoDia.map((blitz) => blitz.escopo));
    const ultimoEscopo: EscopoBlitz | null = ultima
      ? escopos.size === 1
        ? ultima.escopo
        : "todos"
      : null;
    return {
      prefixo: equipe.prefixo,
      tipoId: equipe.tipoId,
      processo: equipe.processo,
      base: equipe.base,
      blitzes: lista.length,
      ultimaData: ultima?.data ?? null,
      ultimaDeTodas: ultimaDeTodas.get(equipe.prefixo) ?? null,
      conforme: ultima ? doUltimoDia.every((blitz) => blitz.conforme) : null,
      ultimoEscopo,
      prioritarias: prioritariasPorEquipe.get(equipe.prefixo) ?? 0,
      ...situacaoDasPendencias(pendencias ? (pendenciasPorEquipe.get(equipe.prefixo) ?? { abertas: 0, resolvidas: 0, ultima: null }) : null),
    };
  });

  const participantes = ranking
    .filter((equipe) => equipe.blitzes > 0)
    .sort((a, b) => b.blitzes - a.blitzes || a.prefixo.localeCompare(b.prefixo));
  const naoParticipantes = ranking
    .filter((equipe) => equipe.blitzes === 0)
    .sort((a, b) => a.prefixo.localeCompare(b.prefixo));

  // O que está em aberto no Controle agora, de qualquer mês, por material.
  const abertas = (pendencias ?? []).filter((p) => p.resolvidaEm === null);
  const porMaterial = new Map<number, MaterialEmFalta & { prefixos: Set<string> }>();
  for (const p of abertas) {
    const material = porMaterial.get(p.itemId) ?? {
      itemId: p.itemId,
      descricao: p.descricao,
      grupo: p.grupo,
      prioridade: p.prioridade,
      itens: 0,
      unidades: 0,
      equipes: 0,
      prefixos: new Set<string>(),
    };
    material.itens += 1;
    material.unidades += p.quantidade;
    material.prefixos.add(p.prefixo);
    porMaterial.set(p.itemId, material);
  }
  const materiais = [...porMaterial.values()]
    .map(({ prefixos, ...material }) => ({ ...material, equipes: prefixos.size }))
    .sort((a, b) => Number(b.prioridade) - Number(a.prioridade) || b.itens - a.itens || b.unidades - a.unidades || a.descricao.localeCompare(b.descricao));

  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const limite = new Date(Date.parse(hoje) - DIAS_PENDENCIA_ANTIGA * 86_400_000).toISOString().slice(0, 10);
  const doPeriodo = (pendencias ?? []).filter((p) => !mes || p.data.startsWith(mes));

  return {
    mes,
    desde: historico[0]?.data ?? null,
    totalBlitzes: blitzes.length,
    equipesParticipantes: participantes.length,
    equipesTotais: equipes.length,
    anterior: mesAnterior
      ? {
          mes: mesAnterior,
          blitzes: doMesAnterior.length,
          equipes: new Set(doMesAnterior.map((blitz) => blitz.prefixo)).size,
        }
      : null,
    pendencias: pendencias
      ? {
          abertas: abertas.length,
          equipes: new Set(abertas.map((p) => p.prefixo)).size,
          antigas: abertas.filter((p) => p.data.slice(0, 10) < limite).length,
          encontradas: doPeriodo.length,
          resolvidas: doPeriodo.filter((p) => p.resolvidaEm !== null).length,
          prioridade: alertaDePrioridade(pendencias),
        }
      : null,
    participantes,
    naoParticipantes,
    materiais,
  };
}

// ---------- Usuários (só administrador) ----------

const COLUNAS_USUARIO = "id, login, nome, admin, ativo, proprietario, criado_em";

const MENSAGEM_SEM_PERFIL =
  "A página Usuários ainda não está ativa no banco. Rode as migrações 20261107100000_usuarios_perfil.sql e 20261107120000_usuarios_proprietario.sql no Supabase.";

interface LinhaUsuarioCompleta {
  id: number;
  login: string;
  nome: string;
  admin: boolean;
  ativo: boolean;
  proprietario: boolean;
  criado_em: string;
}

function paraUsuarioGerenciado(linha: LinhaUsuarioCompleta): UsuarioGerenciado {
  return {
    id: linha.id,
    login: linha.login,
    nome: linha.nome,
    admin: linha.admin || linha.proprietario,
    proprietario: linha.proprietario,
    ativo: linha.ativo,
    criadoEm: linha.criado_em,
  };
}

function loginDeUsuarioValido(bruto: unknown): string {
  const login = typeof bruto === "string" ? bruto.trim().toLowerCase() : "";
  if (!/^[a-z0-9._@+-]{3,120}$/.test(login)) {
    throw new ErroValidacao("Login inválido. Use de 3 a 120 caracteres: letras, números e . _ @ + -");
  }
  return login;
}

function nomeDeUsuarioValido(bruto: unknown): string {
  const nome = typeof bruto === "string" ? bruto.trim().replace(/\s+/g, " ") : "";
  if (nome.length < 2 || nome.length > 120) throw new ErroValidacao("Informe o nome, com 2 a 120 caracteres.");
  return nome;
}

function senhaDeUsuarioValida(bruto: unknown): string {
  if (typeof bruto !== "string" || bruto.length < 8 || bruto.length > 128) {
    throw new ErroValidacao("A senha precisa ter de 8 a 128 caracteres.");
  }
  return bruto;
}

function booleanoOpcional(corpo: Record<string, unknown>, campo: string): boolean | undefined {
  const valor = corpo[campo];
  if (valor === undefined) return undefined;
  if (typeof valor !== "boolean") throw new ErroValidacao(`Valor inválido para "${campo}".`);
  return valor;
}

// Senha gerada: 12 caracteres sem os que se confundem (0 O 1 l I), em grupos de quatro para ditar ou digitar.
function gerarSenha(): string {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const caracteres = Array.from({ length: 12 }, () => alfabeto[randomInt(alfabeto.length)]);
  return [caracteres.slice(0, 4), caracteres.slice(4, 8), caracteres.slice(8, 12)].map((g) => g.join("")).join("-");
}

async function carregarUsuario(id: number): Promise<LinhaUsuarioCompleta> {
  const { data, error } = await db.from("usuarios").select(COLUNAS_USUARIO).eq("id", id).maybeSingle();
  if (error?.code === "42703") throw new ErroValidacao(MENSAGEM_SEM_PERFIL, 503);
  if (error) throw error;
  if (!data) throw new ErroValidacao("Usuário não encontrado.", 404);
  return data as unknown as LinhaUsuarioCompleta;
}

async function listarUsuarios(): Promise<Response> {
  const { data, error } = await lerTodas<LinhaUsuarioCompleta>((de, ate) =>
    db.from("usuarios").select(COLUNAS_USUARIO).order("nome").order("id").range(de, ate),
  );
  if (error?.code === "42703") throw new ErroValidacao(MENSAGEM_SEM_PERFIL, 503);
  if (error) throw error;
  return resposta(data.map(paraUsuarioGerenciado));
}

async function criarUsuario(corpo: Record<string, unknown>): Promise<Response> {
  const login = loginDeUsuarioValido(corpo.login);
  const nome = nomeDeUsuarioValido(corpo.nome);
  const senha = senhaDeUsuarioValida(corpo.senha);
  const admin = booleanoOpcional(corpo, "admin") ?? false;

  const { data, error } = await db
    .from("usuarios")
    .insert({ login, nome, senha_hash: await Bun.password.hash(senha), admin, ativo: true })
    .select(COLUNAS_USUARIO)
    .single();
  if (error?.code === "23505") throw new ErroValidacao("Já existe um usuário com este login.", 409);
  if (error?.code === "42703") throw new ErroValidacao(MENSAGEM_SEM_PERFIL, 503);
  if (error) throw error;
  return resposta(paraUsuarioGerenciado(data as unknown as LinhaUsuarioCompleta), 201);
}

// Edita nome, login, perfil e situação. A senha tem rota própria.
async function atualizarUsuario(id: number, corpo: Record<string, unknown>, quemEdita: UsuarioSessao): Promise<Response> {
  const alvo = await carregarUsuario(id);
  const nome = corpo.nome !== undefined ? nomeDeUsuarioValido(corpo.nome) : alvo.nome;
  const login = corpo.login !== undefined ? loginDeUsuarioValido(corpo.login) : alvo.login;
  const admin = booleanoOpcional(corpo, "admin") ?? alvo.admin;
  const ativo = booleanoOpcional(corpo, "ativo") ?? alvo.ativo;

  // O proprietário não perde o perfil nem o acesso por esta página, nem por ele mesmo.
  if (alvo.proprietario && (!admin || !ativo)) {
    throw new ErroValidacao("O proprietário não pode ser rebaixado nem desativado.", 409);
  }
  if (alvo.proprietario && id !== quemEdita.id) {
    throw new ErroValidacao("O proprietário só pode ser alterado por ele mesmo.", 409);
  }

  const { data, error } = await db
    .from("usuarios")
    .update({ nome, login, admin, ativo })
    .eq("id", id)
    .select(COLUNAS_USUARIO)
    .single();
  if (error?.code === "23505") throw new ErroValidacao("Já existe um usuário com este login.", 409);
  if (error) throw error;

  // Desativar derruba as sessões abertas na hora.
  if (alvo.ativo && !ativo) await encerrarSessoesDoUsuario(id);
  return resposta(paraUsuarioGerenciado(data as unknown as LinhaUsuarioCompleta));
}

// Define a nova senha informada ou gera uma. A senha gerada volta uma única vez, na resposta.
async function redefinirSenhaUsuario(
  id: number,
  corpo: Record<string, unknown>,
  quemEdita: UsuarioSessao,
  tokenAtual: string | null,
): Promise<Response> {
  const gerar = corpo.gerar === true;
  const senha = gerar ? gerarSenha() : senhaDeUsuarioValida(corpo.senha);
  const alvo = await carregarUsuario(id);
  // Com mais de um proprietário, um não pode trocar a senha do outro e assumir a conta.
  if (alvo.proprietario && id !== quemEdita.id) {
    throw new ErroValidacao("A senha de um proprietário só pode ser redefinida por ele mesmo.", 409);
  }

  const { error } = await db.from("usuarios").update({ senha_hash: await Bun.password.hash(senha) }).eq("id", id);
  if (error) throw error;

  // Quem perdeu a senha antiga não pode continuar logado com ela. Na própria conta, a sessão atual é mantida.
  await encerrarSessoesDoUsuario(id, id === quemEdita.id ? tokenAtual : null);
  return resposta({ senha: gerar ? senha : null });
}

async function excluirUsuario(id: number, quemEdita: UsuarioSessao): Promise<Response> {
  if (id === quemEdita.id) throw new ErroValidacao("Você não pode excluir a sua própria conta.", 409);
  const alvo = await carregarUsuario(id);
  if (alvo.proprietario) throw new ErroValidacao("O proprietário não pode ser excluído.", 409);
  // As sessões do usuário saem junto (chave estrangeira com exclusão em cascata).
  const { error } = await db.from("usuarios").delete().eq("id", id);
  if (error) throw error;
  return semConteudo();
}

// ---------- Autenticação ----------

function respostaComSessao(usuario: UsuarioSessao, token: string, seguro: boolean): Response {
  return Response.json(usuario, {
    headers: { "Set-Cookie": cabecalhoCookie(token, seguro) },
  });
}

async function entrar(req: Request, url: URL): Promise<Response> {
  const corpo = await lerJson<{ login?: unknown; senha?: unknown }>(req);
  const login = typeof corpo.login === "string" ? corpo.login.trim() : "";
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  if (!login || !senha) throw new ErroValidacao("Informe login e senha.");

  if (loginBloqueado(login)) {
    throw new ErroValidacao("Muitas tentativas. Aguarde 15 minutos e tente de novo.", 429);
  }

  const usuario = await verificarCredenciais(login, senha);
  if (!usuario) {
    registrarFalhaLogin(login);
    throw new ErroValidacao("Login ou senha inválidos.", 401);
  }

  limparFalhasLogin(login);
  const token = await criarSessao(usuario.id);
  return respostaComSessao(usuario, token, url.protocol === "https:");
}

async function sair(req: Request, url: URL): Promise<Response> {
  const token = lerTokenDoCookie(req.headers.get("cookie"));
  if (token) await encerrarSessao(token);
  return new Response(null, {
    status: 204,
    headers: { "Set-Cookie": cabecalhoCookie("", url.protocol === "https:", true) },
  });
}

// ---------- Roteamento ----------

export async function tratarApi(req: Request, url: URL): Promise<Response> {
  const caminho = url.pathname.replace(/\/+$/, "");
  const metodo = req.method;

  if (metodo === "POST" && caminho === "/api/auth/login") return entrar(req, url);
  if (metodo === "POST" && caminho === "/api/auth/logout") return sair(req, url);
  if (metodo === "GET" && caminho === "/api/auth/me") {
    const usuario = await usuarioDaSessao(lerTokenDoCookie(req.headers.get("cookie")));
    if (!usuario) throw new ErroValidacao("Sessão não iniciada.", 401);
    return resposta(usuario);
  }

  // App de campo (/campo): sem login. Só lê o prefixo, o tipo e o processo das equipes e grava blitz.
  if (metodo === "GET" && caminho === "/api/campo/equipes") return resposta(await listarEquipesCampo());
  if (metodo === "GET" && caminho === "/api/campo/materiais") {
    const [catalogo, naoSeAplica] = await Promise.all([obterCatalogo(), aceitaNaoSeAplica()]);
    return resposta({ ...catalogoParaCampo(catalogo), naoSeAplica });
  }
  if (metodo === "GET" && caminho === "/api/campo/colaboradores") return resposta(await listarColaboradoresAprovados());
  if (metodo === "POST" && caminho === "/api/campo/colaboradores") {
    limitarEnviosCampo(req);
    return solicitarColaborador(await lerJson(req));
  }
  if (metodo === "POST" && caminho === "/api/campo/foto") {
    limitarEnviosCampo(req);
    return receberFoto(req, url.searchParams.get("id"));
  }
  if (metodo === "POST" && caminho === "/api/campo/blitz") {
    limitarEnviosCampo(req);
    return registrarBlitz(await lerJson<Partial<NovaBlitz>>(req), origemPublica(req, url));
  }
  const matchFoto = caminho.match(/^\/api\/foto\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jpg$/);
  if (metodo === "GET" && matchFoto) return abrirFoto(matchFoto[1]);

  // Daqui em diante, toda rota exige sessão válida.
  const usuario = await usuarioDaSessao(lerTokenDoCookie(req.headers.get("cookie")));
  if (!usuario) {
    throw new ErroValidacao("Sessão expirada. Entre novamente.", 401);
  }

  // Quem só consulta (perfil Usuário) não altera nada. O servidor recusa; esconder botões no painel não basta.
  if (metodo !== "GET" && !usuario.admin) {
    throw new ErroValidacao("Seu perfil é só de consulta. Peça a um administrador para fazer esta alteração.", 403);
  }

  // Página Usuários: só o proprietário. A conferência é do servidor; esconder a aba no painel não basta.
  if (caminho === "/api/usuarios" || caminho.startsWith("/api/usuarios/")) {
    if (!usuario.proprietario) throw new ErroValidacao("Acesso restrito ao proprietário.", 403);
    if (caminho === "/api/usuarios") {
      if (metodo === "GET") return listarUsuarios();
      if (metodo === "POST") return criarUsuario(await lerJson(req));
    }
    const matchUsuario = caminho.match(/^\/api\/usuarios\/(\d+)(\/senha)?$/);
    if (matchUsuario) {
      const id = Number(matchUsuario[1]);
      if (matchUsuario[2]) {
        if (metodo === "POST") {
          return redefinirSenhaUsuario(id, await lerJson(req), usuario, lerTokenDoCookie(req.headers.get("cookie")));
        }
      } else {
        if (metodo === "PUT") return atualizarUsuario(id, await lerJson(req), usuario);
        if (metodo === "DELETE") return excluirUsuario(id, usuario);
      }
    }
  }

  // Estoque: só o proprietário. A conferência é do servidor; esconder a seta no painel não basta.
  if (caminho === "/api/estoque" || caminho.startsWith("/api/estoque/")) {
    if (!usuario.proprietario) throw new ErroValidacao("Acesso restrito ao proprietário.", 403);
    if (metodo === "GET" && caminho === "/api/estoque") return resposta(await obterEstoque());
    // Toda alteração devolve o estoque inteiro, para a tela não ficar com contas de antes.
    const matchItemEstoque = caminho.match(/^\/api\/estoque\/itens\/(\d+)$/);
    if (metodo === "POST" && caminho === "/api/estoque/itens") await criarItemEstoque(await lerJson(req), usuario.nome);
    else if (metodo === "PUT" && matchItemEstoque) {
      await atualizarItemEstoque(Number(matchItemEstoque[1]), await lerJson(req), usuario.nome);
    } else if (metodo === "PUT" && caminho === "/api/estoque/minimos") await gravarMinimos(await lerJson(req), usuario.nome);
    else if (metodo === "POST" && caminho === "/api/estoque/saldo") await importarSaldo(await lerJson(req), usuario.nome);
    else if (metodo === "POST" && caminho === "/api/estoque/consumo") await importarConsumo(await lerJson(req), usuario.nome);
    else if (metodo === "POST" && caminho === "/api/estoque/pedidos") await registrarPedido(await lerJson(req), usuario.nome);
    else if (metodo === "PUT" && caminho === "/api/estoque/pedidos") await andarPedidos(await lerJson(req));
    else throw new ErroValidacao("Rota não encontrada.", 404);
    return resposta(await obterEstoque());
  }

  // Catálogo de materiais: qualquer usuário lê; só administrador altera (a regra de consulta acima já barra os outros).
  if (metodo === "GET" && caminho === "/api/materiais") {
    const catalogo = await obterCatalogo();
    return resposta({ tipos: catalogo.tipos, itens: catalogo.itens, versao: catalogo.versao, noBanco: catalogo.noBanco });
  }
  if (metodo === "POST" && caminho === "/api/materiais/itens") {
    return resposta(await criarItem(validarDadosItem(await lerJson(req))), 201);
  }
  const matchItem = caminho.match(/^\/api\/materiais\/itens\/(\d+)(\/restaurar)?$/);
  if (matchItem) {
    const id = Number(matchItem[1]);
    if (matchItem[2]) {
      if (metodo === "POST") return resposta(await restaurarItem(id));
    } else {
      if (metodo === "PUT") return resposta(await atualizarItem(id, validarDadosItem(await lerJson(req))));
      if (metodo === "DELETE") return resposta(await removerItem(id));
    }
  }

  if (metodo === "GET" && caminho === "/api/colaboradores") return listarColaboradores(url.searchParams.get("status"));
  if (metodo === "POST" && caminho === "/api/colaboradores/importar") return importarColaboradores(req);
  const matchColaborador = caminho.match(/^\/api\/colaboradores\/(\d+)$/);
  if (matchColaborador) {
    const id = Number(matchColaborador[1]);
    if (metodo === "PUT") return atualizarColaborador(id, await lerJson(req));
    if (metodo === "DELETE") return removerColaborador(id);
  }

  if (caminho === "/api/contatos") {
    if (metodo === "GET") return resposta(await listarContatos());
    if (metodo === "PUT") return resposta(await salvarContato(await lerJson(req)));
  }

  if (metodo === "GET" && caminho === "/api/equipes/exportar") return exportarEquipes();
  if (metodo === "POST" && caminho === "/api/equipes/importar") return importarEquipes(req);
  if (metodo === "POST" && caminho === "/api/equipes/lote") return alterarEquipesEmLote(await lerJson(req));

  if (caminho === "/api/equipes") {
    if (metodo === "GET") return resposta(await listarEquipes());
    if (metodo === "POST") return criarEquipe(await lerJson(req));
  }

  const matchEquipe = caminho.match(/^\/api\/equipes\/(.+)$/);
  if (matchEquipe) {
    const prefixo = decodeURIComponent(matchEquipe[1]).toUpperCase();
    if (metodo === "PUT") return atualizarEquipe(prefixo, await lerJson(req));
    if (metodo === "DELETE") return removerEquipe(prefixo);
  }

  // A blitz é registrada só pelo app de campo (/api/campo/blitz). O painel apenas consulta e exclui.
  if (caminho === "/api/blitz" && metodo === "GET") return resposta(await listarBlitzes(lerPeriodo(url)));

  const matchBlitz = caminho.match(/^\/api\/blitz\/(\d+)$/);
  if (matchBlitz && metodo === "DELETE") return removerBlitz(Number(matchBlitz[1]));

  const matchItensDaBlitz = caminho.match(/^\/api\/blitz\/(\d+)\/itens$/);
  if (matchItensDaBlitz && metodo === "GET") return resposta(await listarItensDaBlitz(Number(matchItensDaBlitz[1])));

  if (metodo === "GET" && caminho === "/api/pendencias") return resposta(await listarPendencias(lerFiltroPendencias(url)));
  if (metodo === "GET" && caminho === "/api/pendencias/prioridade") return resposta(alertaDePrioridade(await carregarPendencias()));
  if (metodo === "GET" && caminho === "/api/pendencias/exportar") return exportarPendencias(lerFiltroPendencias(url));
  if (metodo === "POST" && caminho === "/api/pendencias/resolver") return resolverPendencia(await lerJson(req), usuario);
  if (metodo === "POST" && caminho === "/api/pendencias/importar-baixas") return importarBaixas(req, url, usuario);

  if (metodo === "GET" && caminho === "/api/dashboard") return resposta(await montarDashboard(lerPeriodo(url)));

  throw new ErroValidacao("Rota não encontrada.", 404);
}
