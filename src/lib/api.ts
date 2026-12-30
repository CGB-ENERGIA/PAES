import type {
  AlertaPrioridade,
  BlitzResumo,
  CampoEmLote,
  Dashboard,
  DadosEquipe,
  DadosNovoUsuario,
  Equipe,
  FiltroPendencias,
  ListaPendencias,
  DadosItem,
  ItemCatalogo,
  ItemVerificado,
  MateriaisCatalogo,
  UsuarioGerenciado,
  Colaborador,
  ResultadoImportacaoColaboradores,
  ResultadoImportacaoEquipes,
  ImportacaoBaixas,
  ListaContatos,
} from "./tipos";
import type {
  AndamentoDoPedido,
  ConsumoDoMes,
  DadosEstoque,
  DadosItemEstoque,
  ImportacaoSaldo,
  NovoPedido,
  OrigemMinimo,
  Regras,
} from "./estoque";
import { encerrarSessaoLocal, type Usuario } from "./sessao.svelte";
import { iniciarChamada, terminarChamada } from "./carregamento.svelte";

export class ErroApi extends Error {
  status?: number;
}

// Sem resposta do servidor (sem sinal, servidor fora do ar). Diferente de um erro de validação.
export class ErroSemConexao extends ErroApi {}

const MENSAGEM_SEM_CONEXAO = "Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.";

// Toda chamada à API passa por aqui, e a barra de carregamento no topo acompanha as que estão em andamento.
async function requisitar<T>(caminho: string, init?: RequestInit): Promise<T> {
  iniciarChamada();
  try {
    return await requisitarSemContagem<T>(caminho, init);
  } finally {
    terminarChamada();
  }
}

async function requisitarSemContagem<T>(caminho: string, init?: RequestInit): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(caminho, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ErroSemConexao(MENSAGEM_SEM_CONEXAO);
  }

  if (resposta.status === 204) return undefined as T;

  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    // Sessão expirada em qualquer tela volta para o login. Erros de senha não passam por aqui.
    if (resposta.status === 401 && caminho !== "/api/auth/login") encerrarSessaoLocal();
    // Um 5xx sem corpo JSON costuma ser o proxy sem o servidor da API por trás.
    if (corpo === null) throw new ErroSemConexao(MENSAGEM_SEM_CONEXAO);
    const erro = new ErroApi(corpo.erro ?? "Não foi possível concluir a operação.");
    erro.status = resposta.status;
    throw erro;
  }
  return corpo as T;
}

// Baixa um arquivo binário (não JSON): a planilha de equipes.
async function baixar(caminho: string): Promise<Blob> {
  let resposta: Response;
  try {
    resposta = await fetch(caminho);
  } catch {
    throw new ErroSemConexao(MENSAGEM_SEM_CONEXAO);
  }
  if (!resposta.ok) {
    if (resposta.status === 401) encerrarSessaoLocal();
    const corpo = await resposta.json().catch(() => null);
    if (corpo === null) throw new ErroSemConexao(MENSAGEM_SEM_CONEXAO);
    const erro = new ErroApi(corpo.erro ?? "Não foi possível baixar o arquivo.");
    erro.status = resposta.status;
    throw erro;
  }
  return resposta.blob();
}

// Envia um arquivo (multipart), diferente do JSON que o resto da API usa.
async function enviarArquivo<T>(caminho: string, campo: string, arquivo: File): Promise<T> {
  const corpoFormulario = new FormData();
  corpoFormulario.append(campo, arquivo);
  let resposta: Response;
  try {
    resposta = await fetch(caminho, { method: "POST", body: corpoFormulario });
  } catch {
    throw new ErroSemConexao(MENSAGEM_SEM_CONEXAO);
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    if (resposta.status === 401) encerrarSessaoLocal();
    if (corpo === null) throw new ErroSemConexao(MENSAGEM_SEM_CONEXAO);
    const erro = new ErroApi(corpo.erro ?? "Não foi possível enviar o arquivo.");
    erro.status = resposta.status;
    throw erro;
  }
  return corpo as T;
}

