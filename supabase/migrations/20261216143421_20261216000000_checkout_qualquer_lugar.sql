/*
# Saída em qualquer lugar não interfere no status do atendimento

1. Mudança de regra
- O profissional pode encerrar o atendimento em qualquer lugar (ex.: começou na escola e terminou na casa da aprendente). A saída fora do raio do local de chegada continua sendo registrada (coordenadas, precisão, distância e a marcação de dentro/fora do raio), mas deixa de bloquear ou mandar o atendimento para revisão.
2. Funções alteradas
- `aplicador_checkout`: removida qualquer exigência de proximidade para permitir a saída (não havia bloqueio, mas o status dependia da saída). O status final agora depende só da chegada: 'finalizado' quando o local está aprovado e a chegada foi dentro do raio; 'revisar' caso contrário. Continua gravando checkout_em/lat/lng/precisão/distância/checkout_no_local/foto/resumo e calculando duração pelo gatilho existente.
- `aplicador_aprovar_local`: ao aprovar um local, os atendimentos daquele local com chegada dentro do raio saem de 'revisar' para 'finalizado' mesmo que a saída tenha sido fora do local (a condição `checkout_no_local is true` foi removida).
3. Permissões
- Inalteradas: mesmos papéis, mesmas checagens de atribuição, resumo, foto e atendimento em andamento.
4. Notas
- Nenhuma tabela nova; nenhuma tela ou componente alterado.
*/

create or replace function public.aplicador_checkout(p_lat double precision, p_lng double precision, p_prec double precision, p_foto text, p_resumo text)
returns aplicador_atendimentos
language plpgsql security definer set search_path = public
as $$
declare v_at public.aplicador_atendimentos; v_loc public.aplicador_locais;
v_dist double precision; v_ok boolean; v_resumo text; v_row public.aplicador_atendimentos;
begin
if public.aplicador_papel() not in ('aplicador','coordenador','psicologo','supervisor') then
raise exception 'Acesso não autorizado.';
end if;
v_resumo := btrim(coalesce(p_resumo, ''));
if char_length(v_resumo) < 10 or char_length(v_resumo) > 400 then
raise exception 'O resumo deve ter entre 10 e 400 caracteres.';
end if;
select * into v_at from public.aplicador_atendimentos
where aplicador_id = auth.uid() and status = 'em_andamento' for update;
if not found then raise exception 'Nenhum atendimento em andamento.'; end if;
select * into v_loc from public.aplicador_locais where id = v_at.local_id;
v_dist := public.aplicador_dist_m(p_lat, p_lng, v_loc.latitude, v_loc.longitude);
v_ok := v_dist <= v_loc.raio_metros;
update public.aplicador_atendimentos set
checkout_em = now(), checkout_lat = p_lat, checkout_lng = p_lng,
checkout_precisao_m = p_prec, checkout_dist_m = v_dist, checkout_no_local = v_ok,
checkout_foto = p_foto, resumo = v_resumo,
status = case when v_loc.status = 'aprovado' and v_at.checkin_no_local
then 'finalizado' else 'revisar' end
where id = v_at.id
returning * into v_row;
return v_row;
end;
$$;

create or replace function public.aplicador_aprovar_local(p_local_id bigint, p_aprovar boolean, p_descricao text default null, p_endereco text default null, p_raio integer default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_loc public.aplicador_locais;
begin
  if public.aplicador_papel() is distinct from 'admin' then
    raise exception 'Apenas administradores.';
  end if;
  if p_raio is not null and (p_raio < 20 or p_raio > 2000) then
    raise exception 'O raio deve ficar entre 20 e 2000 metros.';
  end if;
  select * into v_loc from public.aplicador_locais where id = p_local_id for update;
  if not found then raise exception 'Local não encontrado.'; end if;
  if v_loc.status <> 'pendente' then raise exception 'Este local não está pendente.'; end if;

  if p_aprovar then
    update public.aplicador_locais set
      status = 'aprovado', aprovado_por = auth.uid(), aprovado_em = now(),
      descricao   = coalesce(nullif(btrim(p_descricao), ''), descricao),
      endereco    = coalesce(nullif(btrim(p_endereco), ''), endereco),
      raio_metros = coalesce(p_raio, raio_metros)
    where id = p_local_id;
    update public.aplicador_atendimentos set status = 'finalizado'
     where local_id = p_local_id and status = 'revisar'
       and checkin_no_local is true;
  else
    update public.aplicador_locais set
      status = 'recusado', aprovado_por = auth.uid(), aprovado_em = now()
    where id = p_local_id;
  end if;

  insert into public.aplicador_auditoria (usuario_id, acao, tabela, registro_id, antes)
  values (auth.uid(), case when p_aprovar then 'aprovou_local' else 'recusou_local' end,
          'aplicador_locais', p_local_id::text, to_jsonb(v_loc));
end;
$$;
