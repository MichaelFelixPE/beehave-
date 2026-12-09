/*
# Beehave – Equipes e hierarquia de visualização

1. Novas tabelas
- `aplicador_equipes`: equipe vinculada a uma aprendente, com supervisor obrigatório e coordenador opcional.
- `aplicador_equipe_aplicadores`: aplicadores membros de cada equipe (chave composta equipe + aplicador).
2. Segurança
- RLS habilitado nas duas tabelas; única política (SELECT/INSERT/UPDATE/DELETE) é para administrador ativo via `aplicador_papel() = 'admin'`.
- Funções SECURITY DEFINER de leitura: `aplicador_minhas_equipes()` (equipes do supervisor/coordenador logado) e `aplicador_atendimentos_equipe(bigint)` (atendimentos visíveis pela hierarquia, só leitura, limite 500).
- EXECUTE revogado de public/anon e concedido apenas a authenticated.
3. Notas
- Nenhuma tabela, política ou função existente foi alterada.
*/

create table if not exists public.aplicador_equipes (
  id bigint generated always as identity primary key,
  nome text not null check (char_length(trim(nome)) between 2 and 80),
  crianca_id bigint not null references public.aplicador_criancas(id) on delete cascade,
  supervisor_id uuid not null references public.aplicador_usuarios(id),
  coordenador_id uuid references public.aplicador_usuarios(id),
  criado_em timestamptz not null default now()
);

create table if not exists public.aplicador_equipe_aplicadores (
  equipe_id bigint not null references public.aplicador_equipes(id) on delete cascade,
  aplicador_id uuid not null references public.aplicador_usuarios(id) on delete cascade,
  primary key (equipe_id, aplicador_id)
);

create index if not exists aplicador_equipes_supervisor_idx on public.aplicador_equipes(supervisor_id);
create index if not exists aplicador_equipes_coordenador_idx on public.aplicador_equipes(coordenador_id);
create index if not exists aplicador_equipe_aplicadores_aplicador_idx on public.aplicador_equipe_aplicadores(aplicador_id);

alter table public.aplicador_equipes enable row level security;
alter table public.aplicador_equipe_aplicadores enable row level security;

drop policy if exists aplicador_equipes_admin on public.aplicador_equipes;
create policy aplicador_equipes_admin on public.aplicador_equipes
  for all to authenticated
  using (public.aplicador_papel() = 'admin')
  with check (public.aplicador_papel() = 'admin');

drop policy if exists aplicador_equipe_aplicadores_admin on public.aplicador_equipe_aplicadores;
create policy aplicador_equipe_aplicadores_admin on public.aplicador_equipe_aplicadores
  for all to authenticated
  using (public.aplicador_papel() = 'admin')
  with check (public.aplicador_papel() = 'admin');

create or replace function public.aplicador_minhas_equipes()
returns table (id bigint, nome text, crianca_nome text, meu_papel text)
language sql stable security definer set search_path = public
as $$
  select e.id, e.nome, c.nome,
         case when e.supervisor_id = auth.uid() then 'supervisor' else 'coordenador' end
  from aplicador_equipes e
  join aplicador_criancas c on c.id = e.crianca_id
  join aplicador_usuarios me on me.id = auth.uid() and me.ativo
  where (e.supervisor_id = auth.uid() and me.papel = 'supervisor')
     or (e.coordenador_id = auth.uid() and me.papel = 'coordenador')
  order by e.nome;
$$;

create or replace function public.aplicador_atendimentos_equipe(p_equipe_id bigint default null)
returns table (
  id bigint, equipe_nome text, profissional_nome text, profissional_papel text,
  crianca_nome text, local_descricao text, checkin_em timestamptz, checkout_em timestamptz,
  duracao_min numeric, status text, resumo text
)
language sql stable security definer set search_path = public
as $$
  select x.* from (
    select distinct on (a.id)
      a.id::bigint, e.nome, u.nome, u.papel::text, c.nome, l.descricao,
      a.checkin_em, a.checkout_em, a.duracao_min::numeric, a.status::text, a.resumo
    from aplicador_equipes e
    join aplicador_usuarios me on me.id = auth.uid() and me.ativo
    join aplicador_atendimentos a on a.crianca_id = e.crianca_id
    join aplicador_usuarios u on u.id = a.aplicador_id
    join aplicador_criancas c on c.id = a.crianca_id
    left join aplicador_locais l on l.id = a.local_id
    where (p_equipe_id is null or e.id = p_equipe_id)
      and (
        (me.papel = 'supervisor' and e.supervisor_id = me.id and (
            a.aplicador_id = e.coordenador_id
            or exists (select 1 from aplicador_equipe_aplicadores ea where ea.equipe_id = e.id and ea.aplicador_id = a.aplicador_id)))
        or
        (me.papel = 'coordenador' and e.coordenador_id = me.id and
            exists (select 1 from aplicador_equipe_aplicadores ea where ea.equipe_id = e.id and ea.aplicador_id = a.aplicador_id))
      )
    order by a.id, e.nome
  ) x
  order by x.checkin_em desc
  limit 500;
$$;

revoke all on function public.aplicador_minhas_equipes() from public, anon;
revoke all on function public.aplicador_atendimentos_equipe(bigint) from public, anon;
grant execute on function public.aplicador_minhas_equipes() to authenticated;
grant execute on function public.aplicador_atendimentos_equipe(bigint) to authenticated;
