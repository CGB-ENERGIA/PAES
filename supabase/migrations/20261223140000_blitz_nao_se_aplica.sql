-- N/A (não se aplica) no checklist: itens que o inspetor marcou como não aplicáveis naquela blitz.
--
-- Ficam só aqui, pelo código do material, e não em blitz_itens: assim não viram pendência, não contam como verificados e
-- não mudam as contas do Controle nem do Dashboard. As blitz já registradas ficam com a lista vazia.
--
-- Esta migração pode rodar de novo sem problemas.

alter table blitzes add column if not exists nao_se_aplica integer[] not null default '{}';

-- A API do Supabase passa a enxergar a coluna nova na hora.
notify pgrst, 'reload schema';
