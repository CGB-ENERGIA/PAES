-- Prioridade de segurança: materiais críticos. Uma pendência deles aparece em alerta, sempre no topo.
--
-- Já ficam marcados os 34 itens da planilha "ITENS CRITICOS DE TROCA" (23/12/2026), pelo código do catálogo. O 120 é a
-- escada singela, que na planilha está como 4,60 M. O 230 e o 231 são cadastros repetidos do 177 (manga classe 2) e do
-- 150 (kit protetor facial). Depois, quem administra marca e desmarca na ficha do material.
--
-- Esta migração pode rodar de novo sem problemas: a marcação só acontece se ninguém mexeu nela ainda, isto é, se não
-- há nada marcado além dos códigos 35 e 166, os únicos da primeira versão deste arquivo.

alter table materiais_itens add column if not exists prioridade boolean not null default false;

update materiais_itens
set prioridade = true
where id in (
    13, 17, 35, 46, 51, 78, 79, 80, 81, 82, 94, 97, 108, 109, 118, 119, 120, 150, 151, 154,
    166, 167, 168, 175, 176, 177, 178, 179, 194, 210, 216, 220, 222, 224, 230, 231
  )
  and not exists (select 1 from materiais_itens where prioridade and id not in (35, 166));

-- A API do Supabase passa a enxergar a coluna nova na hora.
notify pgrst, 'reload schema';
