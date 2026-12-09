// Grupo de cada equipe (por exemplo, SPOT), para mostrar o selo em qualquer tela que cite a equipe pelo prefixo.
// A lista vem do cadastro de equipes: carrega ao entrar e é atualizada quando o cadastro muda.

import { api } from "./api";
import type { Equipe } from "./tipos";

export const grupos = $state<{ porPrefixo: Record<string, string> }>({ porPrefixo: {} });

export const grupoDaEquipe = (prefixo: string): string | null => grupos.porPrefixo[prefixo] ?? null;

export function definirGrupos(equipes: Equipe[]) {
  const porPrefixo: Record<string, string> = {};
  for (const equipe of equipes) {
    if (equipe.grupo) porPrefixo[equipe.prefixo] = equipe.grupo;
  }
  grupos.porPrefixo = porPrefixo;
}

export async function carregarGrupos() {
  try {
    definirGrupos(await api.equipes());
  } catch {
    // Sem conexão ou sem resposta: as telas seguem sem o selo.
  }
}
