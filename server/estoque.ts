import {
  BASES,
  mesCompleto,
  emEstoque,
  TIPOS_ESTOQUE,
  type Base,
  type ConsumoDoMes,
  type DadosEstoque,
  type DadosItemEstoque,
  type ImportacaoSaldo,
  type ItemEstoque,
  type OrigemMinimo,
  type PedidoAberto,
  type PorBase,
  type Regras,
  type SaldoLido,
  type TipoEstoque,
} from "../src/lib/estoque";
import { db, lerTodas } from "./db";
import { ErroValidacao } from "./erros";

// Estoque do almoxarifado: itens acompanhados, saldo e baixas do GPM. Só o proprietário chega aqui (server/api.ts confere).

const MENSAGEM_SEM_MIGRACAO =
  "O estoque ainda não está ativo no banco. Rode a migração 20261230100000_estoque.sql no Supabase.";

const REGRAS_PADRAO: Regras = { cobertura: 3, margem: 10, janela: null };
const MAIOR_INTEIRO = 9_999_999;

const MENSAGEM_SEM_PEDIDOS =
  "Os pedidos ainda não estão ativos no banco. Rode a migração 20261230140000_estoque_pedidos.sql no Supabase.";

interface LinhaPedido {
  id: number;
  lote: string;
  codigo: number;
  quantidade: number;
  chegou: number;
  pedido_em: string;
  numero: string | null;
  saldo: number;
}

const COLUNAS_PEDIDO = "id, lote, codigo, quantidade, chegou, pedido_em, numero, saldo";

interface LinhaItem {
  codigo: number;
  descricao: string;
  totvs: string | null;
  tipo: TipoEstoque;
  preco: number;
  minimo: number;
  minimo_anterior: number | null;
  minimo_origem: OrigemMinimo;
  mobilizacao: number;
  comprar: boolean;
  observacao: string | null;
  ativo: boolean;
}

const COLUNAS_ITEM =
  "codigo, descricao, totvs, tipo, preco, minimo, minimo_anterior, minimo_origem, mobilizacao, comprar, observacao, ativo";

// Tabela inexistente: a migração ainda não rodou.
const tabelaAusente = (erro: { code?: string } | null) => erro?.code === "42P01" || erro?.code === "PGRST205";

function conferir(erro: { code?: string } | null): void {
  if (tabelaAusente(erro)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO, 503);
  if (erro) throw erro;
}

const lerItens = () =>
  lerTodas<LinhaItem>((de, ate) => db.from("estoque_itens").select(COLUNAS_ITEM).order("codigo").range(de, ate));

export async function obterEstoque(): Promise<DadosEstoque> {
  const [itens, saldo, consumo, regras, pedidos] = await Promise.all([
    lerItens(),
    db.from("estoque_saldos").select("referencia, dados, importado_em, importado_por").order("id", { ascending: false }).limit(1).maybeSingle(),
    lerTodas<ConsumoDoMes>((de, ate) => db.from("estoque_consumo").select("mes, ate, linhas, dados").order("mes").range(de, ate)),
    db.from("estoque_regras").select("cobertura, margem, janela").eq("id", 1).maybeSingle(),
    lerTodas<LinhaPedido>((de, ate) =>
      db.from("estoque_pedidos").select(COLUNAS_PEDIDO).is("encerrado_em", null).order("id").range(de, ate),
    ),
  ]);
  for (const { error } of [itens, saldo, consumo, regras]) {
    if (tabelaAusente(error)) {
      return { noBanco: false, itens: [], meses: [], saldo: null, regras: REGRAS_PADRAO, pedidos: null, foraDaLista: [] };
    }
    if (error) throw error;
  }
  // Sem a tabela dos pedidos, o resto do estoque funciona.
  if (pedidos.error && !tabelaAusente(pedidos.error)) throw pedidos.error;

  const lidos = (saldo.data?.dados ?? []) as SaldoLido[];
  const saldos = new Map(lidos.map((lido) => [lido.codigo, lido]));
  const meses = consumo.data ?? [];
  // Quem saiu da lista fica só no banco.
  const ativos = (itens.data ?? []).filter((linha) => linha.ativo);
  const acompanhados = new Set(ativos.map((linha) => linha.codigo));
  const cadastro = new Map((itens.data ?? []).map((linha) => [linha.codigo, linha]));
  const abertos = pedidos.data?.map((linha): PedidoAberto => ({
    id: linha.id,
    lote: linha.lote,
    codigo: linha.codigo,
    descricao: cadastro.get(linha.codigo)?.descricao ?? `Material ${linha.codigo}`,
    preco: Number(cadastro.get(linha.codigo)?.preco ?? 0),
    quantidade: linha.quantidade,
    chegou: linha.chegou,
    pedidoEm: linha.pedido_em,
    numero: linha.numero,
    saldo: linha.saldo,
  }));
  const aCaminho = new Map<number, number>();
  for (const { codigo, quantidade, chegou } of abertos ?? []) aCaminho.set(codigo, (aCaminho.get(codigo) ?? 0) + quantidade - chegou);

  return {
    noBanco: true,
    itens: ativos.map((linha) => montarItem(linha, saldos.get(linha.codigo)?.saldos ?? {}, meses, aCaminho.get(linha.codigo) ?? 0)),
    meses: meses.map(({ mes, ate, linhas }) => ({ mes, ate, linhas, completo: mesCompleto(mes, ate) })),
    saldo: saldo.data
      ? { referencia: saldo.data.referencia, importadoEm: saldo.data.importado_em, importadoPor: saldo.data.importado_por }
      : null,
    regras: regras.data
      ? { cobertura: Number(regras.data.cobertura), margem: Number(regras.data.margem), janela: regras.data.janela }
      : REGRAS_PADRAO,
    pedidos: abertos ?? null,
    foraDaLista: lidos
      .filter((lido) => !acompanhados.has(lido.codigo))
      .map((lido) => ({
        codigo: lido.codigo,
        descricao: lido.descricao,
        tipo: lido.tipo,
        quantidade: Object.values(lido.saldos).reduce((soma, valor) => soma + (valor ?? 0), 0),
      }))
      .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR")),
  };
}

