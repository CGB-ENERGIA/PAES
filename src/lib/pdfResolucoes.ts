import { achadosDaBlitz, type Achado } from "./achados";
import { blitzDoEncarregado } from "./compartilhado";
import { diaEmBrasilia, formatarData } from "./format";
import { FIM, Folha, SUAVE, TINTA, MARGEM, TONS, UTIL, parteDoNome, type CelulaDaLista, type GrupoDaTabela, type ItemDaFolha } from "./pdfBase";
import { comoFoiResolvido, diasAteResolver, diasEntre, etiquetaDaSituacao, hojeEmBrasilia, lerFoto, plural, situacaoEm, textoDoPrazo } from "./pdfPainel";
import type { BlitzResumo, ItemVerificado } from "./tipos";

// Relatórios da aba Blitzes, com o que foi resolvido em destaque: de uma blitz (com as fotos) ou das que estão na tela.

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

// Todos os materiais verificados: como cada um estava na inspeção e como está agora. Um bloco para os itens da equipe e um
// para cada colaborador, quando há mais de um.
function listaCompleta(folha: Folha, blitz: BlitzResumo, itens: ItemVerificado[]) {
  const achados = new Map(achadosDaBlitz(blitz).map((achado) => [achado.chave, achado]));
  const comControle = blitz.pendencias !== undefined;
  const discreto = (texto: string): CelulaDaLista => ({ texto, cor: SUAVE, leve: true });
  const nome = (texto: string): CelulaDaLista => ({ texto, cor: TINTA, leve: true });

  const contas = { ok: 0, resolvidos: 0, pendentes: 0 };
  const linhaDe = (item: ItemVerificado): CelulaDaLista[] => {
    const base = [nome(item.descricao), String(item.exigida)];
    if (item.status === "ok") {
      contas.ok++;
      return [...base, discreto("OK"), ...(comControle ? [discreto("OK")] : [])];
    }
    const achado = achados.get(item.colaborador === null ? String(item.itemId) : `${item.itemId}:${item.colaborador}`);
    const troca = item.status === "nao_ok";
    const quantas = achado && achado.quantidade > 1 ? ` ×${achado.quantidade}` : "";
    const naInspecao = { texto: `${troca ? "Troca" : "Faltante"}${quantas}`, cor: troca ? TONS.atencao.texto : TONS.falta.texto };
    if (achado?.resolvidaEm) contas.resolvidos++;
    else contas.pendentes++;
    if (!comControle) return [...base, naInspecao];
    if (achado?.resolvidaEm) return [...base, naInspecao, { texto: `Resolvido em ${formatarData(diaEmBrasilia(achado.resolvidaEm))}`, cor: TONS.ok.texto }];
    return [...base, naInspecao, { texto: achado?.repetidaEm ? "Visto de novo" : "Em aberto", cor: TONS.atencao.texto }];
  };

  const blocos = new Map<string, CelulaDaLista[][]>();
  for (const item of itens) {
    const dono = item.colaborador ?? "";
    blocos.set(dono, [...(blocos.get(dono) ?? []), linhaDe(item)]);
  }
  const naoSeAplica = blitz.naoSeAplica.map((item) => [nome(item.descricao), "", discreto("N/A"), ...(comControle ? [discreto("Não se aplica")] : [])]);

  folha.titulo("Lista completa dos materiais", 40);
  const partes = [
    `${contas.ok} ${contas.ok === 1 ? "já estava" : "já estavam"} OK`,
    ...(contas.resolvidos > 0 ? [`${contas.resolvidos} ${contas.resolvidos === 1 ? "estava pendente e foi resolvido" : "estavam pendentes e foram resolvidos"}`] : []),
    ...(contas.pendentes > 0 ? [`${contas.pendentes} ${contas.pendentes === 1 ? "continua" : "continuam"} em aberto`] : []),
    ...(naoSeAplica.length > 0 ? [`${naoSeAplica.length} N/A`] : []),
  ];
  folha.frase(`${partes.join(", ")}.`);

  const colunas = [
    { titulo: "Material", largura: comControle ? 95 : 139 },
    { titulo: "Exigidos", largura: 17, direita: true },
    { titulo: "Na inspeção", largura: 24 },
    ...(comControle ? [{ titulo: "Agora", largura: 44 }] : []),
  ];
  const nomeDoBloco = (dono: string) => (dono === "" ? "Materiais da equipe" : blocos.size > 1 ? `EPI de ${dono}` : "Materiais do colaborador");
  for (const [dono, linhas] of [...blocos].sort(([a], [b]) => Number(a !== "") - Number(b !== "") || a.localeCompare(b))) {
    folha.lista(nomeDoBloco(dono), TONS.neutro, colunas, linhas);
  }
  folha.lista("Não se aplica", TONS.neutro, colunas, naoSeAplica);
}

