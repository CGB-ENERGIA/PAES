import { diaEmBrasilia, formatarData, moeda } from "./format";
import { Folha, TONS, parteDoNome, type Detalhe, type GrupoDaTabela, type ItemDaFolha } from "./pdfBase";
import { comoFoiResolvido, diasEntre, etiquetaDaSituacao, hojeEmBrasilia, lerFoto, plural, situacaoEm } from "./pdfPainel";
import type { Pendencia } from "./tipos";

// PDFs do Controle: o que falta providenciar, separado em Faltantes e Trocar, e o que já foi resolvido. De uma equipe ou de
// um material (com as fotos) ou de tudo o que está na lista.

export type VistaDoControle = "equipe" | "material";

const valorDe = (p: Pendencia) => p.preco * p.quantidade;
const somar = (lista: Pendencia[]) => lista.reduce((soma, p) => soma + valorDe(p), 0);
// O espaço especial entre "R$" e o número não existe na fonte do PDF.
const dinheiro = (valor: number) => moeda.format(valor).replace(/\s/g, " ");
const textoDoValor = (p: Pendencia) => (p.preco > 0 ? dinheiro(valorDe(p)) : "Sem preço");
const quantasEquipes = (lista: Pendencia[]) => new Set(lista.map((p) => p.prefixo)).size;
const idade = (p: Pendencia) => {
  const dias = Math.max(0, diasEntre(p.data, hojeEmBrasilia()));
  return dias === 0 ? "hoje" : plural(dias, "dia", "dias");
};

const separar = (itens: Pendencia[]) => {
  const abertas = itens.filter((p) => p.resolvidaEm === null);
  return {
    abertas,
    faltantes: abertas.filter((p) => p.status === "faltante"),
    trocas: abertas.filter((p) => p.status === "troca"),
    resolvidas: itens.filter((p) => p.resolvidaEm !== null),
  };
};

function placarEPrioridade(folha: Folha, itens: Pendencia[]) {
  const { abertas, faltantes, trocas, resolvidas } = separar(itens);
  folha.y += 1;
  folha.placar([
    ...(abertas.length > 0
      ? [
          { total: String(faltantes.length), rotulo: faltantes.length === 1 ? "FALTANTE" : "FALTANTES", tom: TONS.falta },
          { total: String(trocas.length), rotulo: "PARA TROCAR", tom: TONS.atencao },
        ]
      : []),
    ...(resolvidas.length > 0 || abertas.length === 0
      ? [{ total: String(resolvidas.length), rotulo: resolvidas.length === 1 ? "RESOLVIDO" : "RESOLVIDOS", tom: TONS.ok }]
      : []),
  ]);
  const criticas = abertas.filter((p) => p.prioridade).length;
  if (criticas > 0) {
    folha.y += 4;
    folha.frase(`${plural(criticas, "item de prioridade", "itens de prioridade")}: providenciar com urgência.`, TONS.falta.texto);
  }
}

// O valor só soma o que tem preço no catálogo.
function valorTotal(itens: Pendencia[]): string {
  const semPreco = itens.filter((p) => p.preco <= 0).length;
  return `${dinheiro(somar(itens))}${semPreco > 0 ? ` (${plural(semPreco, "item", "itens")} sem preço)` : ""}`;
}

// ---------- Uma equipe ou um material ----------

export async function gerarPdfDaSelecao(itens: Pendencia[], vista: VistaDoControle, filtros: string[]): Promise<File> {
  const { faltantes, trocas, resolvidas } = separar(itens);
  const primeira = itens[0];
  const daEquipe = vista === "equipe";
  const ultima = itens.reduce((maior, p) => (p.data > maior ? p.data : maior), "");
  const inspetores = [...new Set(itens.filter((p) => p.data === ultima && p.inspetor).map((p) => p.inspetor!))].join(", ");
  const folha = await Folha.abrir(daEquipe ? "Pendências da equipe" : "Pendências do material", formatarData(hojeEmBrasilia()));

  if (daEquipe) {
    folha.campos(["Equipe", primeira.prefixo], ["Processo", primeira.processo ?? ""]);
    folha.campos(["Última blitz", `${formatarData(ultima)}${inspetores ? `, por ${inspetores}` : ""}`], ["Valor", valorTotal(itens)]);
  } else {
    folha.campos(["Material", primeira.descricao]);
    folha.campos(
      ["Quantidade", `${plural(itens.reduce((soma, p) => soma + p.quantidade, 0), "unidade", "unidades")} em ${plural(quantasEquipes(itens), "equipe", "equipes")}`],
      ["Valor", valorTotal(itens)],
    );
  }
  if (filtros.length > 0) folha.campos(["Filtros", filtros.join(", ")]);
  placarEPrioridade(folha, itens);

  const paraFolha = (p: Pendencia): ItemDaFolha => {
    const detalhes: Detalhe[] = [];
    if (p.resolvidaEm) {
      detalhes.push({ texto: `Resolvido em ${formatarData(diaEmBrasilia(p.resolvidaEm))}`, cor: TONS.ok.texto });
      const como = comoFoiResolvido(p.data, p.resolvidaEm, p.resolvidaPor);
      if (como) detalhes.push({ texto: como.charAt(0).toUpperCase() + como.slice(1) });
      detalhes.push({ texto: p.status === "troca" ? "Estava para troca" : "Estava faltando" });
    } else if (p.prioridade) detalhes.push({ texto: "Prioridade", cor: TONS.falta.texto });
    if (daEquipe && p.colaborador) detalhes.push({ texto: `De ${p.colaborador}` });
    detalhes.push({ texto: `${plural(p.quantidade, "unidade", "unidades")}, ${textoDoValor(p).toLowerCase().replace("r$", "R$")}` });
    detalhes.push({ texto: `Blitz de ${formatarData(p.data)}${p.resolvidaEm ? "" : idade(p) === "hoje" ? ", hoje" : `, há ${idade(p)}`}` });
    if (p.observacao) detalhes.push({ texto: `Observação: ${p.observacao}` });
    return { descricao: daEquipe ? p.descricao : `${p.prefixo}, ${p.colaborador ?? "item da equipe"}`, detalhes, ...(p.foto ? { foto: lerFoto(p.foto) } : {}) };
  };
  // Prioridade primeiro; depois quem tem foto, para as duas colunas ficarem da mesma altura.
  const ordenar = (lista: Pendencia[]) =>
    [...lista].sort(
      (a, b) =>
        Number(b.prioridade && !b.resolvidaEm) - Number(a.prioridade && !a.resolvidaEm) ||
        Number(Boolean(b.foto)) - Number(Boolean(a.foto)) ||
        (a.colaborador ?? "").localeCompare(b.colaborador ?? "") ||
        a.descricao.localeCompare(b.descricao) ||
        a.prefixo.localeCompare(b.prefixo),
    );
  folha.y += 4;
  await folha.grupo("Faltantes", TONS.falta, ordenar(faltantes).map(paraFolha), 2);
  await folha.grupo("Trocar", TONS.atencao, ordenar(trocas).map(paraFolha), 2);
  await folha.grupo("Resolvidos", TONS.ok, ordenar(resolvidas).map(paraFolha), 2);

  const nome = daEquipe ? primeira.prefixo : primeira.descricao;
  const curto = nome.length > 60 ? `${nome.slice(0, 57).trim()}…` : nome;
  return folha.fechar(`Pendências, ${curto}. ${situacaoEm()}`, `Pendencias-${parteDoNome(nome.slice(0, 60))}-${hojeEmBrasilia()}.pdf`);
}

