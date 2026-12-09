/*
# Beehave – Equipes ligadas às atribuições + operações "tudo ou nada"

1. Integridade
- Garante (via DO block condicional) que `aplicador_atribuicoes` não permita a mesma dupla aplicador+aprendente duas vezes; como a chave primária já é (aplicador_id, crianca_id), o bloco não cria nada novo.
2. Novas funções
- `aplicador_esta_em_equipe(uuid, bigint, bigint)`: verifica se a pessoa está em outra equipe da mesma aprendente (exceto a equipe ignorada).
- `aplicador_trg_equipe_inserida()` + trigger `aplicador_equipe_inserida`: ao criar equipe, atribui a aprendente a supervisor e coordenador.
- `aplicador_trg_membro_inserido()` + trigger `aplicador_membro_inserido`: ao entrar na equipe, o aplicador recebe a atribuição.
- `aplicador_trg_membro_removido()` + trigger `aplicador_membro_removido`: ao sair da equipe, perde a atribuição se não estiver em outra equipe da mesma aprendente.
- `aplicador_trg_equipe_removida()` + trigger `aplicador_equipe_removida` (BEFORE DELETE): ao remover equipe, todos perdem a atribuição se não pertencerem a outra equipe da mesma aprendente.
- `aplicador_criar_equipe(nome, aprendente, supervisor, coordenador, aplicadores[])`: cria equipe + membros numa única transação, validando papéis ativos; só administrador ativo.
- `aplicador_remover_crianca(bigint)`: remove aprendente numa única transação (bloqueia se houver atendimentos, apaga equipes, atribuições, locais e a aprendente); só administrador ativo.
3. Dados
- Passo 6: sincroniza atribuições das equipes já existentes (on conflict do nothing).
4. Segurança
- `aplicador_esta_em_equipe` executável apenas internamente (revogada de public/anon/authenticated).
- `aplicador_criar_equipe` e `aplicador_remover_crianca` revogadas de public/anon e concedidas a authenticated; a checagem de admin está dentro das funções.
5. Notas
- Nenhuma tela, tabela, política ou função existente foi alterada além do descrito.
*/

-- 0. Garantia: a mesma pessoa não pode ter a mesma aprendente atribuída duas vezes
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.aplicador_atribuicoes'::regclass and contype in ('p', 'u')
  ) then
    alter table public.aplicador_atribuicoes
      add constraint aplicador_atribuicoes_unica unique (aplicador_id, crianca_id);
  end if;
end $$;

-- 1. Função auxiliar: a pessoa continua em alguma equipe desta aprendente (fora a equipe ignorada)?
create or replace function public.aplicador_esta_em_equipe(p_usuario uuid, p_crianca bigint, p_ignorar_equipe bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from aplicador_equipes e
    where e.crianca_id = p_crianca
      and e.id is distinct from p_ignorar_equipe
      and (e.supervisor_id = p_usuario or e.coordenador_id = p_usuario
           or exists (select 1 from aplicador_equipe_aplicadores ea where ea.equipe_id = e.id and ea.aplicador_id = p_usuario))
  );
$$;

