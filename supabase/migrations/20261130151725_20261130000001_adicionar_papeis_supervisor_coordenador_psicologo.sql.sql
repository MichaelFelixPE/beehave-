/*
# Adicionar papéis Supervisor, Coordenador e Psicólogo ao módulo Aplicador

## Resumo
Permite que o administrador libere acesso escolhendo entre cinco papéis:
Aplicador, Supervisor, Coordenador, Psicólogo e Administrador.

## Mudanças
1. **Dados**: usuários existentes com papel 'medico' passam a ter papel 'supervisor'
   (o valor 'medico' já era exibido como "Supervisor" na interface, então nada muda para eles).
2. **Restrição da tabela `aplicador_usuarios`**: a lista de papéis válidos passa a ser
   'admin', 'aplicador', 'supervisor', 'coordenador', 'psicologo'.
3. **Função `aplicador_admin_vincular`**: passa a aceitar os novos papéis ao liberar acesso.
4. **Políticas de RLS**: as políticas que davam acesso de leitura ao papel 'medico'
   (crianças, locais, atendimentos e usuários) passam a aceitar também 'supervisor',
   'coordenador' e 'psicologo' — ou seja, qualquer um desses papéis vê os dados das
   aprendentes em que estiver marcado como responsável.

## O que NÃO muda
- Tabelas, colunas, relacionamentos, bucket e grants permanecem iguais.
- Apenas 'aplicador' pode fazer check-in/check-out (como já era para 'medico'/'supervisor').
- Administrador mantém controle total.
*/

-- 1. Migrar papel antigo 'medico' para 'supervisor'
update public.aplicador_usuarios set papel = 'supervisor' where papel = 'medico';

-- 2. Ampliar a lista de papéis válidos
alter table public.aplicador_usuarios
  drop constraint aplicador_usuarios_papel_check;
alter table public.aplicador_usuarios
  add constraint aplicador_usuarios_papel_check
  check (papel in ('admin','aplicador','supervisor','coordenador','psicologo'));

-- 3. Atualizar validação da função que libera acesso
create or replace function public.aplicador_admin_vincular(p_email text, p_nome text, p_papel text)
returns void language plpgsql security definer set search_path = public, auth as $$
declare v_id uuid;
begin
  if public.aplicador_papel() is distinct from 'admin' then raise exception 'Apenas administradores.'; end if;
  if p_papel not in ('admin','aplicador','supervisor','coordenador','psicologo') then raise exception 'Papel inválido.'; end if;
  select id into v_id from auth.users where lower(email) = lower(btrim(p_email));
  if v_id is null then
    raise exception 'Esse e-mail ainda não existe em Authentication > Users no Supabase. Crie o usuário lá primeiro.';
  end if;
  insert into public.aplicador_usuarios (id, nome, email, papel)
  values (v_id, btrim(p_nome), lower(btrim(p_email)), p_papel)
  on conflict (id) do update set nome = excluded.nome, papel = excluded.papel, ativo = true;
end $$;

-- 4. Políticas de leitura: estender 'medico' para os novos papéis de supervisão
drop policy if exists aplicador_cri_medico on public.aplicador_criancas;
create policy aplicador_cri_medico on public.aplicador_criancas for select to authenticated
  using (public.aplicador_papel() in ('supervisor','coordenador','psicologo') and medico_id = auth.uid());

drop policy if exists aplicador_loc_medico on public.aplicador_locais;
create policy aplicador_loc_medico on public.aplicador_locais for select to authenticated
  using (public.aplicador_papel() in ('supervisor','coordenador','psicologo') and exists (
    select 1 from public.aplicador_criancas c
    where c.id = aplicador_locais.crianca_id and c.medico_id = auth.uid()));

drop policy if exists aplicador_ate_medico on public.aplicador_atendimentos;
create policy aplicador_ate_medico on public.aplicador_atendimentos for select to authenticated
  using (public.aplicador_papel() in ('supervisor','coordenador','psicologo') and exists (
    select 1 from public.aplicador_criancas c
    where c.id = aplicador_atendimentos.crianca_id and c.medico_id = auth.uid()));

drop policy if exists aplicador_usr_medico on public.aplicador_usuarios;
create policy aplicador_usr_medico on public.aplicador_usuarios for select to authenticated
  using (public.aplicador_papel() in ('supervisor','coordenador','psicologo') and id in (
    select a.aplicador_id from public.aplicador_atendimentos a));
