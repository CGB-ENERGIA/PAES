import { quantidadePendente } from "../lib/compartilhado";
import { formatarData } from "../lib/format";
import { FAIXA, FIM, Folha, MARGEM, SUAVE, TINTA, TONS, UTIL, parteDoNome, type Tom } from "../lib/pdfBase";
import { contarSituacoes, gruposPendentes, itensPendentes, type Relatorio, type SituacaoNoRelatorio } from "./conclusao";

// PDF do checklist, no fim da inspeção. É feito no celular: funciona sem conexão.

const SITUACOES: Record<SituacaoNoRelatorio, { rotulo: string; tom: Tom }> = {
  ok: { rotulo: "OK", tom: TONS.ok },
  nao_ok: { rotulo: "TROCA", tom: TONS.atencao },
  faltante: { rotulo: "FALTANTE", tom: TONS.falta },
  na: { rotulo: "N/A", tom: TONS.neutro },
};

function nomeDoArquivo(relatorio: Relatorio): string {
  const pessoa = relatorio.escopo === "epi" ? `-${parteDoNome(relatorio.nomes[0] ?? "")}` : "";
  return `Checklist-${relatorio.escopo.toUpperCase()}-${parteDoNome(relatorio.prefixo)}${pessoa}-${relatorio.data}.pdf`;
}

export async function gerarPdf(relatorio: Relatorio, lerFoto: (id: string) => Promise<Blob | null>): Promise<File> {
  const tipo = relatorio.escopo.toUpperCase();
  const contagem = contarSituacoes(relatorio.itens);
  const pendentes = itensPendentes(relatorio.itens);
  const folha = await Folha.abrir(`Checklist de ${tipo}`, formatarData(relatorio.data));
  const { doc } = folha;

  const registro = new Date(relatorio.concluidoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  folha.campos(["Equipe", relatorio.prefixo], ["Tipo de equipe", relatorio.tipo]);
  folha.campos(["Processo", relatorio.processo], ["Registrado em", registro]);
  // Mais de um nome ocupa a largura toda.
  if (relatorio.nomes.length === 1) {
    folha.campos(["Inspetor", relatorio.inspetor], [relatorio.rotuloNomes, relatorio.nomes[0]]);
  } else {
    folha.campos(["Inspetor", relatorio.inspetor]);
    folha.campos([relatorio.rotuloNomes, relatorio.nomes.join(", ")]);
  }

  folha.y += 1;
  folha.placar(
    (["ok", "nao_ok", "faltante", "na"] as const)
      .filter((situacao) => situacao !== "na" || contagem.na > 0)
      .map((situacao) => ({ total: String(contagem[situacao]), ...SITUACOES[situacao] })),
  );

  // Pendências: primeiro o que falta, depois o que é para trocar, com a foto de cada item.
  if (pendentes.length > 0) {
    const criticos = pendentes.filter((item) => item.prioridade).length;
    folha.titulo(`Itens para providenciar (${pendentes.length})`, 34);
    if (criticos > 0) {
      folha.fonte(9.5, TONS.falta.texto, "bold");
      const quantos = `${criticos} ${criticos === 1 ? "item de prioridade" : "itens de prioridade"}`;
      doc.text(`${quantos}: providenciar com urgência.`, MARGEM, folha.y + 3);
      folha.y += 6;
    }
    for (const { situacao, titulo, itens } of gruposPendentes(relatorio.itens)) {
      const troca = situacao === "nao_ok";
      await folha.grupo(
        titulo,
        SITUACOES[situacao].tom,
        itens.map((item) => {
          const { foto } = item;
          return {
            descricao: item.descricao,
            detalhes: [
              ...(item.prioridade ? [{ texto: "Prioridade", cor: TONS.falta.texto }] : []),
              ...(item.exigida > 1 ? [{ texto: quantidadePendente(troca ? "troca" : "faltante", item.quantidade, item.exigida) }] : []),
              ...(item.observacao ? [{ texto: `Observação: ${item.observacao}` }] : []),
            ],
            ...(foto ? { foto: () => lerFoto(foto) } : {}),
          };
        }),
        troca ? 2 : 1,
      );
    }
  }

  // Checklist completo.
  const X_ITEM = MARGEM + 10;
  const X_EXIGIDA = MARGEM + UTIL - 42;
  const X_SITUACAO = MARGEM + UTIL - 24;
  const cabecalhoTabela = () => {
    folha.preencher(MARGEM, folha.y, UTIL, 7, TINTA);
    folha.fonte(8.5, [255, 255, 255], "bold");
    doc.text("Nº", MARGEM + 2, folha.y + 4.7);
    doc.text("Item", X_ITEM, folha.y + 4.7);
    doc.text("Exigidos", X_EXIGIDA + 6, folha.y + 4.7, { align: "center" });
    doc.text("Situação", X_SITUACAO + 11, folha.y + 4.7, { align: "center" });
    folha.y += 7;
  };
  folha.titulo(`Checklist completo (${relatorio.itens.length} ${relatorio.itens.length === 1 ? "item" : "itens"})`, 24);
  cabecalhoTabela();
  relatorio.itens.forEach((item, posicao) => {
    folha.fonte(9.5);
    const descricao = folha.quebrar(item.descricao, X_EXIGIDA - X_ITEM - 5);
    const pendente = item.situacao === "nao_ok" || item.situacao === "faltante";
    const comQuantidade = pendente && item.exigida > 1;
    const altura = Math.max(descricao.length * 4.2 + 3.6, comQuantidade ? 11 : 7.8);
    if (folha.y + altura > FIM) {
      folha.novaPagina();
      cabecalhoTabela();
    }
    const { y } = folha;
    if (posicao % 2 === 1) folha.preencher(MARGEM, y, UTIL, altura, FAIXA);
    folha.fonte(8.5, SUAVE);
    doc.text(String(posicao + 1).padStart(2, "0"), MARGEM + 2, y + 5.1);
    folha.fonte(9.5);
    doc.text(descricao, X_ITEM, y + 5.1);
    doc.text(String(item.exigida), X_EXIGIDA + 6, y + 5.1, { align: "center" });
    folha.etiqueta(SITUACOES[item.situacao].rotulo, SITUACOES[item.situacao].tom, X_SITUACAO, y + 1.3);
    if (comQuantidade) {
      folha.fonte(7.5, SUAVE);
      const quantas = quantidadePendente(item.situacao === "nao_ok" ? "troca" : "faltante", item.quantidade, item.exigida);
      doc.text(quantas, X_SITUACAO + 11, y + 9.3, { align: "center" });
    }
    folha.y += altura;
  });
  folha.linha();

  await folha.fotosDaInspecao(relatorio.fotos.map((id) => () => lerFoto(id)));
  return folha.fechar(
    `Checklist de ${tipo}, ${relatorio.prefixo}, ${formatarData(relatorio.data)}`,
    nomeDoArquivo(relatorio),
    relatorio.inspetor,
  );
}
