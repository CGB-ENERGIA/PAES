// Estoque: os tipos e as contas, usados pelo painel e pelo servidor.

// As bases do almoxarifado (SESMT) no GPM. GERAL é o estoque central.
export const BASES = ["GERAL", "BCB", "STI", "PDT", "ITM", "PDS", "BDC"] as const;
export type Base = (typeof BASES)[number];
export const nomeDaBase = (base: Base) => (base === "GERAL" ? "Geral" : base);

export const TIPOS_ESTOQUE = ["EPI", "EPC", "FERRAMENTA"] as const;
export type TipoEstoque = (typeof TIPOS_ESTOQUE)[number];
export const NOME_DO_TIPO: Record<TipoEstoque, string> = { EPI: "EPI", EPC: "EPC", FERRAMENTA: "Ferramenta" };

export type PorBase<T> = Partial<Record<Base, T>>;
export type OrigemMinimo = "planilha" | "calculado" | "manual";

export interface Regras {
  // Por quantos meses o mínimo precisa durar.
  cobertura: number;
  // Folga sobre a média, em %.
  margem: number;
  // Quantos dos últimos meses completos entram na média. Nulo: todos.
  janela: number | null;
}

export interface DadosItemEstoque {
  descricao: string;
  totvs: string | null;
  tipo: TipoEstoque;
  preco: number;
  minimo: number;
  mobilizacao: number;
  comprar: boolean;
  observacao: string | null;
  ativo: boolean;
}

export interface ItemEstoque extends DadosItemEstoque {
  codigo: number;
  minimoAnterior: number | null;
  minimoOrigem: OrigemMinimo;
  saldos: PorBase<number>;
  // Já pedido e ainda não recebido.
  aCaminho: number;
  // Uma posição por mês de `meses`.
  consumo: PorBase<number[]>;
}

export interface MesDeConsumo {
  mes: string;
  ate: string;
  linhas: number;
  // Falso: as baixas do mês não chegam ao fim dele, então ele fica fora da média.
  completo: boolean;
}

export interface SaldoLido {
  codigo: number;
  descricao: string;
  tipo: TipoEstoque;
  saldos: PorBase<number>;
}

// Um material de um pedido que ainda não chegou por inteiro.
export interface PedidoAberto {
  id: number;
  // Os materiais marcados juntos têm o mesmo lote.
  lote: string;
  codigo: number;
  descricao: string;
  preco: number;
  quantidade: number;
  chegou: number;
  pedidoEm: string;
  numero: string | null;
  // Estoque do material no dia do pedido.
  saldo: number;
}

export interface NovoPedido {
  numero: string | null;
  pedidoEm: string;
  itens: { codigo: number; quantidade: number }[];
}

// `chegou` é o total recebido até agora. Encerrar sem ter chegado tudo cancela o resto.
export interface AndamentoDoPedido {
  id: number;
  chegou: number;
  encerrar: boolean;
}

export interface DadosEstoque {
  // Falso enquanto a migração não roda.
  noBanco: boolean;
  itens: ItemEstoque[];
  meses: MesDeConsumo[];
  saldo: { referencia: string | null; importadoEm: string; importadoPor: string | null } | null;
  regras: Regras;
  // Nulo enquanto a migração dos pedidos não roda.
  pedidos: PedidoAberto[] | null;
  // Têm saldo no GPM, mas não estão na lista acompanhada.
  foraDaLista: { codigo: number; descricao: string; tipo: TipoEstoque; quantidade: number }[];
}

export interface ImportacaoSaldo {
  arquivo: string;
  referencia: string | null;
  itens: SaldoLido[];
}

export interface ConsumoDoMes {
  mes: string;
  ate: string;
  linhas: number;
  dados: Record<string, PorBase<number>>;
}

// ---------- Contas ----------

const somar = (valores: Iterable<number | undefined>) => {
  let total = 0;
  for (const valor of valores) total += valor ?? 0;
  return total;
};

export const emEstoque = (item: ItemEstoque) => somar(Object.values(item.saldos));

// O que está livre: o estoque menos o que foi reservado para equipes novas.
export const disponivel = (item: ItemEstoque) => emEstoque(item) - item.mobilizacao;

// O que falta para o mínimo, sem contar o que já foi pedido.
export const aComprar = (item: ItemEstoque) => (item.comprar ? Math.max(0, item.minimo - disponivel(item) - item.aCaminho) : 0);

export const valorDaCompra = (item: ItemEstoque) => aComprar(item) * item.preco;

