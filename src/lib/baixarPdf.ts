import { mostrarAviso } from "./avisos.svelte";

function entregar(arquivo: File): void {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = arquivo.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Gera um arquivo e entrega como download, com aviso de feito ou de falha.
async function baixar(gerar: () => Promise<File>, nome: string, genero: "o" | "a"): Promise<void> {
  try {
    entregar(await gerar());
    mostrarAviso("ok", `${nome} baixad${genero}.`);
  } catch (falha) {
    console.error(falha);
    mostrarAviso("erro", `Não foi possível gerar ${genero} ${nome === "PDF" ? nome : nome.toLowerCase()}. Atualize a página e tente de novo.`);
  }
}

export const baixarPdf = (gerar: () => Promise<File>) => baixar(gerar, "PDF", "o");
export const baixarPlanilha = (gerar: () => Promise<File>) => baixar(gerar, "Planilha", "a");
