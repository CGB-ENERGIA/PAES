import { aComprar, disponivel, valorDaCompra } from "./estoque";
import { formatarData, moeda, numero } from "./format";
import { NOME_DO_GRUPO, type GrupoDeCompra } from "./listaDeCompras";
import { Folha, TONS } from "./pdfBase";
import { hojeEmBrasilia, plural } from "./pdfPainel";

// O espaço especial entre "R$" e o número não existe na fonte do PDF.
const dinheiro = (valor: number) => moeda.format(valor).replace(/\s/g, " ");

export async function gerarPdfDeCompras(grupos: GrupoDeCompra[], diaDoSaldo: string | null, busca = ""): Promise<File> {
  const hoje = hojeEmBrasilia();
  const itens = grupos.flatMap((grupo) => grupo.itens);
  const unidades = grupos.reduce((soma, grupo) => soma + grupo.unidades, 0);
  const folha = await Folha.abrir("Lista de compras", formatarData(hoje));
  folha.campos(
    ["Materiais", `${plural(itens.length, "material", "materiais")}, ${numero.format(unidades)} unidades`],
    ["Valor total", dinheiro(grupos.reduce((soma, grupo) => soma + grupo.valor, 0))],
  );
  folha.campos(["Saldo do GPM de", diaDoSaldo ? formatarData(diaDoSaldo) : ""], ["Critério", "O que falta para chegar ao estoque mínimo"]);
  if (busca) folha.campos(["Só parte da lista", `Materiais com "${busca}"`]);
  for (const grupo of grupos) {
    folha.lista(
      NOME_DO_GRUPO[grupo.tipo],
      TONS.neutro,
      [
        { titulo: "Material", largura: 69 },
        { titulo: "TOTVS", largura: 25 },
        { titulo: "Tem / mínimo", largura: 25, direita: true },
        { titulo: "Comprar", largura: 17, direita: true },
        { titulo: "Unitário", largura: 22, direita: true },
        { titulo: "Total", largura: 22, direita: true },
      ],
      grupo.itens.map((item) => [
        `${item.descricao.trim()}${item.aCaminho > 0 ? ` (mais ${numero.format(item.aCaminho)} a caminho)` : ""}`,
        item.totvs ?? "Sem código",
        `${numero.format(disponivel(item))} / ${numero.format(item.minimo)}`,
        { texto: numero.format(aComprar(item)), cor: TONS.falta.texto },
        moeda.format(item.preco).replace(/^R\$\s*/, ""),
        moeda.format(valorDaCompra(item)).replace(/^R\$\s*/, ""),
      ]),
      `${plural(grupo.itens.length, "material", "materiais")}, ${dinheiro(grupo.valor)}`,
    );
  }
  return folha.fechar(`Lista de compras de ${formatarData(hoje)}`, `lista-de-compras-${hoje}.pdf`);
}
