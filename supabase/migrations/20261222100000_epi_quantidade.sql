-- Quantidade de EPI por colaborador: no app de campo, quem marca Troca ou Faltante informa quantas unidades.
--
-- Cada linha de blitz_epi_pessoas é um EPI de um colaborador. Até aqui valia sempre 1 unidade; agora a linha guarda
-- quantas unidades estão em Troca ou Faltante (de 1 até o exigido por pessoa). As linhas já gravadas ficam com 1.
-- O Controle de pendências usa essa quantidade no valor (preço x quantidade).
--
-- Esta migração pode rodar de novo sem problemas.

alter table blitz_epi_pessoas
  add column if not exists quantidade integer not null default 1 check (quantidade >= 1);
