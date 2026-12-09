# Project memory

## Product intent & audience

- Vite + React (frontend) with a Supabase/PostgreSQL backend.
- Main domain: a check-in/attendance app ("aplicador") for managing learners ("aprendentes"), locations, and service records ("atendimentos"), with photo uploads. Older public tables (`job_applications`, `certificados`) also exist and are intentionally public.
- Roles in `aplicador_usuarios.papel`: `admin`, `aplicador`, `supervisor`, `coordenador`, `psicologo`. Admin assigns learners to staff via `aplicador_atribuicoes`.
- Non-admin roles use a check-in screen (AplicadorApp.tsx) that reads `aplicador_criancas`, `aplicador_locais`, `aplicador_atendimentos`, uploads photos to the `aplicador-fotos` storage bucket, and calls RPCs `aplicador_checkin`, `aplicador_checkin_novo_local`, `aplicador_checkout`.
- Team hierarchy model: `aplicador_equipes` (one per learner; supervisor required, coordenador optional) and `aplicador_equipe_aplicadores` (member aplicadores). Supervisors/coordenadores see team atendimentos read-only via SECURITY DEFINER RPCs `aplicador_minhas_equipes()` and `aplicador_atendimentos_equipe(p_equipe_id default null)` (grants to authenticated only; revoked from public/anon).

## Brand personality & voice

- No brand guidelines inferred yet.

## Visual design & UX direction

- Tailwind CSS + lucide-react only (per `.bolt/prompt`); no extra UI/theme/icon packages unless requested; Lucide icons for logos.
- Check-in UI is locked unless the user asks: no changes to screens, components, or text of AplicadorApp.tsx during backend work.

## Decisions, constraints & rationale

- Database changes via NEW migrations only; never edit old migrations. Never alter existing tables/policies/functions unless explicitly asked; user sends SQL to apply "exactly as is" after pre-checks. Read-only requests must not touch DB or code.
- Non-admin roles have equal check-in permissions, always requiring an active user account and an assignment in `aplicador_atribuicoes`. Supervisors/coordenadores/psicólogos also access learners where they are responsible clinician (`aplicador_criancas.medico_id`).
- Non-admin roles must NOT have admin powers: approving locations, editing/deleting atendimentos, managing users, creating assignments, deleting photos (admin-only).
- Migration `20261204000002_quatro_papeis_regras_atendimento` tightened/extended RLS (policies `aplicador_cri_aplicador`, `aplicador_loc_aplicador`, `aplicador_ate_proprio`, `aplicador_atr_proprio`; storage `aplicador_fotos_insert`/`aplicador_fotos_select`, delete admin-only).
- RPCs `aplicador_checkin`, `aplicador_checkin_novo_local`, `aplicador_checkout` accept the 4 non-admin roles; role check helper `aplicador_papel()` (active accounts only).
- `aplicador_checkin_novo_local` (SECURITY DEFINER, verified): validates role, assignment, no 'em_andamento' atendimento for the user, descrição 2–80 chars, endereço 3–200, valid lat/lng, and a cap of 3 pending locations **per user** (`sugerido_por`, status 'pendente'). Inserts local with `status='pendente'`, `raio_metros=200`, then creates the atendimento immediately (checkin with the new local id).
- No uniqueness constraint or trigger on `aplicador_locais` prevents a learner from having multiple locations (approved or pending); a learner can accumulate locations from different users without limit.
- `aplicador_checkin` allows check-in at a 'pendente' location only when `sugerido_por = auth.uid()`; other users (even assigned) get "Este local ainda não foi aprovado pelo administrador."
- Team tables use admin-only RLS; team RPCs read-only, capped 500 rows, `checkin_em desc`. Teams↔assignments auto-synced via triggers (helper `aplicador_esta_em_equipe`); existing teams backfilled.
- Admin-only RPCs: `aplicador_criar_equipe(...)` and `aplicador_remover_crianca(crianca_id)` (blocked if atendimentos exist; cascades equipes/atribuições/locais/criança).
- `aplicador_atribuicoes` PK is `(aplicador_id, crianca_id)`; role-guard logic uses `on conflict do nothing`.
- Pre-existing, intentional security warnings: SECURITY DEFINER functions for logged-in users; open policies on `certificados`/`job_applications` (public by design).
- Schema notes: `aplicador_criancas.id` bigint; `aplicador_locais` has `status` in ('aprovado','pendente','recusado'), `sugerido_por`, `sugerido_em`, `precisao_m`, `raio_metros`; `aplicador_atendimentos` has `status` ('em_andamento' among others), `checkin_*` fields, `checkin_dist_m`, `checkin_no_local`, `checkin_foto`.
- Naming patterns: policies `{table}_{scope}`; triggers `aplicador_trg_*` / `aplicador_{event}`.
- User writes in Portuguese; respond in the user's language.

## Open questions & assumptions

- If an assigned supervisor still sees no data after reload, the issue may be in the frontend loading logic, not RLS — unverified.
- Exact schema of `aplicador_*` tables only partially known; atendimentos checkout/status lifecycle details not fully mapped.
- No frontend UI exists yet for teams (`aplicador_criar_equipe`/`aplicador_remover_crianca`) — do not build UI unless asked.
- Trigger-based assignment sync assumes teams are the source of truth; manual admin assignments outside teams are not auto-revoked — conflict behavior unverified.
- Possible data-hygiene concern (not requested to fix): unlimited locations per learner and the per-user pending cap may allow duplicates if learner has multiple staff — no action taken.