function montarItem(linha: LinhaItem, saldos: PorBase<number>, meses: ConsumoDoMes[], aCaminho: number): ItemEstoque {
  const consumo: PorBase<number[]> = {};
  for (const base of BASES) {
    const serie = meses.map((mes) => mes.dados[linha.codigo]?.[base] ?? 0);
    if (serie.some((valor) => valor !== 0)) consumo[base] = serie;
  }
  return {
    codigo: linha.codigo,
    descricao: linha.descricao,
    totvs: linha.totvs,
    tipo: linha.tipo,
    preco: Number(linha.preco),
    minimo: linha.minimo,
    minimoAnterior: linha.minimo_anterior,
    minimoOrigem: linha.minimo_origem,
    mobilizacao: linha.mobilizacao,
    comprar: linha.comprar,
    observacao: linha.observacao,
    ativo: linha.ativo,
    saldos,
    aCaminho,
    consumo,
  };
}

// ---------- Validação ----------

const objeto = (valor: unknown): Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};

function inteiro(valor: unknown, campo: string, minimo = 0): number {
  if (typeof valor !== "number" || !Number.isInteger(valor) || valor < minimo || valor > MAIOR_INTEIRO) {
    throw new ErroValidacao(`${campo}: use um número inteiro${minimo === 0 ? ", de zero para cima" : minimo === 1 ? ", a partir de 1" : ""}.`);
  }
  return valor;
}

function texto(valor: unknown, campo: string, maximo: number): string | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor !== "string" || valor.length > maximo) throw new ErroValidacao(`${campo}: use até ${maximo} caracteres.`);
  return valor.trim() || null;
}

const ehTipo = (valor: unknown): valor is TipoEstoque => TIPOS_ESTOQUE.includes(valor as TipoEstoque);

function validarItem(corpo: Record<string, unknown>): DadosItemEstoque {
  const descricao = texto(corpo.descricao, "Descrição", 200);
  if (!descricao) throw new ErroValidacao("Escreva a descrição do material.");
  if (!ehTipo(corpo.tipo)) throw new ErroValidacao("Escolha o tipo: EPI, EPC ou Ferramenta.");
  const preco = corpo.preco;
  if (typeof preco !== "number" || !Number.isFinite(preco) || preco < 0 || preco > MAIOR_INTEIRO) {
    throw new ErroValidacao("Preço inválido.");
  }
  if (typeof corpo.comprar !== "boolean" || typeof corpo.ativo !== "boolean") throw new ErroValidacao("Dados do material inválidos.");
  return {
    descricao,
    totvs: texto(corpo.totvs, "Código TOTVS", 30),
    tipo: corpo.tipo,
    preco: Math.round(preco * 100) / 100,
    minimo: inteiro(corpo.minimo, "Estoque mínimo"),
    // Negativa: a parte da compra que não é necessária agora.
    mobilizacao: inteiro(corpo.mobilizacao, "Mobilização", -MAIOR_INTEIRO),
    comprar: corpo.comprar,
    observacao: texto(corpo.observacao, "Observação", 500),
    ativo: corpo.ativo,
  };
}

