// Guarda no navegador o ponto em que o usuário parou (aba, filtros, equipe aberta, rolagem),
// para a página voltar ali ao ser recarregada. É uma conveniência por navegador: se o
// armazenamento não estiver disponível, a tela abre no estado padrão, sem erro.

const PREFIXO = "cem-estado:";

// Lê o estado salvo e aplica só os campos cujo tipo bate com o padrão, para um valor antigo ou
// corrompido não quebrar a tela. Campos com padrão nulo aceitam texto ou nulo.
export function lerEstado<T extends object>(chave: string, padrao: T): T {
  const resultado: T = { ...padrao };
  try {
    const bruto = localStorage.getItem(PREFIXO + chave);
    if (bruto === null) return resultado;
    const salvo: unknown = JSON.parse(bruto);
    if (typeof salvo !== "object" || salvo === null) return resultado;
    for (const campo of Object.keys(padrao) as (keyof T & string)[]) {
      const valor = (salvo as Record<string, unknown>)[campo];
      const modelo = padrao[campo];
      const confere =
        valor !== undefined &&
        (Array.isArray(modelo)
          ? Array.isArray(valor)
          : modelo === null
            ? valor === null || typeof valor === "string"
            : typeof valor === typeof modelo);
      if (confere) resultado[campo] = valor as T[keyof T & string];
    }
  } catch {
    // JSON inválido ou armazenamento bloqueado: vale o padrão.
  }
  return resultado;
}

export function guardarEstado(chave: string, valor: object): void {
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify(valor));
  } catch {
    // Sem armazenamento (modo privado, bloqueio): a tela só deixa de lembrar o ponto.
  }
}
