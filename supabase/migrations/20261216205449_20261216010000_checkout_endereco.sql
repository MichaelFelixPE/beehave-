/*
# Endereço do local da saída (checkout_endereco)

1. Coluna nova
- `aplicador_atendimentos.checkout_endereco` (text, nula por padrão): registra onde o atendimento terminou, quando o profissional informa.
2. Função alterada
- `aplicador_checkout`: novo parâmetro final `p_endereco text default null`. Se vier preenchido, grava em `checkout_endereco` sem espaços nas pontas e com no máximo 200 caracteres (erro se exceder); se vier vazio ou nulo, a coluna fica nula. Todo o resto permanece igual: permissões, resumo, foto, distância, coordenadas e status (que continua dependendo só da chegada).
- A assinatura antiga de 5 argumentos foi substituída: como o novo parâmetro tem valor padrão, chamadas com 5 argumentos continuam funcionando normalmente.
3. Segurança
- EXECUTE revogado de public/anon e concedido a authenticated, como já era.
4. Notas
- Nenhuma tabela nova; nenhuma tela ou componente alterado.
*/

alter table public.aplicador_atendimentos add column if not exists checkout_endereco text;

drop function if exists public.aplicador_checkout(double precision, double precision, double precision, text, text);

create or replace function public.aplicador_checkout(p_lat double precision, p_lng double precision, p_prec double precision, p_foto text, p_resumo text, p_endereco text default null)
returns aplicador_atendimentos
language plpgsql security definer set search_path = public
as $$
declare v_at public.aplicador_atendimentos; v_loc public.aplicador_locais;
v_dist double precision; v_ok boolean; v_resumo text; v_end text; v_row public.aplicador_atendimentos;
begin
if public.aplicador_papel() not in ('aplicador','coordenador','psicologo','supervisor') then
raise exception 'Acesso não autorizado.';
end if;
v_resumo := btrim(coalesce(p_resumo, ''));
if char_length(v_resumo) < 10 or char_length(v_resumo) > 400 then
raise exception 'O resumo deve ter entre 10 e 400 caracteres.';
end if;
v_end := nullif(btrim(coalesce(p_endereco, '')), '');
if char_length(v_end) > 200 then
raise exception 'O endereço da saída deve ter no máximo 200 caracteres.';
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
checkout_endereco = v_end,
checkout_foto = p_foto, resumo = v_resumo,
status = case when v_loc.status = 'aprovado' and v_at.checkin_no_local
then 'finalizado' else 'revisar' end
where id = v_at.id
returning * into v_row;
return v_row;
end;
$$;

revoke all on function public.aplicador_checkout(double precision, double precision, double precision, text, text, text) from public, anon;
grant execute on function public.aplicador_checkout(double precision, double precision, double precision, text, text, text) to authenticated;
