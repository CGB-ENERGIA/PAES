-- Foto da troca: ao marcar Troca num item, o app de campo exige uma foto do item que será trocado.
--
-- A foto fica no mesmo bucket privado das evidências (`evidencias`, em campo/<uuid>.jpg). Aqui só se guarda o
-- caminho: em blitz_itens para o EPC da equipe e em blitz_epi_pessoas para o EPI de cada colaborador.
-- As linhas já gravadas ficam sem foto (null).
--
-- Esta migração pode rodar de novo sem problemas.

alter table blitz_itens add column if not exists foto text;
alter table blitz_epi_pessoas add column if not exists foto text;