export const api = {
  entrar: (login: string, senha: string) =>
    requisitar<Usuario>("/api/auth/login", { method: "POST", body: JSON.stringify({ login, senha }) }),
  sair: () => requisitar<void>("/api/auth/logout", { method: "POST" }),
  eu: () => requisitar<Usuario>("/api/auth/me"),

  materiais: () => requisitar<MateriaisCatalogo>("/api/materiais"),
  criarItem: (dados: DadosItem) =>
    requisitar<ItemCatalogo>("/api/materiais/itens", { method: "POST", body: JSON.stringify(dados) }),
  atualizarItem: (id: number, dados: DadosItem) =>
    requisitar<ItemCatalogo>(`/api/materiais/itens/${id}`, { method: "PUT", body: JSON.stringify(dados) }),
  removerItem: (id: number) => requisitar<ItemCatalogo>(`/api/materiais/itens/${id}`, { method: "DELETE" }),
  restaurarItem: (id: number) =>
    requisitar<ItemCatalogo>(`/api/materiais/itens/${id}/restaurar`, { method: "POST", body: "{}" }),

  equipes: () => requisitar<Equipe[]>("/api/equipes"),
  criarEquipe: (equipe: DadosEquipe & { prefixo: string }) =>
    requisitar<Equipe>("/api/equipes", { method: "POST", body: JSON.stringify(equipe) }),
  atualizarEquipe: (prefixo: string, dados: DadosEquipe) =>
    requisitar<Equipe>(`/api/equipes/${encodeURIComponent(prefixo)}`, {
      method: "PUT",
      body: JSON.stringify(dados),
    }),
  // Muda só este campo, em todas as equipes da lista; devolve as equipes como ficaram.
  alterarEquipes: (prefixos: string[], campo: CampoEmLote, valor: string | null) =>
    requisitar<Equipe[]>("/api/equipes/lote", { method: "POST", body: JSON.stringify({ prefixos, campo, valor }) }),
  removerEquipe: (prefixo: string) =>
    requisitar<void>(`/api/equipes/${encodeURIComponent(prefixo)}`, { method: "DELETE" }),
  exportarEquipes: () => baixar("/api/equipes/exportar"),
  importarEquipes: (arquivo: File) =>
    enviarArquivo<ResultadoImportacaoEquipes>("/api/equipes/importar", "arquivo", arquivo),

  // Planilha de baixas: sem aplicar devolve só a prévia; com aplicar, resolve as pendências.
  importarBaixas: (arquivo: File, aplicar: boolean) =>
    enviarArquivo<ImportacaoBaixas>(`/api/pendencias/importar-baixas?aplicar=${aplicar ? 1 : 0}`, "arquivo", arquivo),

  colaboradores: () => requisitar<Colaborador[]>("/api/colaboradores"),
  aprovarColaborador: (id: number) =>
    requisitar<void>(`/api/colaboradores/${id}`, { method: "PUT", body: JSON.stringify({ status: "aprovado" }) }),
  recusarColaborador: (id: number) => requisitar<void>(`/api/colaboradores/${id}`, { method: "DELETE" }),
  // WhatsApp de quem recebe os avisos de pendência das equipes.
  contatos: () => requisitar<ListaContatos>("/api/contatos"),
  salvarContato: (nome: string, telefone: string) =>
    requisitar<{ telefone: string | null }>("/api/contatos", { method: "PUT", body: JSON.stringify({ nome, telefone }) }),
  importarColaboradores: (arquivo: File) =>
    enviarArquivo<ResultadoImportacaoColaboradores>("/api/colaboradores/importar", "arquivo", arquivo),

  // mes nulo = todos os meses.
  // Um mês (AAAA-MM) ou "todos".
  blitzes: (mes: string) => requisitar<BlitzResumo[]>(`/api/blitz?mes=${mes}`),
  // Tudo o que a blitz verificou, inclusive o que estava OK.
  itensDaBlitz: (id: number) => requisitar<ItemVerificado[]>(`/api/blitz/${id}/itens`),
  removerBlitz: (id: number) =>
    requisitar<{ fotos: number; fotosPendentes: boolean }>(`/api/blitz/${id}`, { method: "DELETE" }),

  pendenciasDePrioridade: () => requisitar<AlertaPrioridade>("/api/pendencias/prioridade"),
  pendencias: (situacao: FiltroPendencias) => requisitar<ListaPendencias>(`/api/pendencias?situacao=${situacao}`),
  resolverPendencia: (chave: string, resolvida: boolean) =>
    requisitar<{ chave: string; resolvidaEm: string | null; resolvidaPor: string | null }>("/api/pendencias/resolver", {
      method: "POST",
      body: JSON.stringify({ chave, resolvida }),
    }),
  exportarPendencias: (situacao: FiltroPendencias) => baixar(`/api/pendencias/exportar?situacao=${situacao}`),

  usuarios: () => requisitar<UsuarioGerenciado[]>("/api/usuarios"),
  criarUsuario: (dados: DadosNovoUsuario) =>
    requisitar<UsuarioGerenciado>("/api/usuarios", { method: "POST", body: JSON.stringify(dados) }),
  atualizarUsuario: (id: number, dados: Partial<Pick<UsuarioGerenciado, "nome" | "login" | "admin" | "ativo">>) =>
    requisitar<UsuarioGerenciado>(`/api/usuarios/${id}`, { method: "PUT", body: JSON.stringify(dados) }),
  redefinirSenha: (id: number, opcao: { senha: string } | { gerar: true }) =>
    requisitar<{ senha: string | null }>(`/api/usuarios/${id}/senha`, { method: "POST", body: JSON.stringify(opcao) }),
  excluirUsuario: (id: number) => requisitar<void>(`/api/usuarios/${id}`, { method: "DELETE" }),

  // Estoque (só o proprietário). Toda alteração devolve o estoque já atualizado.
  estoque: () => requisitar<DadosEstoque>("/api/estoque"),
  criarItemEstoque: (dados: DadosItemEstoque & { codigo: number }) =>
    requisitar<DadosEstoque>("/api/estoque/itens", { method: "POST", body: JSON.stringify(dados) }),
  atualizarItemEstoque: (codigo: number, dados: DadosItemEstoque) =>
    requisitar<DadosEstoque>(`/api/estoque/itens/${codigo}`, { method: "PUT", body: JSON.stringify(dados) }),
  // `origens` só vai ao desfazer: devolve a cada item a origem que o mínimo tinha.
  gravarMinimos: (regras: Regras, minimos: Record<number, number>, origens: Record<number, OrigemMinimo> = {}) =>
    requisitar<DadosEstoque>("/api/estoque/minimos", { method: "PUT", body: JSON.stringify({ regras, minimos, origens }) }),
  registrarPedido: (pedido: NovoPedido) =>
    requisitar<DadosEstoque>("/api/estoque/pedidos", { method: "POST", body: JSON.stringify(pedido) }),
  andarPedidos: (itens: AndamentoDoPedido[]) =>
    requisitar<DadosEstoque>("/api/estoque/pedidos", { method: "PUT", body: JSON.stringify({ itens }) }),
  importarSaldoEstoque: (saldo: ImportacaoSaldo) =>
    requisitar<DadosEstoque>("/api/estoque/saldo", { method: "POST", body: JSON.stringify(saldo) }),
  importarConsumoEstoque: (meses: ConsumoDoMes[]) =>
    requisitar<DadosEstoque>("/api/estoque/consumo", { method: "POST", body: JSON.stringify({ meses }) }),

  // Um mês (AAAA-MM) ou "todos".
  dashboard: (mes: string) => requisitar<Dashboard>(`/api/dashboard?mes=${mes}`),
};