// ---------- O que está na lista ----------

export async function gerarPdfDoControle(itens: Pendencia[], vista: VistaDoControle, filtros: string[]): Promise<File> {
  const { faltantes, trocas, resolvidas } = separar(itens);
  const porEquipe = vista === "equipe";
  const folha = await Folha.abrir("Controle de pendências", formatarData(hojeEmBrasilia()));
  folha.campos(
    ["Itens", `${plural(itens.length, "item", "itens")} em ${plural(quantasEquipes(itens), "equipe", "equipes")}`],
    ["Valor", valorTotal(itens)],
  );
  if (filtros.length > 0) folha.campos(["Filtros", filtros.join(", ")]);
  placarEPrioridade(folha, itens);

  const agrupar = (lista: Pendencia[]): GrupoDaTabela[] => {
    const grupos = new Map<string, Pendencia[]>();
    for (const p of lista) {
      const chave = porEquipe ? p.prefixo : String(p.itemId);
      grupos.set(chave, [...(grupos.get(chave) ?? []), p]);
    }
    return [...grupos.values()]
      .map((doGrupo) => ({
        prioridade: doGrupo.some((p) => p.prioridade && !p.resolvidaEm),
        nome: porEquipe ? doGrupo[0].prefixo : doGrupo[0].descricao,
        resumo: `${porEquipe ? plural(doGrupo.length, "item", "itens") : plural(doGrupo.reduce((soma, p) => soma + p.quantidade, 0), "unidade", "unidades")}, ${dinheiro(somar(doGrupo))}`,
        linhas: doGrupo
          .sort(
            (a, b) =>
              Number(b.prioridade && !b.resolvidaEm) - Number(a.prioridade && !a.resolvidaEm) ||
              a.data.localeCompare(b.data) ||
              a.prefixo.localeCompare(b.prefixo) ||
              (a.colaborador ?? "").localeCompare(b.colaborador ?? "") ||
              a.descricao.localeCompare(b.descricao),
          )
          .map((p) => ({
            nome: porEquipe ? p.descricao : `${p.prefixo}, ${p.colaborador ?? "item da equipe"}`,
            origem: `Blitz de ${formatarData(p.data)}${porEquipe && p.colaborador ? `, ${p.colaborador}` : ""}`,
            situacao: etiquetaDaSituacao(p.status, p.quantidade),
            quando: p.resolvidaEm
              ? { texto: formatarData(diaEmBrasilia(p.resolvidaEm)), cor: TONS.ok.texto }
              : { texto: idade(p), cor: p.prioridade ? TONS.falta.texto : undefined },
            complemento: p.resolvidaEm ? comoFoiResolvido(p.data, p.resolvidaEm, p.resolvidaPor) : p.prioridade ? "Prioridade" : undefined,
            valor: textoDoValor(p),
          })),
      }))
      // Quem tem prioridade em aberto vem antes, como na tela.
      .sort((a, b) => Number(b.prioridade) - Number(a.prioridade) || a.nome.localeCompare(b.nome));
  };
  const nome = porEquipe ? "Material" : "Quem precisa";
  const emAberto = { nome, situacao: "Situação", quando: "Em aberto há", valor: "Valor" };
  folha.tabela("Faltantes", TONS.falta, emAberto, agrupar(faltantes));
  folha.tabela("Trocar", TONS.atencao, emAberto, agrupar(trocas));
  folha.tabela("Resolvidos", TONS.ok, { nome: porEquipe ? "Material" : "Equipe", situacao: "Estava em", quando: "Resolvido em", valor: "Valor" }, agrupar(resolvidas));

  return folha.fechar(`Controle de pendências. ${situacaoEm()}`, `Pendencias-${porEquipe ? "por-equipe" : "por-material"}-${hojeEmBrasilia()}.pdf`);
}
