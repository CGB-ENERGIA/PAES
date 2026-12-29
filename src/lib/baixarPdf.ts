import { mostrarAviso } from "./avisos.svelte";

// Gera um PDF e entrega como download, com aviso de feito ou de falha.
export async function baixarPdf(gerar: () => Promise<File>): Promise<void> {
  try {
    const arquivo = await gerar();
    const url = URL.createObjectURL(arquivo);
    const link = document.createElement("a");
    link.href = url;
    link.download = arquivo.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    mostrarAviso("ok", "PDF baixado.");
  } catch (falha) {
    console.error(falha);
    mostrarAviso("erro", "Não foi possível gerar o PDF. Atualize a página e tente de novo.");
  }
}
