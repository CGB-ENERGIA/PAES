// Importação da planilha de baixas (almoxarifado): material entregue a uma equipe ou colaborador resolve a pendência
// correspondente. Aqui fica só a leitura da planilha e o casamento com as pendências; quem grava é server/api.ts.
//
// Regra para resolver uma pendência aberta:
//  - mesmo material (nome igual, sem diferenciar acento, maiúscula, espaço ou pontuação, e sem contar o tamanho de
//    roupa ou calçado no fim: "Bota Dielétrica Tamanho 39" resolve "Bota Dielétrica");
//  - entregue à equipe da pendência (item da equipe, ou do colaborador que recebeu) ou ao colaborador dela. A equipe pode
//    vir com o prefixo atual ou com o antigo, que é o que o GPM continua usando ("SMT002/LIGAÇÃO NOVA");
//  - com data de baixa no dia da blitz ou depois (entrega anterior à inspeção não conta);
//  - somando quantidade suficiente (entrega parcial não resolve).

import * as XLSX from "xlsx";
import { normalizarTexto } from "../src/lib/format";
import type { BaixaIgnorada, BaixaResolvida, Equipe, Pendencia } from "../src/lib/tipos";

export interface LinhaBaixa {
  numero: number;
  // Equipe (prefixo) ou nome do colaborador que recebeu.
  alvo: string;
  recebedor: string;
  material: string;
  quantidade: number;
  // AAAA-MM-DD e o instante (com fuso do Brasil) que fica gravado em "resolvida em".
  dia: string;
  momento: string;
}

// Nomes aceitos para cada coluna, já sem acento e em minúsculas.
const COLUNAS: Record<"alvo" | "recebedor" | "material" | "quantidade" | "data", string[]> = {
  alvo: ["prefixo paes", "prefixo", "equipe"],
  recebedor: ["nom_recebedor", "recebedor", "colaborador"],
  material: ["material", "descricao"],
  quantidade: ["qtd", "quantidade"],
  data: ["data_baixa", "data baixa", "data da baixa", "data"],
};

// Texto para comparar: sem acento, em maiúscula nem pontuação.
const chave = (texto: string) => normalizarTexto(texto).replace(/[^a-z0-9]+/g, "");

// Diz de que equipe (prefixo atual) é o que está escrito na planilha. Vazio: não é prefixo conhecido.
export type Reconhecer = (alvo: string) => string[];

// Vale o prefixo atual, o antigo inteiro ("SMT002/LIGAÇÃO NOVA") e só o código antigo ("SMT002"), nesta ordem. Um prefixo
// antigo pode ter sido de duas equipes: aí voltam as duas.
export function reconhecedor(equipes: Pick<Equipe, "prefixo" | "prefixoAntigo">[]): Reconhecer {
  const atuais = new Map<string, string[]>();
  const inteiros = new Map<string, string[]>();
  const codigos = new Map<string, string[]>();
  const juntar = (mapa: Map<string, string[]>, texto: string, prefixo: string) => {
    const k = chave(texto);
    if (k) mapa.set(k, [...(mapa.get(k) ?? []), prefixo]);
  };
  for (const { prefixo, prefixoAntigo } of equipes) {
    juntar(atuais, prefixo, prefixo);
    if (!prefixoAntigo) continue;
    juntar(inteiros, prefixoAntigo, prefixo);
    juntar(codigos, prefixoAntigo.split("/")[0], prefixo);
  }
  return (alvo) => {
    const k = chave(alvo);
    return atuais.get(k) ?? inteiros.get(k) ?? codigos.get(k) ?? [];
  };
}

const dois = (valor: number) => String(valor).padStart(2, "0");

