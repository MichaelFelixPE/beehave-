/*
# Explicitar acesso dos 4 papéis de atendimento nas políticas de RLS e storage

## Resumo
Torna explícitas — para aplicador, supervisor, coordenador e psicólogo — as regras que
antes valiam implicitamente: ver as próprias aprendentes atribuídas, os locais delas,
os próprios atendimentos, as próprias atribuições e enviar/ler as próprias fotos no
bucket 'aplicador-fotos'.

## Regra aplicada em todas as políticas alteradas
- O papel precisa ser um dos 4: aplicador, supervisor, coordenador, psicologo.
- A função aplicador_papel() só retorna valor para usuários com conta ativa
  (filtra `ativo`), então exigir papel válido já exige usuário ativo.
- Onde a regra é por atribuição, a atribuição precisa existir em aplicador_atribuicoes.
- Onde a regra é por posse (próprios atendimentos/atribuições/fotos), continua por
  auth.uid() + papel válido.

## O que NÃO muda
- Políticas de administrador (admin): nenhuma é alterada — admin continua com acesso
  total via suas próprias políticas.
- Políticas de acesso via aplicador_criancas.medico_id (_medico): mantidas como estão.
- Poderes administrativos (aprovar locais, editar/excluir atendimentos, gerenciar
  usuários, criar atribuições): continuam exclusivos do admin.
- Funções RPC aplicador_checkin, aplicador_checkin_novo_local e aplicador_checkout:
  já aceitam os 4 papéis desde a migration anterior — nada a alterar.
- Nenhum dado é alterado ou apagado.
*/

-- 1. Aprendentes: ver as atribuídas a si (4 papéis + atribuição existente)
drop policy if exists aplicador_cri_aplicador on public.aplicador_criancas;
create policy aplicador_cri_aplicador on public.aplicador_criancas for select to authenticated
  using (
    public.aplicador_papel() in ('aplicador','supervisor','coordenador','psicologo')
    and exists (
      select 1 from public.aplicador_atribuicoes t
      where t.crianca_id = aplicador_criancas.id and t.aplicador_id = auth.uid()
    )
  );

-- 2. Locais: ver os das aprendentes atribuídas a si (4 papéis + atribuição existente)
drop policy if exists aplicador_loc_aplicador on public.aplicador_locais;
create policy aplicador_loc_aplicador on public.aplicador_locais for select to authenticated
  using (
    public.aplicador_papel() in ('aplicador','supervisor','coordenador','psicologo')
    and exists (
      select 1 from public.aplicador_atribuicoes t
      where t.crianca_id = aplicador_locais.crianca_id and t.aplicador_id = auth.uid()
    )
  );

-- 3. Próprios atendimentos (4 papéis, conta ativa, por posse)
drop policy if exists aplicador_ate_proprio on public.aplicador_atendimentos;
create policy aplicador_ate_proprio on public.aplicador_atendimentos for select to authenticated
  using (
    public.aplicador_papel() in ('aplicador','supervisor','coordenador','psicologo')
    and aplicador_id = auth.uid()
  );

-- 4. Próprias atribuições (4 papéis, conta ativa, por posse)
drop policy if exists aplicador_atr_proprio on public.aplicador_atribuicoes;
create policy aplicador_atr_proprio on public.aplicador_atribuicoes for select to authenticated
  using (
    public.aplicador_papel() in ('aplicador','supervisor','coordenador','psicologo')
    and aplicador_id = auth.uid()
  );

-- 5. Fotos: enviar para a própria pasta (4 papéis, conta ativa)
drop policy if exists aplicador_fotos_insert on storage.objects;
create policy aplicador_fotos_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'aplicador-fotos'
    and public.aplicador_papel() in ('aplicador','supervisor','coordenador','psicologo')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 6. Fotos: ler as próprias (4 papéis) — admin mantém leitura de todas
drop policy if exists aplicador_fotos_select on storage.objects;
create policy aplicador_fotos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'aplicador-fotos'
    and (
      (
        public.aplicador_papel() in ('aplicador','supervisor','coordenador','psicologo')
        and (storage.foldername(name))[1] = auth.uid()::text
      )
      or public.aplicador_papel() = 'admin'
    )
  );
