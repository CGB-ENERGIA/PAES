import type { AvisoBlitz, NovaBlitz } from "../src/lib/tipos";
import { blitzDoEncarregado, quantidadePendente } from "../src/lib/compartilhado";
import type { Catalogo } from "./catalogo";
import { contatoDaEquipe } from "./contatos";

// A mensagem de WhatsApp do fim da inspeção: o que está em Troca ou Faltante, com as fotos, para o responsável da equipe.
// Quem envia é o próprio inspetor, do celular dele.

interface ItemDoAviso {
  descricao: string;
  situacao: "troca" | "faltante";
  quantidade: number;
  exigida: number;
  prioridade: boolean;
  observacao?: string;
  foto?: string;
}

// Endereço curto de uma foto (GET /api/foto/<uuid>.jpg). O caminho no bucket é campo/<uuid>.jpg.
const linkDaFoto = (origem: string, caminho: string) => `${origem}/api/foto/${caminho.slice("campo/".length)}`;

// O link do WhatsApp leva a mensagem inteira no endereço, que não pode crescer sem limite.
const TAMANHO_MAXIMO_NO_LINK = 6000;

function itensDoAviso(blitz: NovaBlitz, catalogo: Catalogo): ItemDoAviso[] {
  const doCatalogo = (itemId: number) => {
    const material = catalogo.porId.get(itemId);
    return {
      descricao: material?.descricao ?? `Item ${itemId}`,
      prioridade: material?.prioridade ?? false,
      exigida: material?.quantidades[blitz.tipoId] ?? 1,
    };
  };
  const lista: ItemDoAviso[] = [];
  const comPessoas = new Set((blitz.pessoas ?? []).map((p) => p.itemId));
  for (const p of blitz.pessoas ?? []) {
    if (p.status === "ok") continue;
    lista.push({ ...doCatalogo(p.itemId), situacao: p.status, quantidade: p.quantidade ?? 1, foto: p.foto });
  }
  for (const item of blitz.itens) {
    if (comPessoas.has(item.itemId)) continue;
    const dados = doCatalogo(item.itemId);
    const faltam = dados.exigida - item.encontrada;
    const comum = { ...dados, observacao: item.observacao };
    if (faltam > 0) lista.push({ ...comum, situacao: "faltante", quantidade: faltam });
    if (item.naoConforme > 0) lista.push({ ...comum, situacao: "troca", quantidade: item.naoConforme, foto: item.foto });
  }
  // Prioridade primeiro; no mais, a ordem do checklist.
  return lista.sort((a, b) => Number(b.prioridade) - Number(a.prioridade));
}

function escreverMensagem(blitz: NovaBlitz, itens: ItemDoAviso[], nome: string | null, origem: string, comFotosDosItens: boolean): string {
  const tipo = blitz.escopo === "epi" ? "EPI" : blitz.escopo === "epc" ? "EPC" : "EPI e EPC";
  const criticos = itens.filter((item) => item.prioridade).length;
  const quem = blitz.escopo === "epi" ? "Colaborador" : blitzDoEncarregado(blitz.escopo ?? "todos", blitz.processo) ? "Encarregado" : "Colaboradores";
  const [ano, mes, dia] = blitz.data.split("-");
  const fotos = blitz.fotos ?? [];

  const secao = (situacao: ItemDoAviso["situacao"], titulo: string) => {
    const doTipo = itens.filter((item) => item.situacao === situacao);
    if (doTipo.length === 0) return [];
    return [
      "",
      `*${titulo} (${doTipo.length}):*`,
      ...doTipo.flatMap((item) => [
        `${item.prioridade ? "🚨" : situacao === "troca" ? "🔁" : "❌"} ${item.descricao}${item.exigida > 1 ? ` (${quantidadePendente(situacao, item.quantidade, item.exigida).toLowerCase()})` : ""}`,
        ...(item.observacao ? [`Obs.: ${item.observacao}`] : []),
        ...(comFotosDosItens && item.foto ? [linkDaFoto(origem, item.foto)] : []),
      ]),
    ];
  };

  return [
    criticos > 0 ? "🚨 PENDÊNCIA DE PRIORIDADE" : `⚠️ PENDÊNCIA DE ${tipo}`,
    "",
    `Olá${nome ? `, ${nome}` : ""}!`,
    `${blitz.inspetor ? `*${blitz.inspetor}* concluiu` : "Foi concluído"} um checklist com *${itens.length} ${itens.length === 1 ? "item pendente" : "itens pendentes"}*.`,
    `Equipe: *${blitz.prefixo}*`,
    `${quem}: *${blitz.colaboradores.join(", ")}*`,
    ...(criticos > 0
      ? ["", `🚨 *${criticos} ${criticos === 1 ? "item de prioridade" : "itens de prioridade"}*: providenciar com urgência.`]
      : []),
    ...secao("faltante", "Faltantes"),
    ...secao("troca", "Trocar"),
    ...(!comFotosDosItens && itens.some((item) => item.foto) ? ["", "As fotos dos itens estão no PAES, em Controle."] : []),
    ...(fotos.length > 0
      ? ["", `📷 *${fotos.length} ${fotos.length === 1 ? "foto" : "fotos"} da inspeção:*`, ...fotos.map((foto) => linkDaFoto(origem, foto))]
      : []),
    "",
    "Por favor, verifique e tome as providências necessárias.",
    "",
    `Checklist *${tipo}*  ${dia}/${mes}/${ano.slice(2)}`,
  ].join("\n");
}

// Nulo quando não há nada pendente.
export async function montarAviso(blitz: NovaBlitz, catalogo: Catalogo, origem: string): Promise<AvisoBlitz | null> {
  const itens = itensDoAviso(blitz, catalogo);
  if (itens.length === 0) return null;
  let contato: Awaited<ReturnType<typeof contatoDaEquipe>> = { nome: null, telefone: null };
  try {
    contato = await contatoDaEquipe(blitz.prefixo);
  } catch (erro) {
    // A blitz já foi gravada: sem o contato, o inspetor escolhe na hora para quem mandar.
    console.error(erro);
  }
  let texto = escreverMensagem(blitz, itens, contato.nome, origem, true);
  if (encodeURIComponent(texto).length > TAMANHO_MAXIMO_NO_LINK) texto = escreverMensagem(blitz, itens, contato.nome, origem, false);
  return { responsavel: contato.nome, telefone: contato.telefone, texto, itens: itens.length };
}
