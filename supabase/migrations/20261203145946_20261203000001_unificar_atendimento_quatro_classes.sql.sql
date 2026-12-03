/*
# Unificar acesso ao atendimento para aplicador, coordenador, psicólogo e supervisor

## Resumo
As 4 classes de usuário (aplicador, coordenador, psicólogo e supervisor) passam a usar
exatamente as mesmas funções de atendimento. A única diferença entre elas é o nome.
O administrador continua com suas permissões atuais, inalteradas.

## Mudanças
1. **Função `aplicador_checkin`**: passa a aceitar as 4 classes (antes só 'aplicador').
2. **Função `aplicador_checkin_novo_local`**: idem.
3. **Função `aplicador_checkout`**: idem.

## O que NÃO muda
- Nenhuma tabela, coluna ou dado é alterado ou apagado.
- As regras internas das funções (validação de atribuição, local aprovado, distância,
  limite de locais pendentes, resumo) permanecem idênticas.
- Políticas de RLS e storage: as 4 classes já tinham permissão de ler seus próprios
  atendimentos e gravar fotos em sua própria pasta no bucket — nada a alterar.
- Administrador: acesso total mantido.
*/

create or replace function public.aplicador_checkin(p_local_id bigint, p_lat double precision, p_lng double precision, p_prec double precision, p_foto text)
returns public.aplicador_atendimentos
language plpgsql security definer set search_path = public as $$
declare v_loc public.aplicador_locais; v_dist double precision; v_ok boolean; v_row public.aplicador_atendimentos;
begin
  if public.aplicador_papel() not in ('aplicador','coordenador','psicologo','supervisor') then
    raise exception 'Acesso não autorizado.';
  end if;
  select * into v_loc from public.aplicador_locais where id = p_local_id;
  if not found then raise exception 'Local não encontrado.'; end if;
  if v_loc.status = 'recusado' then
    raise exception 'Este local foi recusado pelo administrador.';
  end if;
  if v_loc.status = 'pendente' and v_loc.sugerido_por is distinct from auth.uid() then
    raise exception 'Este local ainda não foi aprovado pelo administrador.';
  end if;
  if not exists (select 1 from public.aplicador_atribuicoes
                 where aplicador_id = auth.uid() and crianca_id = v_loc.crianca_id) then
    raise exception 'Você não está atribuído a esta criança.';
  end if;
  if exists (select 1 from public.aplicador_atendimentos
             where aplicador_id = auth.uid() and status = 'em_andamento') then
    raise exception 'Você já tem um atendimento em andamento.';
  end if;
  v_dist := public.aplicador_dist_m(p_lat, p_lng, v_loc.latitude, v_loc.longitude);
  v_ok := v_dist <= v_loc.raio_metros;
  insert into public.aplicador_atendimentos
    (aplicador_id, crianca_id, local_id, checkin_em, checkin_lat, checkin_lng,
     checkin_precisao_m, checkin_dist_m, checkin_no_local, checkin_foto)
  values (auth.uid(), v_loc.crianca_id, v_loc.id, now(), p_lat, p_lng,
          p_prec, v_dist, v_ok, p_foto)
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.aplicador_checkin_novo_local(p_crianca_id bigint, p_descricao text, p_endereco text, p_lat double precision, p_lng double precision, p_prec double precision, p_foto text)
returns public.aplicador_atendimentos
language plpgsql security definer set search_path = public as $$
declare v_loc_id bigint; v_desc text; v_end text; v_row public.aplicador_atendimentos;
begin
  if public.aplicador_papel() not in ('aplicador','coordenador','psicologo','supervisor') then
    raise exception 'Acesso não autorizado.';
  end if;
  if not exists (select 1 from public.aplicador_atribuicoes
                 where aplicador_id = auth.uid() and crianca_id = p_crianca_id) then
    raise exception 'Você não está atribuído a esta criança.';
  end if;
  if exists (select 1 from public.aplicador_atendimentos
             where aplicador_id = auth.uid() and status = 'em_andamento') then
    raise exception 'Você já tem um atendimento em andamento.';
  end if;
  v_desc := btrim(coalesce(p_descricao, ''));
  v_end  := btrim(coalesce(p_endereco, ''));
  if char_length(v_desc) < 2 or char_length(v_desc) > 80 then
    raise exception 'Informe a descrição do local (2 a 80 caracteres).';
  end if;
  if char_length(v_end) < 3 or char_length(v_end) > 200 then
    raise exception 'Informe o endereço (3 a 200 caracteres).';
  end if;
  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Localização inválida.';
  end if;
  if (select count(*) from public.aplicador_locais
       where sugerido_por = auth.uid() and status = 'pendente') >= 3 then
    raise exception 'Você já tem 3 locais aguardando aprovação. Peça ao administrador para aprovar antes de enviar outro.';
  end if;

  insert into public.aplicador_locais
    (crianca_id, descricao, endereco, latitude, longitude, raio_metros,
     status, sugerido_por, sugerido_em, precisao_m)
  values (p_crianca_id, v_desc, v_end, p_lat, p_lng, 200,
          'pendente', auth.uid(), now(), p_prec)
  returning id into v_loc_id;

  insert into public.aplicador_atendimentos
    (aplicador_id, crianca_id, local_id, checkin_em, checkin_lat, checkin_lng,
     checkin_precisao_m, checkin_dist_m, checkin_no_local, checkin_foto)
  values (auth.uid(), p_crianca_id, v_loc_id, now(), p_lat, p_lng,
          p_prec, 0, true, p_foto)
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.aplicador_checkout(p_lat double precision, p_lng double precision, p_prec double precision, p_foto text, p_resumo text)
returns public.aplicador_atendimentos
language plpgsql security definer set search_path = public as $$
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
    status = case when v_loc.status = 'aprovado' and v_at.checkin_no_local and v_ok
                  then 'finalizado' else 'revisar' end
  where id = v_at.id
  returning * into v_row;
  return v_row;
end $$;