// Aceita número de data do Excel, objeto Date, "AAAA-MM-DD..." e "DD/MM/AAAA...".
function lerData(valor: unknown): { dia: string; momento: string } | null {
  let ano = 0;
  let mes = 0;
  let dia = 0;
  let hora = 12;
  let minuto = 0;
  if (typeof valor === "number" && valor > 20000 && valor < 80000) {
    const partes = XLSX.SSF.parse_date_code(valor);
    ({ y: ano, m: mes, d: dia, H: hora, M: minuto } = partes);
  } else if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    [ano, mes, dia, hora, minuto] = [valor.getFullYear(), valor.getMonth() + 1, valor.getDate(), valor.getHours(), valor.getMinutes()];
  } else if (typeof valor === "string") {
    const iso = valor.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    const brasileira = valor.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?/);
    if (iso) [ano, mes, dia, hora, minuto] = [+iso[1], +iso[2], +iso[3], iso[4] ? +iso[4] : 12, iso[5] ? +iso[5] : 0];
    else if (brasileira) {
      [dia, mes, ano] = [+brasileira[1], +brasileira[2], +brasileira[3]];
      hora = brasileira[4] ? +brasileira[4] : 12;
      minuto = brasileira[5] ? +brasileira[5] : 0;
    }
  }
  if (ano < 2000 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const diaIso = `${ano}-${dois(mes)}-${dois(dia)}`;
  return { dia: diaIso, momento: `${diaIso}T${dois(hora)}:${dois(minuto)}:00-03:00` };
}

export interface Leitura {
  linhas: LinhaBaixa[];
  invalidas: BaixaIgnorada[];
}

// Sem uma coluna com nome conhecido para a equipe (a planilha pode vir direto do GPM), vale a que mais tem prefixos.
function colunaDeEquipe(brutas: Record<string, unknown>[], cabecalhos: string[], reconhecer: Reconhecer): string | undefined {
  const contagem = cabecalhos.map((cabecalho) => ({
    cabecalho,
    total: brutas.filter((bruta) => reconhecer(String(bruta[cabecalho] ?? "")).length > 0).length,
  }));
  const melhor = contagem.sort((a, b) => b.total - a.total)[0];
  return melhor && melhor.total > 0 ? melhor.cabecalho : undefined;
}

// Usa a primeira aba que tenha as colunas de equipe, material e data. Devolve null se nenhuma tiver.
export function lerPlanilhaBaixas(bytes: Uint8Array, reconhecer: Reconhecer): Leitura | null {
  const livro = XLSX.read(bytes, { type: "array" });
  for (const nomeAba of livro.SheetNames) {
    const brutas = XLSX.utils.sheet_to_json<Record<string, unknown>>(livro.Sheets[nomeAba], { defval: "" });
    if (brutas.length === 0) continue;
    const cabecalhos = Object.keys(brutas[0]);
    const achar = (opcoes: string[]) =>
      opcoes.map((opcao) => cabecalhos.find((c) => normalizarTexto(c).trim() === opcao)).find(Boolean);
    const coluna = {
      alvo: achar(COLUNAS.alvo) ?? colunaDeEquipe(brutas, cabecalhos, reconhecer),
      recebedor: achar(COLUNAS.recebedor),
      material: achar(COLUNAS.material),
      quantidade: achar(COLUNAS.quantidade),
      data: achar(COLUNAS.data),
    };
    if (!coluna.alvo || !coluna.material || !coluna.data) continue;

    const linhas: LinhaBaixa[] = [];
    const invalidas: BaixaIgnorada[] = [];
    brutas.forEach((bruta, indice) => {
      const numero = indice + 2; // a linha 1 é o cabeçalho
      const alvo = String(bruta[coluna.alvo!] ?? "").trim();
      const material = String(bruta[coluna.material!] ?? "").trim();
      if (!alvo && !material) return;
      const data = lerData(bruta[coluna.data!]);
      const quantidade = coluna.quantidade ? Number(bruta[coluna.quantidade]) : 1;
      if (!alvo || !material || !data || !Number.isFinite(quantidade) || quantidade <= 0) {
        const motivo = !data ? "data inválida" : !alvo ? "sem equipe" : !material ? "sem material" : "quantidade inválida";
        invalidas.push({ linha: numero, alvo, material, dia: data?.dia ?? "", motivo });
        return;
      }
      linhas.push({
        numero,
        alvo,
        recebedor: coluna.recebedor ? String(bruta[coluna.recebedor] ?? "").trim() : "",
        material,
        quantidade,
        ...data,
      });
    });
    return { linhas, invalidas };
  }
  return null;
}

// A linha foi entregue a quem deve receber esta pendência? (sem olhar data nem quantidade)
function destino(linha: LinhaBaixa, p: Pendencia, reconhecer: Reconhecer): boolean {
  const equipes = reconhecer(linha.alvo);
  if (equipes.includes(p.prefixo)) {
    // Com o nome de quem recebeu não há dúvida. Item da equipe não se resolve por um prefixo antigo de duas equipes.
    return p.colaborador ? chave(linha.recebedor) === chave(p.colaborador) : equipes.length === 1;
  }
  return !!p.colaborador && chave(linha.alvo) === chave(p.colaborador);
}