-- 2. Nova equipe: supervisor e coordenador recebem a atribuição
create or replace function public.aplicador_trg_equipe_inserida()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into aplicador_atribuicoes (aplicador_id, crianca_id)
  values (new.supervisor_id, new.crianca_id)
  on conflict do nothing;
  if new.coordenador_id is not null then
    insert into aplicador_atribuicoes (aplicador_id, crianca_id)
    values (new.coordenador_id, new.crianca_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists aplicador_equipe_inserida on public.aplicador_equipes;
create trigger aplicador_equipe_inserida
  after insert on public.aplicador_equipes
  for each row execute function public.aplicador_trg_equipe_inserida();

-- 3. Aplicador entra na equipe: recebe a atribuição
create or replace function public.aplicador_trg_membro_inserido()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into aplicador_atribuicoes (aplicador_id, crianca_id)
  select new.aplicador_id, e.crianca_id from aplicador_equipes e where e.id = new.equipe_id
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists aplicador_membro_inserido on public.aplicador_equipe_aplicadores;
create trigger aplicador_membro_inserido
  after insert on public.aplicador_equipe_aplicadores
  for each row execute function public.aplicador_trg_membro_inserido();

-- 4. Aplicador sai da equipe: perde a atribuição (se não estiver em outra equipe da mesma aprendente)
create or replace function public.aplicador_trg_membro_removido()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_crianca bigint;
begin
  select crianca_id into v_crianca from aplicador_equipes where id = old.equipe_id;
  if v_crianca is null then
    return old; -- a equipe inteira está sendo removida; o passo 5 cuida disso
  end if;
  if not public.aplicador_esta_em_equipe(old.aplicador_id, v_crianca, old.equipe_id) then
    delete from aplicador_atribuicoes where aplicador_id = old.aplicador_id and crianca_id = v_crianca;
  end if;
  return old;
end;
$$;

drop trigger if exists aplicador_membro_removido on public.aplicador_equipe_aplicadores;
create trigger aplicador_membro_removido
  after delete on public.aplicador_equipe_aplicadores
  for each row execute function public.aplicador_trg_membro_removido();

-- 5. Equipe removida: todos perdem a atribuição (se não estiverem em outra equipe da mesma aprendente)
create or replace function public.aplicador_trg_equipe_removida()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_usuario uuid;
begin
  for v_usuario in
    select old.supervisor_id
    union select old.coordenador_id where old.coordenador_id is not null
    union select ea.aplicador_id from aplicador_equipe_aplicadores ea where ea.equipe_id = old.id
  loop
    if not public.aplicador_esta_em_equipe(v_usuario, old.crianca_id, old.id) then
      delete from aplicador_atribuicoes where aplicador_id = v_usuario and crianca_id = old.crianca_id;
    end if;
  end loop;
  return old;
end;
$$;

drop trigger if exists aplicador_equipe_removida on public.aplicador_equipes;
create trigger aplicador_equipe_removida
  before delete on public.aplicador_equipes
  for each row execute function public.aplicador_trg_equipe_removida();

-- 6. Acerta as equipes que já existem hoje
insert into public.aplicador_atribuicoes (aplicador_id, crianca_id)
select e.supervisor_id, e.crianca_id from public.aplicador_equipes e
union select e.coordenador_id, e.crianca_id from public.aplicador_equipes e where e.coordenador_id is not null
union select ea.aplicador_id, e.crianca_id from public.aplicador_equipe_aplicadores ea join public.aplicador_equipes e on e.id = ea.equipe_id
on conflict do nothing;

-- 7. Criar equipe "tudo ou nada"
create or replace function public.aplicador_criar_equipe(
  p_nome text,
  p_crianca_id bigint,
  p_supervisor_id uuid,
  p_coordenador_id uuid,
  p_aplicadores uuid[]
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_id bigint;
begin
  if public.aplicador_papel() is distinct from 'admin' then
    raise exception 'Apenas administradores podem criar equipes.';
  end if;
  if char_length(trim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome para a equipe.';
  end if;
  if p_aplicadores is null or array_length(p_aplicadores, 1) is null then
    raise exception 'Escolha pelo menos um aplicador.';
  end if;
  if not exists (select 1 from aplicador_usuarios where id = p_supervisor_id and papel = 'supervisor' and ativo) then
    raise exception 'O supervisor escolhido não está ativo ou não tem o papel de supervisor.';
  end if;
  if p_coordenador_id is not null and not exists (select 1 from aplicador_usuarios where id = p_coordenador_id and papel = 'coordenador' and ativo) then
    raise exception 'O coordenador escolhido não está ativo ou não tem o papel de coordenador.';
  end if;
  if exists (select 1 from unnest(p_aplicadores) a(id)
             where not exists (select 1 from aplicador_usuarios u where u.id = a.id and u.papel = 'aplicador' and u.ativo)) then
    raise exception 'Algum aplicador escolhido não está ativo ou não tem o papel de aplicador.';
  end if;

  insert into aplicador_equipes (nome, crianca_id, supervisor_id, coordenador_id)
  values (trim(p_nome), p_crianca_id, p_supervisor_id, p_coordenador_id)
  returning id into v_id;

  insert into aplicador_equipe_aplicadores (equipe_id, aplicador_id)
  select v_id, x from (select distinct unnest(p_aplicadores) as x) s;

  return v_id;
end;
$$;

-- 8. Remover aprendente "tudo ou nada"
create or replace function public.aplicador_remover_crianca(p_crianca_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_qtd int;
begin
  if public.aplicador_papel() is distinct from 'admin' then
    raise exception 'Apenas administradores podem remover aprendentes.';
  end if;

  select count(*) into v_qtd from aplicador_atendimentos where crianca_id = p_crianca_id;
  if v_qtd > 0 then
    raise exception 'Esta aprendente já tem % atendimento(s) registrados. Exclua antes esses atendimentos na aba Atendimentos.', v_qtd;
  end if;

  delete from aplicador_equipes where crianca_id = p_crianca_id;
  delete from aplicador_atribuicoes where crianca_id = p_crianca_id;
  delete from aplicador_locais where crianca_id = p_crianca_id;
  delete from aplicador_criancas where id = p_crianca_id;

  if not found then
    raise exception 'Aprendente não encontrada.';
  end if;
end;
$$;

revoke all on function public.aplicador_esta_em_equipe(uuid, bigint, bigint) from public, anon, authenticated;
revoke all on function public.aplicador_criar_equipe(text, bigint, uuid, uuid, uuid[]) from public, anon;
revoke all on function public.aplicador_remover_crianca(bigint) from public, anon;
grant execute on function public.aplicador_criar_equipe(text, bigint, uuid, uuid, uuid[]) to authenticated;
grant execute on function public.aplicador_remover_crianca(bigint) to authenticated;
