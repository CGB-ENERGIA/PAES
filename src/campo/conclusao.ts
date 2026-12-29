import type { AvisoBlitz } from "../lib/tipos";

// O que o app mostra depois de registrar: a tela de conclusão, com o aviso no WhatsApp e o PDF. Tudo fica guardado no
// celular, porque abrir o WhatsApp pode fazer o Android fechar o PAES por trás.

export type SituacaoNoRelatorio = "ok" | "nao_ok" | "faltante" | "na";

export interface ItemRelatorio {
  descricao: string;
  situacao: SituacaoNoRelatorio;
  exigida: number;
  // Unidades em Troca ou Faltante. Em OK e N/A não vale nada.
  quantidade: number;
  observacao: string;
  prioridade: boolean;
  // Identificador da foto do item em Troca.
  foto?: string;
}

// O checklist como foi respondido.
export interface Relatorio {
  id: string;
  escopo: "epi" | "epc";
  data: string;
  // Quando foi registrado, em milissegundos.
  concluidoEm: number;
  prefixo: string;
  tipo: string;
  processo: string;
  rotuloNomes: string;
  nomes: string[];
  inspetor: string;
  itens: ItemRelatorio[];
  // Identificadores das fotos da inspeção.
  fotos: string[];
}

export interface Conclusao {
  relatorio: Relatorio;
  // Falso: sem conexão, a blitz está na fila do celular.
  enviada: boolean;
  aviso: AvisoBlitz | null;
  // O WhatsApp já foi aberto com a mensagem.
  avisado: boolean;
}

export const contarSituacoes = (itens: ItemRelatorio[]) => {
  const contagem = { ok: 0, nao_ok: 0, faltante: 0, na: 0 };
  for (const item of itens) contagem[item.situacao]++;
  return contagem;
};

// Troca e Faltante, com os de prioridade na frente.
export const itensPendentes = (itens: ItemRelatorio[]) =>
  itens
    .filter((item) => item.situacao === "nao_ok" || item.situacao === "faltante")
    .sort((a, b) => Number(b.prioridade) - Number(a.prioridade));

// O que falta e o que é para trocar, separados. Um grupo vazio não aparece.
export const gruposPendentes = (itens: ItemRelatorio[]) => {
  const pendentes = itensPendentes(itens);
  return [
    { situacao: "faltante" as const, titulo: "Faltantes", itens: pendentes.filter((item) => item.situacao === "faltante") },
    { situacao: "nao_ok" as const, titulo: "Trocar", itens: pendentes.filter((item) => item.situacao === "nao_ok") },
  ].filter((grupo) => grupo.itens.length > 0);
};

// Sem telefone, o WhatsApp abre a lista de conversas para o inspetor escolher.
export const linkWhatsapp = (aviso: AvisoBlitz) =>
  `https://wa.me/${aviso.telefone ?? ""}?text=${encodeURIComponent(aviso.texto)}`;

function ler<T>(chave: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(chave) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: unknown) {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // Sem armazenamento: vale enquanto a página estiver aberta.
  }
}

// ---------- Tela de conclusão ----------

const CHAVE_CONCLUSAO = "paes:conclusao";
// Depois disso, reabrir o app começa uma inspeção nova. O aviso não enviado continua na lista abaixo.
const VALIDADE_CONCLUSAO_MS = 2 * 60 * 60 * 1000;

export const guardarConclusao = (conclusao: Conclusao) => gravar(CHAVE_CONCLUSAO, conclusao);
export const apagarConclusao = () => gravar(CHAVE_CONCLUSAO, null);

export function lerConclusao(): Conclusao | null {
  const conclusao = ler<Conclusao>(CHAVE_CONCLUSAO);
  if (!conclusao?.relatorio || !Array.isArray(conclusao.relatorio.itens)) return null;
  return Date.now() - conclusao.relatorio.concluidoEm < VALIDADE_CONCLUSAO_MS ? conclusao : null;
}

// ---------- Avisos ainda não enviados ----------

export interface AvisoPendente {
  // O mesmo identificador da blitz.
  id: string;
  prefixo: string;
  data: string;
  nomes: string[];
  criadoEm: number;
  aviso: AvisoBlitz;
}

const CHAVE_AVISOS = "paes:avisos";
const VALIDADE_AVISO_MS = 7 * 24 * 60 * 60 * 1000;

export function listarAvisos(): AvisoPendente[] {
  const lista = ler<AvisoPendente[]>(CHAVE_AVISOS);
  return Array.isArray(lista) ? lista.filter((item) => Date.now() - item.criadoEm < VALIDADE_AVISO_MS) : [];
}

export function guardarAviso(novo: AvisoPendente): AvisoPendente[] {
  const lista = [...listarAvisos().filter((item) => item.id !== novo.id), novo];
  gravar(CHAVE_AVISOS, lista);
  return lista;
}

export function removerAviso(id: string): AvisoPendente[] {
  const lista = listarAvisos().filter((item) => item.id !== id);
  gravar(CHAVE_AVISOS, lista.length > 0 ? lista : null);
  return lista;
}
