import type { AlertaPrioridade, Pendencia, StatusItem } from "./tipos";

// Processos que aparecem no formulário da blitz. Completar com a lista oficial.
export const PROCESSOS = ["GSTC", "GOMAN", "GERE", "ALMOXARIFADO"] as const;

// Grupos de equipe, além do processo. A equipe do grupo ganha um selo com o nome dele nas telas.
export const GRUPOS_EQUIPE = ["ANCORA", "SPOT"] as const;

// O que uma blitz verificou: tudo (EPI e EPC), só o EPI ou só o EPC.
export const ESCOPOS = ["todos", "epi", "epc"] as const;
export type EscopoBlitz = (typeof ESCOPOS)[number];

// Na GOMAN, uma blitz só de EPC é feita pelo encarregado da equipe: em vez da lista de colaboradores (que só serve
// para o EPI de cada um), o app pede o nome do encarregado. Ele é gravado como o único nome da blitz.
export const PROCESSO_DO_ENCARREGADO = "GOMAN";

export function blitzDoEncarregado(escopo: EscopoBlitz, processo: string | null | undefined): boolean {
  return escopo === "epc" && processo === PROCESSO_DO_ENCARREGADO;
}

export const ROTULO_ESCOPO: Record<EscopoBlitz, string> = {
  todos: "Tudo",
  epi: "Só EPI",
  epc: "Só EPC",
};

// Evidência da blitz: quem inspecionou e de 1 a 3 fotos tiradas ao final.
export const FOTOS_MINIMO = 1;
export const FOTOS_MAXIMO = 3;
export const INSPETOR_MINIMO = 3;
export const INSPETOR_MAXIMO = 80;
// Cada foto é reduzida no celular antes do envio; o servidor recusa acima disto (a Vercel limita o corpo a ~4,5 MB).
export const FOTO_TAMANHO_MAXIMO = 3 * 1024 * 1024;

// Pendência aberta há mais dias que isto é destacada no Controle e no Dashboard.
export const DIAS_PENDENCIA_ANTIGA = 15;

export const STATUS_LABEL: Record<StatusItem, string> = {
  ok: "OK",
  nao_ok: "Troca",
  faltante: "Faltante",
};

// Quantas unidades estão pendentes: "Faltam 2 de 20", "Trocar 1 de 2". Só "2 de 20" pareceria que há 2.
export function quantidadePendente(situacao: "troca" | "faltante", quantidade: number, exigida: number): string {
  const verbo = situacao === "troca" ? "Trocar" : quantidade === 1 ? "Falta" : "Faltam";
  return `${verbo} ${quantidade} de ${exigida}`;
}

// O que está em aberto agora de material de prioridade.
export function alertaDePrioridade(pendencias: Pendencia[]): AlertaPrioridade {
  const criticas = pendencias.filter((p) => p.prioridade && p.resolvidaEm === null);
  const porMaterial = new Map<string, number>();
  for (const p of criticas) porMaterial.set(p.descricao, (porMaterial.get(p.descricao) ?? 0) + 1);
  return {
    itens: criticas.length,
    equipes: new Set(criticas.map((p) => p.prefixo)).size,
    materiais: [...porMaterial].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([descricao]) => descricao),
  };
}
