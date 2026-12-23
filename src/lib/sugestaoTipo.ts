import type { Equipe } from "./tipos";
import { normalizarTexto } from "./format";

// Sugere o tipo de uma equipe sem tipo, por duas pistas:
//
// 1. A função escrita no prefixo antigo (LGV001/PLANTÃO).
// 2. A letra do prefixo (MA-BCB-E001M → E), comparada com as equipes já classificadas da mesma letra, do mesmo processo e
//    do mesmo grupo. Vale com pelo menos duas e todas do mesmo tipo.
//
// Se as duas existem e discordam, não há sugestão: quem conhece a equipe decide. PODA e QUALIDADE ficam de fora da
// primeira pista: existem os tipos PODA e PODA LM, e não existe um tipo de qualidade.
const TIPO_DA_FUNCAO: Record<string, string> = {
  plantao: "plantao",
  "corte e religacao": "servicos-comerciais",
  "ligacao nova": "servicos-comerciais",
  inspecao: "gere",
  tat: "tat",
  "linha viva": "linha-viva",
  linhaviva: "linha-viva",
  equipamentos: "equipamentos",
  almoxarifado: "almoxarifado",
};

const MINIMO_DE_EXEMPLOS = 2;

function pelaFuncao(equipe: Equipe): string | null {
  const funcao = normalizarTexto(equipe.prefixoAntigo?.split("/")[1] ?? "").trim();
  if (funcao === "construcao") return equipe.grupo === "SPOT" ? "construcao-spot" : "construcao";
  return TIPO_DA_FUNCAO[funcao] ?? null;
}

function chaveDaLetra(equipe: Equipe): string | null {
  const letra = equipe.prefixo.match(/-([A-Z])\d/)?.[1];
  return letra ? `${letra}|${equipe.processo ?? ""}|${equipe.grupo ?? ""}` : null;
}

// Tipo sugerido para cada equipe sem tipo, por prefixo.
export function sugerirTipos(equipes: Equipe[]): Map<string, string> {
  const exemplos = new Map<string, Map<string, number>>();
  for (const equipe of equipes) {
    const chave = chaveDaLetra(equipe);
    if (!chave || !equipe.tipoId) continue;
    const tipos = exemplos.get(chave) ?? new Map<string, number>();
    tipos.set(equipe.tipoId, (tipos.get(equipe.tipoId) ?? 0) + 1);
    exemplos.set(chave, tipos);
  }
  const pelaLetra = (equipe: Equipe): string | null => {
    const tipos = exemplos.get(chaveDaLetra(equipe) ?? "");
    if (tipos?.size !== 1) return null;
    const [[tipoId, total]] = [...tipos];
    return total >= MINIMO_DE_EXEMPLOS ? tipoId : null;
  };

  const sugestoes = new Map<string, string>();
  for (const equipe of equipes) {
    if (equipe.tipoId) continue;
    const funcao = pelaFuncao(equipe);
    const letra = pelaLetra(equipe);
    if (funcao && letra && funcao !== letra) continue;
    const tipoId = funcao ?? letra;
    if (tipoId) sugestoes.set(equipe.prefixo, tipoId);
  }
  return sugestoes;
}
