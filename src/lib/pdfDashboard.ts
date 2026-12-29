import { DIAS_PENDENCIA_ANTIGA } from "./compartilhado";
import { formatarData, formatarMes } from "./format";
import { Folha, TONS, VINHO, parteDoNome, type CelulaDaLista } from "./pdfBase";
import { diasEntre, hojeEmBrasilia, plural, situacaoEm } from "./pdfPainel";
import type { Dashboard, RankingEquipe } from "./tipos";

// Relatório do Dashboard, para a gestão: na primeira página, os números do período; depois, como está cada equipe.

export interface DadosDoRelatorio {
  dados: Dashboard;
  periodo: string;
  // Equipes inspecionadas por processo.
  cobertura: { nome: string; total: number; feitas: number }[];
  comPendencia: RankingEquipe[];
  emDia: RankingEquipe[];
  semBlitz: RankingEquipe[];
  descricaoDa: (equipe: RankingEquipe) => string;
  // Os da lista de equipes.
  filtros: string[];
}

// Os mais urgentes cabem na primeira página; a lista inteira é o relatório do Controle por material.
const MATERIAIS_NO_RESUMO = 12;

const nomeMes = (mes: string) => formatarMes(mes).split(" ")[0];
const idade = (dia: string) => {
  const dias = Math.max(0, diasEntre(dia, hojeEmBrasilia()));
  return dias === 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
};