export type Situacao = "zerado" | "abaixo" | "ok" | "fora";

// Sem nenhuma unidade vem primeiro, mesmo no que não se compra: a falta existe do mesmo jeito.
export function situacaoDe(item: ItemEstoque): Situacao {
  if (disponivel(item) <= 0) return "zerado";
  if (!item.comprar) return "fora";
  return disponivel(item) >= item.minimo ? "ok" : "abaixo";
}

// Os filtros da tela. O que não se compra e está sem estoque aparece nos dois.
export const estaEm = (item: ItemEstoque, situacao: Situacao) => (situacao === "fora" ? !item.comprar : situacaoDe(item) === situacao);

// O mês conta como completo se a última baixa caiu nos quatro últimos dias dele (fim de semana e feriado não têm baixa).
export function mesCompleto(mes: string, ate: string): boolean {
  const [ano, numero] = mes.split("-").map(Number);
  const ultimoDia = new Date(Date.UTC(ano, numero, 0)).getUTCDate();
  return Number(ate.slice(8, 10)) > ultimoDia - 4;
}

// As posições, em `meses`, que entram na média.
export function mesesDaMedia(meses: MesDeConsumo[], janela: number | null): number[] {
  const completos = meses.flatMap((mes, indice) => (mes.completo ? [indice] : []));
  return janela === null ? completos : completos.slice(-janela);
}

export const mediaDaBase = (item: ItemEstoque, base: Base, posicoes: number[]) =>
  posicoes.length === 0 ? 0 : somar(posicoes.map((posicao) => item.consumo[base]?.[posicao])) / posicoes.length;

export const mediaMensal = (item: ItemEstoque, posicoes: number[]) =>
  somar((Object.keys(item.consumo) as Base[]).map((base) => mediaDaBase(item, base, posicoes)));

// O material visto de uma base só: o saldo e o consumo dela, e a parte dela no mínimo, na proporção do que consome.
// Nulo se a base não tem nem consome o material.
export function vistoDaBase(item: ItemEstoque, base: Base, posicoes: number[]): ItemEstoque | null {
  const tem = item.saldos[base] ?? 0;
  const daBase = mediaDaBase(item, base, posicoes);
  if (tem === 0 && daBase === 0) return null;
  const parte = daBase > 0 ? daBase / mediaMensal(item, posicoes) : 0;
  return {
    ...item,
    saldos: { [base]: tem },
    consumo: { [base]: item.consumo[base] ?? [] },
    minimo: Math.ceil(Math.round(item.minimo * parte * 1e6) / 1e6),
    mobilizacao: 0,
    aCaminho: 0,
  };
}

// Bases sem nenhuma unidade de um material que elas usam todo mês.
export const basesEmFalta = (item: ItemEstoque, posicoes: number[]) =>
  BASES.filter((base) => (item.saldos[base] ?? 0) <= 0 && mediaDaBase(item, base, posicoes) >= 1);

export const consumoNoMes = (item: ItemEstoque, posicao: number) =>
  somar(Object.values(item.consumo).map((meses) => meses?.[posicao]));

// Média do mês, com a folga, vezes os meses de cobertura. Arredonda para cima, sem contar a sobra do ponto flutuante.
export const minimoCalculado = (media: number, regras: Pick<Regras, "cobertura" | "margem">) =>
  Math.ceil(Math.round(media * (1 + regras.margem / 100) * regras.cobertura * 1e6) / 1e6);

// ---------- Textos ----------

const umaCasa = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
export const comUmaCasa = (valor: number) => umaCasa.format(valor);

// Material não sai pela metade: a média aparece arredondada. As contas continuam com o valor exato.
export const textoDaMedia = (media: number) => (media === 0 ? "0" : media < 1 ? "menos de 1" : umaCasa.format(Math.round(media)));

// Quantos meses a quantidade dura no ritmo da média.
export const duracao = (quantidade: number, media: number) => (media > 0 ? Math.max(0, quantidade) / media : null);

export function textoDaDuracao(meses: number | null): string {
  if (meses === null) return "Sem consumo";
  if (meses === 0) return "Acabou";
  if (meses < 1) return "Menos de 1 mês";
  if (meses > 24) return "Mais de 2 anos";
  const texto = comUmaCasa(meses);
  return `${texto} ${texto === "1" ? "mês" : "meses"}`;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
// "2026-10" vira "out/2026".
export const mesCurto = (mes: string) => `${MESES[Number(mes.slice(5)) - 1]}/${mes.slice(0, 4)}`;
