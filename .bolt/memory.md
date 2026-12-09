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

- Database changes via NEW migrations only; never edit old migrations. Front-end untouched during backend fixes; never alter existing tables/policies/functions unless explicitly asked — user sends SQL to apply "exactly as is" after pre-checks.
- Non-admin roles have equal check-in permissions, always requiring an active user account and an assignment in `aplicador_atribuicoes`. Supervisors/coordenadores/psicólogos also access learners where they are responsible clinician (`aplicador_criancas.medico_id`).
- Non-admin roles must NOT have admin powers: approving locations, editing/deleting atendimentos, managing users, creating assignments, deleting photos (admin-only).
- Migration `20261204000002_quatro_papeis_regras_atendimento` tightened/extended RLS: policies `aplicador_cri_aplicador`, `aplicador_loc_aplicador`, `aplicador_ate_proprio`, `aplicador_atr_proprio` require one of the 4 non-admin roles + assignment/ownership; storage policies `aplicador_fotos_insert`/`aplicador_fotos_select` require one of the 4 roles (select keeps admin-all; delete admin-only).
- RPCs `aplicador_checkin`, `aplicador_checkin_novo_local`, `aplicador_checkout` accept the 4 roles; role check helper is `aplicador_papel()` (returns value only for active accounts).
- Team tables use admin-only RLS (`aplicador_equipes_admin`, `aplicador_equipe_aplicadores_admin` via `aplicador_papel() = 'admin'`). Team RPCs: supervisor sees coordenador + member aplicadores' atendimentos; coordenador sees only member aplicadores'. Read-only, capped at 500 rows, ordered by `checkin_em desc`.
- Teams↔assignments are auto-synced (applied migration): triggers on `aplicador_equipes`/`aplicador_equipe_aplicadores` grant/revoke `aplicador_atribuicoes` — insertion gives supervisor/coordenador/members their assignment; removal revokes it only if the person isn't in another team of the same learner (helper `aplicador_esta_em_equipe`). Existing teams backfilled into assignments.
- Admin-only "all-or-nothing" RPCs: `aplicador_criar_equipe(nome, crianca_id, supervisor_id, coordenador_id, aplicadores[])` (validates name ≥2 chars, ≥1 aplicador, active correct-role users; execute granted to authenticated) and `aplicador_remover_crianca(crianca_id)` (blocked if atendimentos exist; deletes equipes, atribuicoes, locais, crianca in one transaction). `aplicador_esta_em_equipe` revoked from all (internal helper).
- `aplicador_atribuicoes` PK is `(aplicador_id, crianca_id)`; role-guard logic uses `on conflict do nothing` rather than CHECK/FK constraints on specific roles.
- Pre-existing, intentional security warnings: SECURITY DEFINER functions executable by logged-in users; open policies on `certificados`/`job_applications` (public by design).
- Other tables: `aplicador_usuarios`, `aplicador_criancas` (id is bigint), `aplicador_locais`, `aplicador_atendimentos` (`crianca_id`, `local_id`), `aplicador_atribuicoes`; bucket `aplicador-fotos` with per-user folder storage policies.
- Policy naming pattern `{table}_{scope}` (e.g., `aplicador_fotos_insert`); trigger naming `aplicador_trg_*` / `aplicador_{event}`.
- User writes in Portuguese; respond in the user's language.

## Open questions & assumptions

- If an assigned supervisor still sees no data after reload, the issue may be in the frontend loading logic, not RLS — unverified.
- Exact schema (columns/relationships) of `aplicador_*` tables only partially known.
- No frontend UI exists yet for teams (including `aplicador_criar_equipe`/`aplicador_remover_crianca`) — unknown how/when the user plans to surface them; UI must not be built unless asked.
- Trigger-based assignment sync assumes teams are the source of truth for assignments; manual admin assignments outside teams are not auto-revoked — unverified behavior on conflicts.