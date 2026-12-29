import type { BlitzResumo, FotoBlitz, Grupo, SituacaoAtual } from "./tipos";

// Cada coisa encontrada numa blitz, por pessoa (EPI) ou da equipe, do jeito que o Controle conta.
export interface Achado extends SituacaoAtual {
  chave: string;
  descricao: string;
  grupo: Grupo;
  status: "troca" | "faltante";
  quantidade: number;
  // Só em item da equipe que exige mais de uma unidade.
  exigida?: number;
  observacao?: string;
  foto?: FotoBlitz;
  prioridade: boolean;
  // Material de prioridade que continua em aberto.
  urgente: boolean;
  // O colaborador; vazio no que é da equipe.
  dono: string;
}

export function achadosDaBlitz(blitz: BlitzResumo): Achado[] {
  // Sem a situação de agora (controle fora do banco) não dá para saber se ainda falta: sem alerta.
  const completar = (dados: Omit<Achado, "urgente">): Achado => ({
    ...dados,
    urgente: dados.prioridade && blitz.pendencias !== undefined && !dados.resolvidaEm,
  });
  return blitz.itensNaoConformes.flatMap((item) => {
    const { itemId, descricao, grupo, prioridade, observacao } = item;
    if (item.pessoas && item.pessoas.length > 0) {
      return item.pessoas.map(({ colaborador, quantidade = 1, ...resto }) =>
        completar({ ...resto, chave: `${itemId}:${colaborador}`, descricao, grupo, prioridade, quantidade, observacao, dono: colaborador }),
      );
    }
    const faltante = item.status === "faltante";
    return [
      completar({
        chave: String(itemId),
        descricao,
        grupo,
        prioridade,
        status: faltante ? "faltante" : "troca",
        quantidade: Math.max(1, faltante ? item.exigida - item.encontrada : item.naoConforme),
        exigida: item.exigida > 1 ? item.exigida : undefined,
        observacao,
        foto: item.foto,
        resolvidaEm: item.resolvidaEm,
        resolvidaPor: item.resolvidaPor,
        repetidaEm: item.repetidaEm,
        dono: "",
      }),
    ];
  });
}
