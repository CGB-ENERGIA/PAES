-- As equipes do grupo SPOT passam a usar o tipo de materiais CONSTRUÇÃO SPOT (id construcao-spot).
--
-- São as 15 equipes marcadas como SPOT pela migração 20261209100000: MA-STI-O005M a O012M e MA-BDC-O001M a O007M.
-- Antes, 4 delas usavam CONSTRUÇÃO e 11 estavam sem tipo. As blitz já registradas mantêm o tipo que tinham.
--
-- Esta migração pode rodar de novo sem problemas.

update equipes
   set tipo_id = 'construcao-spot'
 where grupo = 'SPOT'
   and tipo_id is distinct from 'construcao-spot';