export async function gerarPdfDaBlitz(blitz: BlitzResumo, itens: ItemVerificado[], nomeTipo: string): Promise<File> {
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
      const dias = achado.resolvidaEm ? diasAteResolver(blitz.data, achado.resolvidaEm) : null;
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
  if (itens.length > 0) listaCompleta(folha, blitz, itens);
  const pessoa = blitz.escopo === "epi" && blitz.colaboradores.length === 1 ? `-${parteDoNome(blitz.colaboradores[0])}` : "";
  return folha.fechar(
    `Inspeção de ${tipo}, ${blitz.prefixo}, ${data}. ${situacaoEm()}`,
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
  const prazos = resolvidas.map(({ blitz, achado }) => diasAteResolver(blitz.data, achado.resolvidaEm!)).filter((dias) => dias !== null);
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

  const porEquipe = (linhas: Linha[]): GrupoDaTabela[] => {
    const equipes = new Map<string, Linha[]>();
    for (const linha of linhas) equipes.set(linha.blitz.prefixo, [...(equipes.get(linha.blitz.prefixo) ?? []), linha]);
    return [...equipes]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([nome, daEquipe]) => ({
        nome,
        resumo: plural(daEquipe.length, "item", "itens"),
        linhas: daEquipe
          .sort((a, b) => a.blitz.data.localeCompare(b.blitz.data) || a.achado.dono.localeCompare(b.achado.dono) || a.achado.descricao.localeCompare(b.achado.descricao))
          .map(({ blitz, achado }) => ({
            nome: achado.descricao,
            origem: `Blitz de ${formatarData(blitz.data)}${achado.dono ? `, ${achado.dono}` : ""}`,
            situacao: etiquetaDaSituacao(achado.status, achado.quantidade),
            quando: achado.resolvidaEm
              ? { texto: formatarData(diaEmBrasilia(achado.resolvidaEm)), cor: TONS.ok.texto }
              : {
                  texto: `${plural(Math.max(0, diasEntre(blitz.data, hojeEmBrasilia())), "dia", "dias")}${achado.prioridade ? ", prioridade" : ""}`,
                  cor: achado.prioridade ? TONS.falta.texto : undefined,
                },
            complemento: achado.resolvidaEm ? comoFoiResolvido(blitz.data, achado.resolvidaEm, achado.resolvidaPor) : undefined,
          })),
      }));
  };
  folha.tabela("Resolvidos", TONS.ok, { nome: "Material", situacao: "Estava em", quando: "Resolvido em" }, porEquipe(resolvidas));
  folha.tabela("Em aberto", TONS.atencao, { nome: "Material", situacao: "Situação", quando: "Em aberto há" }, porEquipe(abertas));

  if (repetidas > 0) {
    folha.y += 4;
    folha.frase(`${plural(repetidas, "item foi visto", "itens foram vistos")} de novo numa blitz mais nova da equipe e ${repetidas === 1 ? "conta" : "contam"} nela.`);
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
    `Relatório de resoluções, ${periodo}. ${situacaoEm()}`,
    `Resolucoes-${parteDoNome(periodo)}.pdf`,
  );
}
