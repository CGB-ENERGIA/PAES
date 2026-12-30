import * as XLSX from "xlsx";
import { BASES, type Base, type ConsumoDoMes, type PorBase, type SaldoLido, type TipoEstoque } from "./estoque";
import { normalizarTexto } from "./format";

// Lê os dois relatórios do GPM que alimentam o estoque: o saldo atual e as baixas. O arquivo é reconhecido pelas colunas,
// então não importa o nome dele nem o da aba, e um arquivo com as duas abas traz os dois.

export interface LeituraEstoque {
  saldo: { referencia: string | null; itens: SaldoLido[] } | null;
  consumo: ConsumoDoMes[] | null;
  // Linhas sem código, quantidade, base ou data que dê para ler.
  ignoradas: number;
}

const COLUNAS_SALDO = {
  base: ["base", "estoque"],
  codigo: ["codigo", "cod_mater", "cod gpm"],
  material: ["material", "descricao"],
  quantidade: ["qtd disponivel", "quantidade disponivel"],
};
const COLUNAS_BAIXA = {
  base: ["estoque_origem", "estoque origem"],
  codigo: ["cod_mater", "codigo"],
  data: ["data_baixa", "data baixa", "data da baixa"],
  quantidade: ["qtd", "quantidade"],
};
// As colunas que podem faltar.
const TIPO = ["tipo"];
const ULTIMA_SAIDA = ["ultima saida"];

type Linha = unknown[];
const chave = (valor: unknown) => normalizarTexto(String(valor ?? "")).replace(/\s+/g, " ").trim();
const achar = (cabecalho: string[], nomes: string[]) => cabecalho.findIndex((titulo) => nomes.includes(titulo));

function localizar<T extends string>(cabecalho: string[], colunas: Record<T, string[]>): Record<T, number> | null {
  const posicoes = Object.entries<string[]>(colunas).map(([nome, nomes]) => [nome, achar(cabecalho, nomes)] as const);
  return posicoes.every(([, posicao]) => posicao >= 0) ? (Object.fromEntries(posicoes) as Record<T, number>) : null;
}

// "1729-SESMT_BCB" e "  SESMT_BCB" são a base BCB.
function lerBase(valor: unknown): Base | null {
  const nome = String(valor ?? "").toUpperCase().match(/SESMT[_ ]([A-Z]+)/)?.[1];
  return BASES.find((base) => base === nome) ?? null;
}

// Em texto, o número vem no formato brasileiro: "1.234,5".
function lerNumero(valor: unknown): number {
  if (typeof valor === "number") return valor;
  const texto = String(valor ?? "").trim();
  if (!texto) return NaN;
  return Number(texto.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(texto) ? texto.replace(/\./g, "").replace(",", ".") : texto);
}

function lerCodigo(valor: unknown): number | null {
  const codigo = lerNumero(valor);
  return Number.isInteger(codigo) && codigo > 0 ? codigo : null;
}

// Aceita número de data do Excel, "DD/MM/AAAA..." e "AAAA-MM-DD...".
function lerDia(valor: unknown): string | null {
  if (typeof valor === "number" && valor > 20000 && valor < 80000) {
    return new Date(Math.floor(valor - 25569) * 86_400_000).toISOString().slice(0, 10);
  }
  const brasileira = String(valor ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const dia = brasileira
    ? `${brasileira[3]}-${brasileira[2].padStart(2, "0")}-${brasileira[1].padStart(2, "0")}`
    : (String(valor ?? "").trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "");
  return Number.isNaN(Date.parse(dia)) ? null : dia;
}

function lerTipo(valor: unknown): TipoEstoque {
  const tipo = chave(valor);
  return tipo.startsWith("epi") ? "EPI" : tipo.startsWith("epc") ? "EPC" : "FERRAMENTA";
}

const limpar = (valor: unknown) => String(valor ?? "").replace(/\s+/g, " ").trim();
const acumular = (alvo: PorBase<number>, base: Base, quantidade: number) => (alvo[base] = (alvo[base] ?? 0) + quantidade);

export function lerPlanilhaEstoque(bytes: Uint8Array): LeituraEstoque {
  // raw: em CSV e HTML os valores ficam como texto. Sem isso, "03/11/2026" seria lido como 11 de março.
  const livro = XLSX.read(bytes, { type: "array", dense: true, raw: true, cellFormula: false, cellHTML: false, cellText: false });
  const leitura: LeituraEstoque = { saldo: null, consumo: null, ignoradas: 0 };

  for (const nome of livro.SheetNames) {
    const linhas = XLSX.utils.sheet_to_json<Linha>(livro.Sheets[nome], { header: 1, raw: true, blankrows: false });
    // O cabeçalho pode vir depois de um título.
    for (let topo = 0; topo < Math.min(linhas.length, 12); topo++) {
      const cabecalho = Array.from(linhas[topo], chave);
      const daBaixa = leitura.consumo ? null : localizar(cabecalho, COLUNAS_BAIXA);
      const doSaldo = leitura.saldo || daBaixa ? null : localizar(cabecalho, COLUNAS_SALDO);
      if (daBaixa) lerBaixas(linhas.slice(topo + 1), daBaixa);
      else if (doSaldo) lerSaldo(linhas.slice(topo + 1), doSaldo, achar(cabecalho, TIPO), achar(cabecalho, ULTIMA_SAIDA));
      else continue;
      break;
    }
  }
  return leitura;

  function lerSaldo(linhas: Linha[], coluna: Record<keyof typeof COLUNAS_SALDO, number>, tipo: number, ultimaSaida: number) {
    const itens = new Map<number, SaldoLido>();
    let referencia: string | null = null;
    for (const linha of linhas) {
      const codigo = lerCodigo(linha[coluna.codigo]);
      const base = lerBase(linha[coluna.base]);
      const quantidade = lerNumero(linha[coluna.quantidade]);
      if (codigo === null || base === null || Number.isNaN(quantidade)) {
        leitura.ignoradas++;
        continue;
      }
      let item = itens.get(codigo);
      if (!item) itens.set(codigo, (item = { codigo, descricao: limpar(linha[coluna.material]), tipo: lerTipo(linha[tipo]), saldos: {} }));
      acumular(item.saldos, base, quantidade);
      const dia = lerDia(linha[ultimaSaida]);
      if (dia && (referencia === null || dia > referencia)) referencia = dia;
    }
    if (itens.size > 0) leitura.saldo = { referencia, itens: [...itens.values()] };
  }

  function lerBaixas(linhas: Linha[], coluna: Record<keyof typeof COLUNAS_BAIXA, number>) {
    const meses = new Map<string, ConsumoDoMes>();
    for (const linha of linhas) {
      const codigo = lerCodigo(linha[coluna.codigo]);
      const base = lerBase(linha[coluna.base]);
      const dia = lerDia(linha[coluna.data]);
      const quantidade = lerNumero(linha[coluna.quantidade]);
      if (codigo === null || base === null || dia === null || Number.isNaN(quantidade)) {
        leitura.ignoradas++;
        continue;
      }
      const mes = dia.slice(0, 7);
      let doMes = meses.get(mes);
      if (!doMes) meses.set(mes, (doMes = { mes, ate: dia, linhas: 0, dados: {} }));
      doMes.linhas++;
      if (dia > doMes.ate) doMes.ate = dia;
      acumular((doMes.dados[codigo] ??= {}), base, quantidade);
    }
    if (meses.size > 0) leitura.consumo = [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes));
  }
}
