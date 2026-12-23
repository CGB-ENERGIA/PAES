-- Prioridade de segurança: materiais de altíssima importância (luva classe 0, bota dielétrica e outros que o
-- administrador marcar na aba Materiais). Uma pendência deles aparece em alerta, sempre no topo.
--
-- Já ficam marcados: 35 (Bota Dielétrica) e 166 (Luva De Borracha Classe 0 1.000V).
--
-- Esta migração pode rodar de novo sem problemas: a marcação inicial só acontece quando a coluna é criada, para não
-- desfazer o que alguém mudou depois.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'materiais_itens' and column_name = 'prioridade'
  ) then
    alter table materiais_itens add column prioridade boolean not null default false;
    update materiais_itens set prioridade = true where id in (35, 166);
  end if;
end $$;

-- A API do Supabase passa a enxergar a coluna nova na hora.
notify pgrst, 'reload schema';
