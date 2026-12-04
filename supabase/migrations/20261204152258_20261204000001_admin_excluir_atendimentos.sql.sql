/*
# Permitir que administrador ativo exclua atendimentos (e suas fotos)

## Resumo
Cria a permissão de exclusão de registros em `aplicador_atendimentos` exclusivamente
para usuários com papel 'admin' e conta ativa. Aplicador, psicólogo, coordenador e
supervisor continuam sem poder excluir (suas políticas permanecem somente leitura).

Cria também permissão para o administrador apagar as fotos do atendimento no bucket
privado 'aplicador-fotos' (as fotos ficam na pasta do aplicador; sem essa permissão
o administrador não conseguiria removê-las do armazenamento).

## O que NÃO muda
- Nenhuma tabela, coluna ou dado é alterado ou apagado por esta migração.
- Nenhuma política existente é modificada — apenas políticas novas são criadas.
*/

drop policy if exists aplicador_ate_admin_excluir on public.aplicador_atendimentos;
create policy aplicador_ate_admin_excluir on public.aplicador_atendimentos for delete to authenticated
  using (public.aplicador_papel() = 'admin');

drop policy if exists aplicador_fotos_delete on storage.objects;
create policy aplicador_fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'aplicador-fotos' and public.aplicador_papel() = 'admin');
