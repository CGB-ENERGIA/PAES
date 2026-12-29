import { diaEmBrasilia, formatarData } from "./format";
import { TONS, type LerFoto } from "./pdfBase";
import type { FotoBlitz } from "./tipos";

// O que os relatórios do painel (Blitzes e Controle) têm em comum.

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

// Os relatórios mostram como as coisas estão no dia em que foram gerados.
export const hojeEmBrasilia = () => diaEmBrasilia(new Date().toISOString());
export const situacaoEm = () => `Situação em ${formatarData(hojeEmBrasilia())}`;

export const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(ate.slice(0, 10)) - Date.parse(de.slice(0, 10))) / 86_400_000);

// Dias entre a inspeção e a resolução. Nulo se a resolução tem data anterior à inspeção.
export function diasAteResolver(inspecao: string, resolvidaEm: string): number | null {
  const dias = diasEntre(inspecao, diaEmBrasilia(resolvidaEm));
  return dias >= 0 ? dias : null;
}

export const textoDoPrazo = (dias: number) => (dias === 0 ? "no mesmo dia" : `em ${plural(dias, "dia", "dias")}`);

// "em 5 dias, por Fulano", o que houver.
export function comoFoiResolvido(inspecao: string, resolvidaEm: string, por: string | null | undefined): string {
  const dias = diasAteResolver(inspecao, resolvidaEm);
  return [dias === null ? "" : textoDoPrazo(dias), por ? `por ${por}` : ""].filter(Boolean).join(", ");
}

export const etiquetaDaSituacao = (status: "troca" | "faltante", quantidade: number) => ({
  rotulo: `${status === "troca" ? "TROCA" : "FALTANTE"}${quantidade > 1 ? ` ×${quantidade}` : ""}`,
  tom: status === "troca" ? TONS.atencao : TONS.falta,
});

// O link assinado da listagem vale 1 hora; este endereço não vence com a página aberta. A foto começa a ser baixada já
// aqui, para virem todas juntas, e não uma de cada vez.
export function lerFoto(foto: FotoBlitz): LerFoto {
  const pedido = fetch(`/api/foto/${foto.caminho.slice("campo/".length)}`)
    .then((resposta) => (resposta.ok ? resposta.blob() : null))
    .catch(() => null);
  return () => pedido;
}
