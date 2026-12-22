import type { Equipe } from "./tipos";

// Sugere o tipo de uma equipe pela letra do prefixo (MA-BCB-E001M → E), comparando com as equipes já classificadas da
// mesma letra, do mesmo processo e do mesmo grupo. Só sugere quando há pelo menos duas e todas têm o mesmo tipo: com
// uma só, ou com tipos diferentes (PODA e PODA LM, por exemplo), quem conhece a equipe decide.
const MINIMO_DE_EXEMPLOS = 2;

function chave(equipe: Equipe): string | null {
  const letra = equipe.prefixo.match(/-([A-Z])\d/)?.[1];
  return letra ? `${letra}|${equipe.processo ?? ""}|${equipe.grupo ?? ""}` : null;
}

export interface Sugestao {
  tipoId: string;
  // Quantas equipes já classificadas sustentam a sugestão.
  exemplos: number;
}

// Sugestões das equipes sem tipo, por prefixo.
export function sugerirTipos(equipes: Equipe[]): Map<string, Sugestao> {
  const exemplos = new Map<string, Map<string, number>>();
  for (const equipe of equipes) {
    const grupo = chave(equipe);
    if (!grupo || !equipe.tipoId) continue;
    const tipos = exemplos.get(grupo) ?? new Map<string, number>();
    tipos.set(equipe.tipoId, (tipos.get(equipe.tipoId) ?? 0) + 1);
    exemplos.set(grupo, tipos);
  }
  const sugestoes = new Map<string, Sugestao>();
  for (const equipe of equipes) {
    const tipos = equipe.tipoId ? undefined : exemplos.get(chave(equipe) ?? "");
    if (tipos?.size !== 1) continue;
    const [[tipoId, total]] = [...tipos];
    if (total >= MINIMO_DE_EXEMPLOS) sugestoes.set(equipe.prefixo, { tipoId, exemplos: total });
  }
  return sugestoes;
}
