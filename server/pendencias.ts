// Pendência repetida: quando a mesma equipe é inspecionada mais de uma vez (por exemplo, por dois fiscais em dias
// diferentes), o mesmo item faltante ou para troca entra em cada blitz. Conta só a ocorrência da blitz mais recente.
//
// Nada é apagado nem alterado no banco: a pendência antiga continua na blitz dela. Só uma pendência ainda aberta é
// escondida quando existe outra mais nova do mesmo item; a que já foi resolvida fica como histórico.

export interface OcorrenciaPendencia {
  blitzId: number;
  itemId: number;
  prefixo: string;
  colaborador: string | null;
  data: string;
  resolvidaEm: string | null;
}

// Mesma equipe, mesmo material e mesma pessoa (ou item da equipe). Acento e maiúscula não diferenciam nomes.
function chaveDoItem(p: OcorrenciaPendencia): string {
  const pessoa = (p.colaborador ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return `${p.prefixo}|${p.itemId}|${pessoa}`;
}

const maisNova = (a: OcorrenciaPendencia, b: OcorrenciaPendencia) =>
  a.data > b.data || (a.data === b.data && a.blitzId > b.blitzId);

// Para cada pendência aberta que se repete numa blitz mais nova, a ocorrência dessa blitz (é ela que conta).
export function repeticoes<T extends OcorrenciaPendencia>(pendencias: T[]): Map<T, T> {
  const ultima = new Map<string, T>();
  for (const p of pendencias) {
    const chave = chaveDoItem(p);
    const atual = ultima.get(chave);
    if (!atual || maisNova(p, atual)) ultima.set(chave, p);
  }
  const repetidas = new Map<T, T>();
  for (const p of pendencias) {
    const nova = ultima.get(chaveDoItem(p))!;
    // Como a escolha é sempre a blitz mais recente, resolver essa pendência não faz a antiga voltar a aparecer.
    if (p.resolvidaEm === null && maisNova(nova, p)) repetidas.set(p, nova);
  }
  return repetidas;
}

export function semRepetidas<T extends OcorrenciaPendencia>(pendencias: T[]): T[] {
  const repetidas = repeticoes(pendencias);
  return pendencias.filter((p) => !repetidas.has(p));
}
