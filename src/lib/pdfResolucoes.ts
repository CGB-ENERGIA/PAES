import { achadosDaBlitz, type Achado } from "./achados";
import { blitzDoEncarregado } from "./compartilhado";
import { diaEmBrasilia, formatarData } from "./format";
import { FAIXA, FIM, Folha, MARGEM, SUAVE, TINTA, TONS, UTIL, parteDoNome, type ItemDaFolha, type LerFoto } from "./pdfBase";
import type { BlitzResumo, FotoBlitz } from "./tipos";

// Relatórios da aba Blitzes, com o que foi resolvido em destaque: de uma blitz (com as fotos) ou das que estão na tela.

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

// O link assinado da listagem vale 1 hora; este endereço não vence com a página aberta. A foto começa a ser baixada já
// aqui, para virem todas juntas, e não uma de cada vez.
function lerFoto(foto: FotoBlitz): LerFoto {
  const pedido = fetch(`/api/foto/${foto.caminho.slice("campo/".length)}`)
    .then((resposta) => (resposta.ok ? resposta.blob() : null))
    .catch(() => null);
  return () => pedido;
}

// Dias entre a inspeção e a resolução. Nulo se a resolução tem data anterior à inspeção.
function diasAteResolver(blitz: BlitzResumo, resolvidaEm: string): number | null {
  const dias = Math.round((Date.parse(diaEmBrasilia(resolvidaEm)) - Date.parse(blitz.data.slice(0, 10))) / 86_400_000);
  return dias >= 0 ? dias : null;
}

const textoDoPrazo = (dias: number) => (dias === 0 ? "no mesmo dia" : `em ${plural(dias, "dia", "dias")}`);

// Como o item estava na inspeção: no passado, se já foi resolvido.
function comoEstava(achado: Achado): string {
  const { status, quantidade, exigida, resolvidaEm } = achado;
  const quantas = exigida ? `${quantidade} de ${exigida}` : quantidade > 1 ? `${quantidade} unidades` : "";
  if (status === "troca") return `${resolvidaEm ? "Estava para troca" : "Para troca"}${quantas ? `: ${quantas}` : ""}`;
  if (!quantas) return resolvidaEm ? "Estava faltando" : "Faltante";
  return `${resolvidaEm ? (quantidade === 1 ? "Faltava" : "Faltavam") : quantidade === 1 ? "Falta" : "Faltam"} ${quantas}`;
}

const separar = (achados: Achado[]) => ({
  resolvidos: achados.filter((a) => a.resolvidaEm).sort((a, b) => (a.resolvidaEm ?? "").localeCompare(b.resolvidaEm ?? "") || a.descricao.localeCompare(b.descricao)),
  repetidos: achados.filter((a) => !a.resolvidaEm && a.repetidaEm),
  abertos: achados.filter((a) => !a.resolvidaEm && !a.repetidaEm).sort((a, b) => Number(b.prioridade) - Number(a.prioridade) || a.descricao.localeCompare(b.descricao)),
});

// ---------- Uma blitz ----------

