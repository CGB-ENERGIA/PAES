-- Telefone (WhatsApp) dos responsáveis pelas equipes.
--
-- No fim da inspeção, o app de campo monta a mensagem com o que está em Troca ou Faltante e abre a conversa com o
-- responsável da equipe. O nome é o mesmo do cadastro das equipes (Responsável); os telefones são preenchidos no painel,
-- em Equipes > Contatos, e nunca ficam no código, que é público.
--
-- Esta migração pode rodar de novo sem problemas.

create table if not exists contatos (
  -- O nome sem acento e em minúsculas: é por ele que a equipe acha o contato.
  nome_normalizado text primary key,
  nome text not null,
  -- Só dígitos, com o 55 do Brasil na frente.
  telefone text not null check (telefone ~ '^[0-9]{12,13}$'),
  atualizado_em timestamptz not null default now()
);

alter table contatos enable row level security;

-- A API do Supabase passa a enxergar a tabela nova na hora.
notify pgrst, 'reload schema';
