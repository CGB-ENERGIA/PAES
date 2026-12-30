-- Estoque: substitui a planilha "Relatório de estoque mínimo".
--
-- São quatro tabelas novas; nenhuma existente é alterada:
--   estoque_itens    o que se acompanha: código do GPM, preço, mínimo e as decisões de compra.
--   estoque_saldos   cada importação do saldo do GPM, por base. Vale a mais recente; as anteriores ficam de histórico.
--   estoque_consumo  as baixas do GPM, somadas por mês, material e base. Reimportar um mês troca o mês inteiro.
--   estoque_regras   como o mínimo é calculado (uma linha só).
--
-- Só o perfil Proprietário acessa, e quem confere é o servidor.
-- Esta migração pode rodar de novo sem problemas.

create table if not exists estoque_itens (
  -- O código do material no GPM: é por ele que o saldo e as baixas se ligam ao item.
  codigo integer primary key check (codigo > 0),
  descricao text not null,
  totvs text,
  tipo text not null check (tipo in ('EPI', 'EPC', 'FERRAMENTA')),
  preco numeric(12, 2) not null default 0 check (preco >= 0),
  minimo integer not null default 0 check (minimo >= 0),
  -- O mínimo que valia antes da última mudança.
  minimo_anterior integer,
  minimo_origem text not null default 'manual' check (minimo_origem in ('planilha', 'calculado', 'manual')),
  -- Unidades já reservadas para equipes novas: não contam como disponíveis.
  mobilizacao integer not null default 0,
  -- Falso: fica no estoque, mas não entra na lista de compras.
  comprar boolean not null default true,
  observacao text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);

create table if not exists estoque_saldos (
  id bigint generated always as identity primary key,
  -- Dia da última saída que aparece no arquivo: diz de quando é o saldo.
  referencia date,
  arquivo text,
  -- [{ "codigo": 40, "descricao": "...", "tipo": "FERRAMENTA", "saldos": { "BCB": 2, ... } }, ...]
  dados jsonb not null,
  importado_em timestamptz not null default now(),
  importado_por text
);

create table if not exists estoque_consumo (
  mes text primary key check (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- Dia da última baixa do mês no arquivo: diz se o mês está completo.
  ate date not null,
  linhas integer not null default 0,
  -- { "40": { "BCB": 7, "PDT": 2 }, ... }
  dados jsonb not null,
  importado_em timestamptz not null default now(),
  importado_por text
);

create table if not exists estoque_regras (
  id integer primary key default 1 check (id = 1),
  -- Por quantos meses o estoque mínimo precisa durar.
  cobertura numeric(4, 1) not null default 3 check (cobertura > 0),
  -- Folga sobre a média, em %.
  margem numeric(5, 1) not null default 10 check (margem >= 0),
  -- Quantos dos últimos meses entram na média. Nulo: todos.
  janela integer check (janela > 0)
);

insert into estoque_regras (id) values (1) on conflict (id) do nothing;

alter table estoque_itens enable row level security;
alter table estoque_saldos enable row level security;
alter table estoque_consumo enable row level security;
alter table estoque_regras enable row level security;

-- A API do Supabase passa a enxergar as tabelas novas na hora.
notify pgrst, 'reload schema';