export async function gerarPdfDoDashboard({ dados: d, periodo, cobertura, comPendencia, emDia, semBlitz, descricaoDa, filtros }: DadosDoRelatorio): Promise<File> {
  const p = d.pendencias;
  const folha = await Folha.abrir("Resumo das inspeções", periodo);

  folha.placar([
    { total: String(d.equipesParticipantes), rotulo: d.equipesParticipantes === 1 ? "EQUIPE" : "EQUIPES", tom: TONS.neutro },
    { total: String(d.totalBlitzes), rotulo: d.totalBlitzes === 1 ? "BLITZ" : "BLITZES", tom: TONS.neutro },
    ...(p
      ? [
          { total: String(p.resolvidas), rotulo: p.resolvidas === 1 ? "RESOLVIDO" : "RESOLVIDOS", tom: TONS.ok },
          { total: String(p.abertas), rotulo: "EM ABERTO", tom: p.abertas > 0 ? TONS.atencao : TONS.neutro },
        ]
      : []),
  ]);

  // ---- Inspeções ----
  folha.titulo(d.mes ? `Equipes inspecionadas em ${nomeMes(d.mes)}` : "Equipes já inspecionadas", 20);
  folha.y += 1;
  folha.barra("Todas", d.equipesParticipantes, d.equipesTotais, VINHO);
  for (const linha of cobertura) folha.barra(linha.nome, linha.feitas, linha.total, VINHO);
  if (d.anterior) {
    folha.frase(
      d.anterior.blitzes > 0
        ? `Em ${nomeMes(d.anterior.mes)} foram ${plural(d.anterior.equipes, "equipe", "equipes")} e ${plural(d.anterior.blitzes, "blitz", "blitzes")}.`
        : `Nenhuma blitz em ${nomeMes(d.anterior.mes)}.`,
    );
  } else if (d.desde) folha.frase(`Contando desde ${formatarData(d.desde)}, a data da primeira blitz.`);

  // ---- Pendências ----
  if (p) {
    folha.titulo("Trocas e Faltantes", 20);
    folha.y += 1;
    if (p.encontradas > 0) folha.barra(d.mes ? `Resolvidos de ${nomeMes(d.mes)}` : "Resolvidos", p.resolvidas, p.encontradas, TONS.ok.texto);
    else folha.frase(`Nenhuma Troca ou Faltante nas blitzes${d.mes ? " do mês" : ""}.`);
    folha.frase(
      p.abertas === 0
        ? "Nada em aberto agora, contando todas as datas."
        : `Em aberto agora, contando todas as datas: ${plural(p.abertas, "item", "itens")} em ${plural(p.equipes, "equipe", "equipes")}${p.antigas > 0 ? `, ${p.antigas} há mais de ${DIAS_PENDENCIA_ANTIGA} dias` : ""}.`,
    );
    if (p.prioridade.itens > 0) {
      folha.frase(
        `${plural(p.prioridade.itens, "item de prioridade", "itens de prioridade")} em ${plural(p.prioridade.equipes, "equipe", "equipes")}: providenciar com urgência.`,
        TONS.falta.texto,
      );
    }
  }

  // ---- Materiais ----
  const materiais = d.materiais.slice(0, MATERIAIS_NO_RESUMO);
  folha.lista(
    "O que mais falta agora",
    TONS.atencao,
    [
      { titulo: "Material", largura: 112 },
      { titulo: "Itens", largura: 20, direita: true },
      { titulo: "Unidades", largura: 24, direita: true },
      { titulo: "Equipes", largura: 24, direita: true },
    ],
    materiais.map((m) => [
      m.prioridade ? { texto: `${m.descricao} (prioridade)`, cor: TONS.falta.texto } : m.descricao,
      String(m.itens),
      String(m.unidades),
      String(m.equipes),
    ]),
    d.materiais.length > materiais.length ? `os ${materiais.length} primeiros de ${d.materiais.length}` : undefined,
  );

  // ---- Equipes ----
  folha.novaPagina();
  folha.y -= 5;
  folha.titulo(d.mes ? `Situação das equipes em ${nomeMes(d.mes)}` : "Situação das equipes", 30);
  if (filtros.length > 0) folha.frase(`Filtro das equipes: ${filtros.join(", ")}.`);
  if (comPendencia.some((e) => e.prioritarias > 0)) folha.frase("Em vermelho, as equipes com item de prioridade em aberto.");
  const comuns = [
    { titulo: "Equipe", largura: 36 },
    { titulo: "Tipo, processo e base", largura: 69 },
    { titulo: "Última blitz", largura: 38 },
  ];
  const contas = [...comuns, { titulo: "Em aberto", largura: 17, direita: true }, { titulo: "Resolvidos", largura: 20, direita: true }];
  const linhaComContas = (e: RankingEquipe, dia: string | null): CelulaDaLista[] => {
    const abertas = e.pendenciasAbertas === null ? "" : String(e.pendenciasAbertas);
    const urgente = e.prioritarias > 0;
    return [
      urgente ? { texto: e.prefixo, cor: TONS.falta.texto } : e.prefixo,
      descricaoDa(e),
      dia ? `${formatarData(dia)}, ${idade(dia)}` : "",
      urgente ? { texto: abertas, cor: TONS.falta.texto } : abertas,
      e.pendenciasResolvidas === null ? "" : String(e.pendenciasResolvidas),
    ];
  };

  folha.lista("Com pendência", TONS.atencao, contas, comPendencia.map((e) => linhaComContas(e, e.ultimaData)));
  folha.lista(
    "Em dia",
    TONS.ok,
    [...comuns, { titulo: "Tudo resolvido em", largura: 37 }],
    emDia.map((e) => [
      e.prefixo,
      descricaoDa(e),
      e.ultimaData ? `${formatarData(e.ultimaData)}, ${idade(e.ultimaData)}` : "",
      e.conforme ? "Certo já na blitz" : e.regularizadaEm ? formatarData(e.regularizadaEm) : "",
    ]),
  );

  // Quem já teve blitz em outro mês, com a data dela; quem nunca teve não tem o que mostrar além do nome.
  const antigas = semBlitz.filter((e) => e.ultimaDeTodas);
  const nunca = semBlitz.filter((e) => !e.ultimaDeTodas);
  if (d.mes) folha.lista(`Sem blitz em ${nomeMes(d.mes)}, inspecionadas antes`, TONS.neutro, contas, antigas.map((e) => linhaComContas(e, e.ultimaDeTodas)));
  const grupos = new Map<string, string[]>();
  for (const e of nunca) {
    const chave = `${e.processo ?? "Sem processo"}, ${e.base ? `base ${e.base}` : "sem base"}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), e.prefixo]);
  }
  folha.lista(
    "Nunca inspecionadas",
    TONS.neutro,
    [
      { titulo: "Processo e base", largura: 44 },
      { titulo: "Equipes", largura: 122 },
      { titulo: "Total", largura: 14, direita: true },
    ],
    [...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([chave, prefixos]) => [chave, prefixos.join(", "), String(prefixos.length)]),
    String(nunca.length),
  );

  return folha.fechar(`Resumo das inspeções, ${periodo}. ${situacaoEm()}`, `Resumo-das-inspecoes-${parteDoNome(periodo)}.pdf`);
}
