import type { Contato, ListaContatos } from "../src/lib/tipos";
import { normalizarTexto } from "../src/lib/format";
import { db, lerTodas } from "./db";
import { ErroValidacao } from "./erros";

// Telefones dos responsáveis pelas equipes, para o aviso no WhatsApp no fim da inspeção.

const MENSAGEM_SEM_MIGRACAO =
  "Os contatos ainda não estão ativos no banco. Rode a migração 20261229100000_contatos.sql no Supabase.";

// Tabela inexistente: a migração ainda não rodou.
const tabelaAusente = (erro: { code?: string } | null) => erro?.code === "42P01" || erro?.code === "PGRST205";

const chaveDoNome = (nome: string) => normalizarTexto(nome).replace(/\s+/g, " ").trim();

interface PessoasDaEquipe {
  responsavel: string | null;
  supervisor: string | null;
}

// Quem recebe o aviso da equipe: o responsável ou, sem ele no cadastro, o supervisor.
const quemRecebe = (equipe: PessoasDaEquipe | null): string | null => equipe?.responsavel ?? equipe?.supervisor ?? null;

// Só dígitos, com o 55. Aceita como a pessoa digita: "(99) 98765-4321", "+55 99 98765-4321".
function lerTelefone(valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const digitos = typeof valor === "string" ? valor.replace(/\D/g, "").replace(/^0+/, "") : "";
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith("55")) return digitos;
  throw new ErroValidacao("Telefone inválido. Use o DDD e o número, por exemplo (99) 98765-4321.");
}

export async function contatoDaEquipe(prefixo: string): Promise<{ nome: string | null; telefone: string | null }> {
  const equipe = await db.from("equipes").select("responsavel, supervisor").eq("prefixo", prefixo).maybeSingle();
  if (equipe.error) throw equipe.error;
  const nome = quemRecebe(equipe.data);
  if (!nome) return { nome: null, telefone: null };
  const contato = await db.from("contatos").select("telefone").eq("nome_normalizado", chaveDoNome(nome)).maybeSingle();
  if (contato.error && !tabelaAusente(contato.error)) throw contato.error;
  return { nome, telefone: contato.data?.telefone ?? null };
}

// Todos que recebem aviso de alguma equipe ativa, com ou sem telefone.
export async function listarContatos(): Promise<ListaContatos> {
  const [equipes, telefones] = await Promise.all([
    lerTodas<PessoasDaEquipe>((de, ate) =>
      db.from("equipes").select("responsavel, supervisor").eq("status", "ativo").order("prefixo").range(de, ate),
    ),
    lerTodas<{ nome_normalizado: string; telefone: string }>((de, ate) =>
      db.from("contatos").select("nome_normalizado, telefone").order("nome_normalizado").range(de, ate),
    ),
  ]);
  if (equipes.error) throw equipes.error;
  if (telefones.error && !tabelaAusente(telefones.error)) throw telefones.error;

  const porNome = new Map((telefones.data ?? []).map((linha) => [linha.nome_normalizado, linha.telefone]));
  const contatos = new Map<string, Contato>();
  let semResponsavel = 0;
  for (const equipe of equipes.data) {
    const nome = quemRecebe(equipe);
    if (!nome) {
      semResponsavel++;
      continue;
    }
    const chave = chaveDoNome(nome);
    const atual = contatos.get(chave);
    if (atual) atual.equipes++;
    else contatos.set(chave, { nome, telefone: porNome.get(chave) ?? null, equipes: 1 });
  }
  return {
    ativo: !telefones.error,
    semResponsavel,
    contatos: [...contatos.values()].sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

// Grava o telefone de um responsável. Em branco, apaga.
export async function salvarContato(corpo: { nome?: unknown; telefone?: unknown }): Promise<{ telefone: string | null }> {
  const nome = typeof corpo.nome === "string" ? corpo.nome.trim() : "";
  if (!nome || nome.length > 120) throw new ErroValidacao("Informe o nome do contato.");
  const telefone = lerTelefone(corpo.telefone);
  const chave = chaveDoNome(nome);
  const { error } = telefone
    ? await db
        .from("contatos")
        .upsert({ nome_normalizado: chave, nome, telefone, atualizado_em: new Date().toISOString() })
    : await db.from("contatos").delete().eq("nome_normalizado", chave);
  if (tabelaAusente(error)) throw new ErroValidacao(MENSAGEM_SEM_MIGRACAO, 503);
  if (error) throw error;
  return { telefone };
}