function lerPorBase(valor: unknown): PorBase<number> {
  const lido: PorBase<number> = {};
  for (const [base, quantidade] of Object.entries(objeto(valor))) {
    if (!BASES.includes(base as Base) || typeof quantidade !== "number" || !Number.isFinite(quantidade)) {
      throw new ErroValidacao("Quantidade por base inválida no arquivo.");
    }
    lido[base as Base] = quantidade;
  }
  return lido;
}

const ehDia = (valor: unknown): valor is string => typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);

// ---------- Alterações ----------

const agora = () => new Date().toISOString();

export async function criarItemEstoque(corpo: Record<string, unknown>, por: string): Promise<void> {
  const codigo = inteiro(corpo.codigo, "Código do GPM", 1);
  const dados = validarItem(corpo);
  const { error } = await db.from("estoque_itens").insert({ codigo, ...dados, minimo_origem: "manual", atualizado_por: por });
  if (error?.code !== "23505") return conferir(error);
  // O código já existe: se tinha saído da lista, volta com os dados novos.
  const volta = await db
    .from("estoque_itens")
    .update({ ...dados, atualizado_em: agora(), atualizado_por: por })
    .eq("codigo", codigo)
    .eq("ativo", false)
    .select("codigo");
  conferir(volta.error);
  if (volta.data?.length === 0) throw new ErroValidacao(`O código ${codigo} já está na lista.`, 409);
}

export async function atualizarItemEstoque(codigo: number, corpo: Record<string, unknown>, por: string): Promise<void> {
  const dados = validarItem(corpo);
  const atual = await db.from("estoque_itens").select("minimo").eq("codigo", codigo).maybeSingle();
  conferir(atual.error);
  if (!atual.data) throw new ErroValidacao("Material não encontrado.", 404);
  const mudouMinimo = atual.data.minimo !== dados.minimo;
  const { error } = await db
    .from("estoque_itens")
    .update({
      ...dados,
      ...(mudouMinimo ? { minimo_anterior: atual.data.minimo, minimo_origem: "manual" } : {}),
      atualizado_em: agora(),
      atualizado_por: por,
    })
    .eq("codigo", codigo);
  conferir(error);
}

// Troca o mínimo de vários itens de uma vez e guarda a regra usada.
export async function gravarMinimos(corpo: Record<string, unknown>, por: string): Promise<{ alterados: number }> {
  const regras = objeto(corpo.regras);
  const { cobertura, margem, janela } = regras;
  if (typeof cobertura !== "number" || !(cobertura > 0) || cobertura > 24) throw new ErroValidacao("A cobertura vai de 0,1 a 24 meses.");
  if (typeof margem !== "number" || !(margem >= 0) || margem > 300) throw new ErroValidacao("A folga vai de 0 a 300%.");
  if (janela !== null) inteiro(janela, "Meses da média", 1);
  const minimos = new Map(
    Object.entries(objeto(corpo.minimos)).map(([codigo, minimo]) => [Number(codigo), inteiro(minimo, "Estoque mínimo")]),
  );
  const origens = objeto(corpo.origens);

  const itens = await lerItens();
  conferir(itens.error);
  const linhas = (itens.data ?? [])
    .filter((linha) => minimos.has(linha.codigo) && minimos.get(linha.codigo) !== linha.minimo)
    .map((linha) => {
      // Ao desfazer, cada item volta também à origem que tinha.
      const origem = origens[linha.codigo];
      return {
        ...linha,
        minimo: minimos.get(linha.codigo)!,
        minimo_anterior: linha.minimo,
        minimo_origem: origem === "planilha" || origem === "manual" ? origem : "calculado",
        atualizado_em: agora(),
        atualizado_por: por,
      };
    });
  if (linhas.length > 0) conferir((await db.from("estoque_itens").upsert(linhas, { onConflict: "codigo" })).error);
  conferir((await db.from("estoque_regras").upsert({ id: 1, cobertura, margem, janela }, { onConflict: "id" })).error);
  return { alterados: linhas.length };
}

export async function importarSaldo(corpo: Partial<ImportacaoSaldo>, por: string): Promise<void> {
  if (!Array.isArray(corpo.itens) || corpo.itens.length === 0) throw new ErroValidacao("O arquivo não tem nenhum material.");
  const dados: SaldoLido[] = corpo.itens.map((item) => {
    const bruto = objeto(item);
    if (!ehTipo(bruto.tipo)) throw new ErroValidacao("Tipo de material inválido no arquivo.");
    return {
      codigo: inteiro(bruto.codigo, "Código do GPM", 1),
      descricao: texto(bruto.descricao, "Descrição", 300) ?? "",
      tipo: bruto.tipo,
      saldos: lerPorBase(bruto.saldos),
    };
  });
  const { error } = await db.from("estoque_saldos").insert({
    referencia: ehDia(corpo.referencia) ? corpo.referencia : null,
    arquivo: texto(corpo.arquivo, "Nome do arquivo", 300),
    dados,
    importado_por: por,
  });
  conferir(error);
}

