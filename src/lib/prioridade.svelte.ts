// Alerta de prioridade: o que está em aberto de material de altíssima importância. A aba Controle do menu pisca enquanto
// houver algo. O Dashboard e o Controle atualizam o alerta a cada carga; ao entrar por outra aba, ele é buscado à parte.

import { api } from "./api";
import type { AlertaPrioridade } from "./tipos";

export const prioridade = $state<{ alerta: AlertaPrioridade | null }>({ alerta: null });

export function definirPrioridade(alerta: AlertaPrioridade) {
  prioridade.alerta = alerta;
}

export async function carregarPrioridade() {
  try {
    definirPrioridade(await api.pendenciasDePrioridade());
  } catch {
    // Sem conexão ou sem o controle ativo no banco: o menu segue sem o alerta.
  }
}
