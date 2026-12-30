import { aComprar, NOME_DO_TIPO, TIPOS_ESTOQUE, valorDaCompra, type ItemEstoque, type TipoEstoque } from "./estoque";

export interface GrupoDeCompra {
  tipo: TipoEstoque;
  itens: ItemEstoque[];
  unidades: number;
  valor: number;
}

export const NOME_DO_GRUPO: Record<TipoEstoque, string> = { ...NOME_DO_TIPO, FERRAMENTA: "Ferramentas" };

// O que precisa ser comprado, por tipo. Em cada um, o maior valor vem primeiro.
export function montarCompra(itens: ItemEstoque[]): GrupoDeCompra[] {
  return TIPOS_ESTOQUE.map((tipo) => {
    const doTipo = itens
      .filter((item) => item.tipo === tipo && aComprar(item) > 0)
      .sort((a, b) => valorDaCompra(b) - valorDaCompra(a) || a.descricao.trim().localeCompare(b.descricao.trim(), "pt-BR"));
    return {
      tipo,
      itens: doTipo,
      unidades: doTipo.reduce((soma, item) => soma + aComprar(item), 0),
      valor: doTipo.reduce((soma, item) => soma + valorDaCompra(item), 0),
    };
  }).filter((grupo) => grupo.itens.length > 0);
}

// A lista de compras em Excel, com o código do TOTVS primeiro: é por ele que o pedido é feito.
export async function gerarPlanilhaDeCompras(grupos: GrupoDeCompra[], dia: string): Promise<File> {
  const XLSX = await import("xlsx");
  const itens = grupos.flatMap((grupo) => grupo.itens);
  const linhas = itens.map((item, posicao) => [
    posicao + 1,
    item.totvs ?? "",
    item.codigo,
    item.descricao.trim(),
    NOME_DO_TIPO[item.tipo],
    aComprar(item),
    item.preco,
    valorDaCompra(item),
    [item.aCaminho > 0 ? `${item.aCaminho} já a caminho` : "", item.observacao ?? ""].filter(Boolean).join(". "),
  ]);
  const total = ["", "", "", "", "Total", itens.reduce((soma, item) => soma + aComprar(item), 0), "", itens.reduce((soma, item) => soma + valorDaCompra(item), 0), ""];
  const folha = XLSX.utils.aoa_to_sheet([
    ["ITEM", "CÓDIGO TOTVS", "CÓD GPM", "DESCRIÇÃO GPM", "TIPO", "QTD A COMPRAR", "VLR UND", "VALOR TOTAL", "OBSERVAÇÃO"],
    ...linhas,
    total,
  ]);
  folha["!cols"] = [6, 15, 9, 70, 12, 15, 12, 15, 30].map((wch) => ({ wch }));
  folha["!autofilter"] = { ref: `A1:I${linhas.length + 1}` };
  for (let linha = 2; linha <= linhas.length + 2; linha++) {
    for (const coluna of ["G", "H"]) {
      const celula = folha[`${coluna}${linha}`];
      if (celula?.t === "n") celula.z = "#,##0.00";
    }
  }
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, folha, "Lista de compras");
  const bytes = XLSX.write(livro, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new File([bytes], `lista-de-compras-${dia}.xlsx`, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