export async function gerarPdfDaBlitz(blitz: BlitzResumo, nomeTipo: string): Promise<File> {
  const tipo = blitz.escopo === "todos" ? "EPI e EPC" : blitz.escopo.toUpperCase();
  const data = formatarData(blitz.data);
  const { resolvidos, repetidos, abertos } = separar(achadosDaBlitz(blitz));
  // Sem o controle ativo no banco não se sabe o que foi resolvido.
  const comControle = blitz.pendencias !== undefined;
  const fotosDaInspecao = blitz.fotos.map(lerFoto);
  const folha = await Folha.abrir(`Inspeção de ${tipo}`, data);

  const rotuloNomes = blitz.colaboradores.length > 1 ? "Colaboradores" : blitzDoEncarregado(blitz.escopo, blitz.processo) ? "Encarregado" : "Colaborador";
  const nomes = blitz.colaboradores.join(", ");
  folha.campos(["Equipe", blitz.prefixo], ["Tipo de equipe", nomeTipo]);
  folha.campos(["Processo", blitz.processo ?? ""], ["Verificado", `${plural(blitz.totalItens, "item", "itens")} de ${tipo}`]);
  if (blitz.colaboradores.length === 1) folha.campos(["Inspetor", blitz.inspetor ?? ""], [rotuloNomes, nomes]);
  else {
    folha.campos(["Inspetor", blitz.inspetor ?? ""]);
    folha.campos([rotuloNomes, nomes]);
  }

  folha.y += 1;
  if (blitz.conforme) {
    folha.placar([{ total: String(blitz.totalItens), rotulo: `${blitz.totalItens === 1 ? "ITEM CONFERIDO" : "ITENS CONFERIDOS"}, NENHUMA TROCA OU FALTANTE`, tom: TONS.ok }]);
  } else {
    folha.placar([
      ...(comControle ? [{ total: String(resolvidos.length), rotulo: resolvidos.length === 1 ? "RESOLVIDO" : "RESOLVIDOS", tom: TONS.ok }] : []),
      { total: String(abertos.length), rotulo: comControle ? "EM ABERTO" : "ENCONTRADOS", tom: abertos.length > 0 ? TONS.atencao : TONS.neutro },
      ...(repetidos.length > 0 ? [{ total: String(repetidos.length), rotulo: repetidos.length === 1 ? "VISTO DE NOVO" : "VISTOS DE NOVO", tom: TONS.neutro }] : []),
    ]);
    const paraFolha = (achado: Achado): ItemDaFolha => {
      const dias = achado.resolvidaEm ? diasAteResolver(blitz, achado.resolvidaEm) : null;
      const comoFoi = [
        ...(dias === null ? [] : [dias === 0 ? "No mesmo dia" : `${plural(dias, "dia", "dias")} depois`]),
        ...(achado.resolvidaPor ? [dias === null ? `Por ${achado.resolvidaPor}` : `por ${achado.resolvidaPor}`] : []),
      ];
      return {
        descricao: achado.descricao,
        detalhes: [
          ...(achado.resolvidaEm ? [{ texto: `Resolvido em ${formatarData(diaEmBrasilia(achado.resolvidaEm))}`, cor: TONS.ok.texto }] : []),
          ...(comoFoi.length > 0 ? [{ texto: comoFoi.join(", ") }] : []),
          ...(achado.urgente ? [{ texto: "Prioridade", cor: TONS.falta.texto }] : []),
          ...(!achado.resolvidaEm && achado.repetidaEm ? [{ texto: `Conta na blitz de ${formatarData(achado.repetidaEm)}` }] : []),
          { texto: comoEstava(achado) },
          ...(achado.dono && blitz.colaboradores.length > 1 ? [{ texto: `De ${achado.dono}` }] : []),
          ...(achado.observacao ? [{ texto: `Observação: ${achado.observacao}` }] : []),
        ],
        ...(achado.foto ? { foto: lerFoto(achado.foto) } : {}),
      };
    };
    // Com foto primeiro: assim as linhas de duas colunas ficam da mesma altura.
    const grupo = (nome: string, tom: (typeof TONS)[keyof typeof TONS], itens: Achado[]) =>
      itens.length > 0
        ? folha.grupo(nome, tom, [...itens].sort((a, b) => Number(Boolean(b.foto)) - Number(Boolean(a.foto))).map(paraFolha), 2)
        : undefined;
    folha.y += 5;
    await grupo("Resolvidos", TONS.ok, resolvidos);
    await grupo(comControle ? "Em aberto" : "Encontrados", TONS.atencao, abertos);
    await grupo("Vistos de novo numa blitz mais nova", TONS.neutro, repetidos);
  }

  await folha.fotosDaInspecao(fotosDaInspecao);
  const pessoa = blitz.escopo === "epi" && blitz.colaboradores.length === 1 ? `-${parteDoNome(blitz.colaboradores[0])}` : "";
  return folha.fechar(
    `Inspeção de ${tipo}, ${blitz.prefixo}, ${data}. Situação em ${formatarData(diaEmBrasilia(new Date().toISOString()))}`,
    `Inspecao-${parteDoNome(tipo)}-${parteDoNome(blitz.prefixo)}${pessoa}-${blitz.data.slice(0, 10)}.pdf`,
  );
}

// ---------- As blitzes da tela ----------

interface Linha {
  blitz: BlitzResumo;
  achado: Achado;
}

