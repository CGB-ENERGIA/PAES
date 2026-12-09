-- Grupo SPOT das equipes e tipo de materiais CONSTRUÇÃO SPOT.
--
-- 1) equipes.grupo: o grupo a que a equipe pertence, além do processo. Hoje só existe o SPOT (equipes GOMAN de
--    construção do grupo SPOT). A tela mostra um selo com o nome do grupo; vazio = sem grupo.
--    As 15 equipes abaixo são as que já estão cadastradas como SPOT: MA-STI-O005M a O012M (Mikeias Veloso) e
--    MA-BDC-O001M a O007M (Josiel). Outras equipes entram no grupo pela aba Equipes.
--
-- 2) Tipo de equipe "CONSTRUÇÃO SPOT" (id construcao-spot): o tipo em si vem do código; aqui só se grava, em cada
--    item do catálogo, quantas unidades ele exige. Começa igual ao tipo CONSTRUÇÃO e depois cada quantidade pode ser
--    ajustada na aba Materiais. O atualizado_em muda para o app de campo baixar o catálogo de novo.
--
-- Esta migração pode rodar de novo sem problemas.

alter table equipes add column if not exists grupo text;

update equipes
   set grupo = 'SPOT'
 where prefixo in (
   'MA-STI-O005M', 'MA-STI-O006M', 'MA-STI-O007M', 'MA-STI-O008M',
   'MA-STI-O009M', 'MA-STI-O010M', 'MA-STI-O011M', 'MA-STI-O012M',
   'MA-BDC-O001M', 'MA-BDC-O002M', 'MA-BDC-O003M', 'MA-BDC-O004M',
   'MA-BDC-O005M', 'MA-BDC-O006M', 'MA-BDC-O007M'
 );

update materiais_itens
   set quantidades = quantidades || jsonb_build_object(
         'construcao-spot', coalesce((quantidades ->> 'construcao')::int, 0)
       ),
       atualizado_em = now()
 where not (quantidades ? 'construcao-spot');