// Tamanho de roupa ou calçado no fim do nome: "Tam 42/44.M", "Tam 3.M", "Tam GG", "Tamanho 39". O almoxarifado dá
// baixa por tamanho e a pendência é do material sem tamanho. Medidas ("Tamanho 50 M", "Tam 1650Mm") não entram.
const TAMANHO =
  /\s+tam(?:anho)?\.?\s*(?:\d{1,2}(?:\s*\/\s*\d{1,2})?\s*\.\s*(?:pp|p|m|g|gg|xg|xgg|eg|egg)|\d{2}|pp|p|m|g|gg|xg|xgg|eg|egg)\s*$/;

function mesmoMaterial(linha: LinhaBaixa, p: Pendencia): boolean {
  const descricao = chave(p.descricao);
  return chave(linha.material) === descricao || chave(normalizarTexto(linha.material).replace(TAMANHO, "")) === descricao;
}

export interface Casamento {
  resolver: (BaixaResolvida & { chave: string; momento: string })[];
  ignoradas: BaixaIgnorada[];
}

export function casarBaixas(linhas: LinhaBaixa[], pendencias: Pendencia[], reconhecer: Reconhecer): Casamento {
  const ordenadas = [...linhas].sort((a, b) => a.momento.localeCompare(b.momento));
  const saldo = new Map(ordenadas.map((linha) => [linha.numero, linha.quantidade]));
  const usadas = new Set<number>();
  const resolver: Casamento["resolver"] = [];
  const parciais = new Set<number>();

  const abertas = pendencias
    .filter((p) => p.resolvidaEm === null)
    // Primeiro as do colaborador, que só a entrega para ele atende; depois as da equipe, das mais antigas às novas.
    .sort((a, b) => Number(!a.colaborador) - Number(!b.colaborador) || a.data.localeCompare(b.data));

  for (const p of abertas) {
    const candidatas = ordenadas.filter(
      (l) => saldo.get(l.numero)! > 0 && l.dia >= p.data && mesmoMaterial(l, p) && destino(l, p, reconhecer),
    );
    const disponivel = candidatas.reduce((soma, l) => soma + saldo.get(l.numero)!, 0);
    if (candidatas.length === 0) continue;
    if (disponivel < p.quantidade) {
      candidatas.forEach((l) => parciais.add(l.numero));
      continue;
    }
    let falta = p.quantidade;
    let ultima = candidatas[0];
    let entregue = 0;
    for (const l of candidatas) {
      if (falta <= 0) break;
      const usar = Math.min(falta, saldo.get(l.numero)!);
      saldo.set(l.numero, saldo.get(l.numero)! - usar);
      usadas.add(l.numero);
      falta -= usar;
      entregue += usar;
      ultima = l;
    }
    resolver.push({
      chave: p.chave,
      momento: ultima.momento,
      prefixo: p.prefixo,
      colaborador: p.colaborador,
      material: p.descricao,
      status: p.status,
      quantidade: p.quantidade,
      entregue,
      dataBlitz: p.data,
      dataBaixa: ultima.dia,
    });
  }

  const ignoradas: BaixaIgnorada[] = [];
  for (const l of linhas) {
    if (usadas.has(l.numero)) continue;
    const equipes = reconhecer(l.alvo);
    const doDestino = pendencias.filter((p) => destino(l, p, reconhecer));
    const doMaterial = doDestino.filter((p) => mesmoMaterial(l, p));
    let motivo: string;
    if (parciais.has(l.numero)) motivo = "quantidade entregue menor que a pendência";
    else if (doMaterial.some((p) => p.resolvidaEm === null && p.data > l.dia)) motivo = "entregue antes da inspeção";
    else if (doMaterial.some((p) => p.resolvidaEm !== null)) motivo = "pendência já resolvida";
    else if (doMaterial.length > 0) motivo = "já atendida por outra linha";
    else if (equipes.length > 1) motivo = `prefixo antigo de duas equipes (${equipes.join(" e ")})`;
    else if (doDestino.length === 0) motivo = "equipe ou colaborador sem pendência";
    else motivo = "material não está entre as pendências";
    ignoradas.push({ linha: l.numero, alvo: l.alvo, material: l.material, dia: l.dia, motivo });
  }

  return { resolver, ignoradas };
}