// Cada mês enviado substitui o que havia daquele mês.
export async function importarConsumo(corpo: Record<string, unknown>, por: string): Promise<void> {
  if (!Array.isArray(corpo.meses) || corpo.meses.length === 0) throw new ErroValidacao("O arquivo não tem nenhuma baixa.");
  const linhas = corpo.meses.map((valor) => {
    const mes = objeto(valor);
    if (typeof mes.mes !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes.mes)) throw new ErroValidacao("Mês inválido no arquivo.");
    if (!ehDia(mes.ate) || !mes.ate.startsWith(mes.mes)) throw new ErroValidacao("Data de baixa inválida no arquivo.");
    const dados: ConsumoDoMes["dados"] = {};
    for (const [codigo, porBase] of Object.entries(objeto(mes.dados))) {
      if (!/^\d+$/.test(codigo)) throw new ErroValidacao("Código de material inválido no arquivo.");
      dados[codigo] = lerPorBase(porBase);
    }
    return { mes: mes.mes, ate: mes.ate, linhas: inteiro(mes.linhas, "Linhas do mês"), dados, importado_em: agora(), importado_por: por };
  });
  conferir((await db.from("estoque_consumo").upsert(linhas, { onConflict: "mes" })).error);
}

// ---------- Pedidos ----------

function conferirPedidos(erro: { code?: string } | null): void {
  if (tabelaAusente(erro)) throw new ErroValidacao(MENSAGEM_SEM_PEDIDOS, 503);
  if (erro) throw erro;
}

// Marca materiais como pedidos: saem da compra até chegar.
export async function registrarPedido(corpo: Record<string, unknown>, por: string): Promise<void> {
  if (!ehDia(corpo.pedidoEm)) throw new ErroValidacao("Informe a data do pedido.");
  if (!Array.isArray(corpo.itens) || corpo.itens.length === 0) throw new ErroValidacao("Escolha ao menos um material.");
  const numero = texto(corpo.numero, "Número do pedido", 40);
  const itens = new Map((await obterEstoque()).itens.map((item) => [item.codigo, item]));
  const lote = crypto.randomUUID();
  const linhas = new Map<number, object>();
  for (const valor of corpo.itens) {
    const bruto = objeto(valor);
    const item = itens.get(bruto.codigo as number);
    if (!item || linhas.has(item.codigo)) throw new ErroValidacao("A lista mudou. Atualize a página e marque de novo.", 409);
    linhas.set(item.codigo, {
      lote,
      codigo: item.codigo,
      quantidade: inteiro(bruto.quantidade, `Quantidade de "${item.descricao}"`, 1),
      pedido_em: corpo.pedidoEm,
      numero,
      saldo: Math.round(emEstoque(item)),
      criado_por: por,
    });
  }
  conferirPedidos((await db.from("estoque_pedidos").insert([...linhas.values()])).error);
}

// Registra o que chegou, cancela o que falta ou, ao desfazer, reabre.
export async function andarPedidos(corpo: Record<string, unknown>): Promise<void> {
  if (!Array.isArray(corpo.itens) || corpo.itens.length === 0) throw new ErroValidacao("Escolha ao menos um material.");
  const novos = new Map(corpo.itens.map(objeto).map((item) => [item.id as number, item]));
  const atuais: LinhaPedido[] = [];
  const ids = [...novos.keys()].map((id) => inteiro(id, "Pedido", 1));
  // Em partes, para o endereço da consulta não passar do limite.
  for (let inicio = 0; inicio < ids.length; inicio += 200) {
    const { data, error } = await db.from("estoque_pedidos").select(COLUNAS_PEDIDO).in("id", ids.slice(inicio, inicio + 200));
    conferirPedidos(error);
    atuais.push(...((data ?? []) as LinhaPedido[]));
  }
  if (atuais.length !== ids.length) throw new ErroValidacao("Pedido não encontrado. Atualize a página.", 404);
  const linhas = atuais.map((linha) => {
    const novo = novos.get(linha.id)!;
    const chegou = inteiro(novo.chegou, "Quantidade que chegou");
    if (chegou > linha.quantidade) throw new ErroValidacao(`Chegou mais do que foi pedido (${linha.quantidade}).`);
    return { ...linha, chegou, encerrado_em: novo.encerrar === true || chegou === linha.quantidade ? agora() : null };
  });
  conferirPedidos((await db.from("estoque_pedidos").upsert(linhas, { onConflict: "id" })).error);
}