export async function gerarPdfDoPeriodo(blitzes: BlitzResumo[], periodo: string, filtros: string[]): Promise<File> {
  const ordenadas = [...blitzes].sort((a, b) => a.prefixo.localeCompare(b.prefixo) || a.data.localeCompare(b.data) || a.id - b.id);
  const resolvidas: Linha[] = [];
  const abertas: Linha[] = [];
  let repetidas = 0;
  // O mesmo item, visto em duas blitzes e resolvido uma vez só, aparece nas duas: conta uma vez, na mais nova.
  const contadas = new Set<string>();
  for (const blitz of [...ordenadas].reverse()) {
    const { resolvidos, repetidos, abertos } = separar(achadosDaBlitz(blitz));
    repetidas += repetidos.length;
    abertas.push(...abertos.map((achado) => ({ blitz, achado })));
    for (const achado of resolvidos) {
      const chave = `${blitz.prefixo}|${achado.chave}|${achado.resolvidaEm}`;
      if (contadas.has(chave)) continue;
      contadas.add(chave);
      resolvidas.push({ blitz, achado });
    }
  }
  const prazos = resolvidas.map(({ blitz, achado }) => diasAteResolver(blitz, achado.resolvidaEm!)).filter((dias) => dias !== null);
  const media = prazos.length > 0 ? Math.round(prazos.reduce((soma, dias) => soma + dias, 0) / prazos.length) : null;
  const conformes = ordenadas.filter((blitz) => blitz.conforme);

  const folha = await Folha.abrir("Relatório de resoluções", periodo);
  const { doc } = folha;
  folha.campos(
    ["Inspeções", `${plural(blitzes.length, "blitz", "blitzes")} em ${plural(new Set(blitzes.map((b) => b.prefixo)).size, "equipe", "equipes")}`],
    ["Tempo médio para resolver", media === null ? "Nada resolvido ainda" : textoDoPrazo(media).replace(/^em /, "")],
  );
  if (filtros.length > 0) folha.campos(["Filtros", filtros.join(", ")]);
  folha.y += 1;
  folha.placar([
    { total: String(resolvidas.length), rotulo: resolvidas.length === 1 ? "RESOLVIDO" : "RESOLVIDOS", tom: TONS.ok },
    { total: String(abertas.length), rotulo: "EM ABERTO", tom: abertas.length > 0 ? TONS.atencao : TONS.neutro },
    { total: String(conformes.length), rotulo: conformes.length === 1 ? "BLITZ SEM PENDÊNCIA" : "BLITZES SEM PENDÊNCIA", tom: TONS.neutro },
  ]);

  // Tabela por equipe. A equipe se repete no alto da página quando continua na seguinte.
  const X_SITUACAO = MARGEM + 92;
  const X_QUANDO = MARGEM + 124;
  const tabela = (titulo: string, tom: (typeof TONS)[keyof typeof TONS], linhas: Linha[], situacao: string, quando: string) => {
    if (linhas.length === 0) return;
    const colunas = () => {
      folha.fonte(8, SUAVE);
      doc.text("Material", MARGEM + 3, folha.y + 4.6);
      doc.text(situacao, X_SITUACAO, folha.y + 4.6);
      doc.text(quando, X_QUANDO, folha.y + 4.6);
      folha.y += 6.5;
    };
    const cabecalho = (continua: boolean) => {
      folha.faixa(continua ? `${titulo} (continuação)` : `${titulo} (${linhas.length})`, tom);
      colunas();
    };
    folha.y += 6;
    if (folha.y + 40 > FIM) folha.novaPagina();
    cabecalho(false);
    const porEquipe = new Map<string, Linha[]>();
    for (const linha of linhas) porEquipe.set(linha.blitz.prefixo, [...(porEquipe.get(linha.blitz.prefixo) ?? []), linha]);
    for (const [prefixo, daEquipe] of [...porEquipe].sort(([a], [b]) => a.localeCompare(b))) {
      const nomeDaEquipe = (continua: boolean) => {
        folha.preencher(MARGEM, folha.y, UTIL, 6.8, FAIXA);
        folha.fonte(10, TINTA, "bold");
        doc.text(`${prefixo}${continua ? " (continuação)" : ""}`, MARGEM + 3, folha.y + 4.8);
        folha.fonte(8.5, SUAVE);
        doc.text(plural(daEquipe.length, "item", "itens"), MARGEM + UTIL - 3, folha.y + 4.7, { align: "right" });
        folha.y += 6.8;
      };
      daEquipe
        .sort((a, b) => a.blitz.data.localeCompare(b.blitz.data) || a.achado.dono.localeCompare(b.achado.dono) || a.achado.descricao.localeCompare(b.achado.descricao))
        .forEach(({ blitz, achado }, posicao) => {
          folha.fonte(9.5);
          const descricao = folha.quebrar(achado.descricao, X_SITUACAO - MARGEM - 7);
          folha.fonte(8);
          const origem = folha.quebrar(`Blitz de ${formatarData(blitz.data)}${achado.dono ? `, ${achado.dono}` : ""}`, X_SITUACAO - MARGEM - 7);
          const dias = achado.resolvidaEm ? diasAteResolver(blitz, achado.resolvidaEm) : null;
          const quem = achado.resolvidaEm
            ? folha.quebrar(`${dias === null ? "" : `${textoDoPrazo(dias)}, `}${achado.resolvidaPor ? `por ${achado.resolvidaPor}` : ""}`.replace(/, $/, ""), MARGEM + UTIL - X_QUANDO - 2)
            : [];
          const altura = Math.max(descricao.length * 4.2 + origem.length * 3.6, 4.2 + quem.length * 3.6) + 4;
          if (folha.y + altura + (posicao === 0 ? 6.8 : 0) > FIM) {
            folha.novaPagina();
            cabecalho(true);
            nomeDaEquipe(posicao > 0);
          } else if (posicao === 0) nomeDaEquipe(false);
          else folha.linha();
          const topo = folha.y + 4.8;
          folha.fonte(9.5);
          doc.text(descricao, MARGEM + 3, topo);
          folha.fonte(8, SUAVE);
          doc.text(origem, MARGEM + 3, topo + descricao.length * 4.2 - 0.2);
          folha.etiqueta(
            `${achado.status === "troca" ? "TROCA" : "FALTANTE"}${achado.quantidade > 1 ? ` ×${achado.quantidade}` : ""}`,
            achado.status === "troca" ? TONS.atencao : TONS.falta,
            X_SITUACAO,
            folha.y + 1.4,
            27,
          );
          if (achado.resolvidaEm) {
            folha.fonte(9.5, TONS.ok.texto, "bold");
            doc.text(formatarData(diaEmBrasilia(achado.resolvidaEm)), X_QUANDO, topo);
            folha.fonte(8, SUAVE);
            doc.text(quem, X_QUANDO, topo + 4);
          } else {
            const espera = Math.max(0, Math.round((Date.parse(diaEmBrasilia(new Date().toISOString())) - Date.parse(blitz.data.slice(0, 10))) / 86_400_000));
            folha.fonte(9.5, achado.prioridade ? TONS.falta.texto : TINTA, achado.prioridade ? "bold" : "normal");
            doc.text(`${plural(espera, "dia", "dias")}${achado.prioridade ? ", prioridade" : ""}`, X_QUANDO, topo);
          }
          folha.y += altura;
        });
    }
    folha.linha();
  };
  tabela("Resolvidos", TONS.ok, resolvidas, "Estava em", "Resolvido em");
  tabela("Em aberto", TONS.atencao, abertas, "Situação", "Em aberto há");

  if (repetidas > 0) {
    folha.y += 6;
    folha.fonte(9, SUAVE);
    const aviso = `${plural(repetidas, "item foi visto", "itens foram vistos")} de novo numa blitz mais nova da equipe e ${repetidas === 1 ? "conta" : "contam"} nela.`;
    if (folha.y + 5 > FIM) folha.novaPagina();
    doc.text(aviso, MARGEM, folha.y + 2);
    folha.y += 4;
  }

  if (conformes.length > 0) {
    folha.titulo(`Sem nenhuma pendência na inspeção (${conformes.length})`, 12);
    folha.fonte(9.5);
    for (const texto of folha.quebrar(conformes.map((b) => `${b.prefixo} (${formatarData(b.data).slice(0, 5)})`).join(",  "), UTIL)) {
      if (folha.y + 6 > FIM) folha.novaPagina();
      folha.fonte(9.5);
      doc.text(texto, MARGEM, folha.y + 3.6);
      folha.y += 4.8;
    }
  }

  return folha.fechar(
    `Relatório de resoluções, ${periodo}. Situação em ${formatarData(diaEmBrasilia(new Date().toISOString()))}`,
    `Resolucoes-${parteDoNome(periodo)}.pdf`,
  );
}
