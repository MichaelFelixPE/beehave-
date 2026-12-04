# Project memory

## Product intent & audience

- Vite + React (frontend) with a Supabase/PostgreSQL backend.
- Main domain: a check-in/attendance app ("aplicador") for managing learners ("aprendentes"), locations, and service records ("atendimentos"), with photo uploads. Older public tables (`job_applications`, `certificados`) also exist and are intentionally public.
- Roles in `aplicador_usuarios.papel`: `admin`, `aplicador`, `supervisor`, `coordenador`, `psicologo`. Admin assigns learners to staff via `aplicador_atribuicoes`.
- Non-admin roles use a check-in screen (AplicadorApp.tsx) that reads `aplicador_criancas`, `aplicador_locais`, `aplicador_atendimentos`, uploads photos to the `aplicador-fotos` storage bucket, and calls RPCs `aplicador_checkin`, `aplicador_checkin_novo_local`, `aplicador_checkout`.

## Brand personality & voice

- No brand guidelines inferred yet.

## Visual design & UX direction

- Tailwind CSS + lucide-react only (per `.bolt/prompt`); no extra UI/theme/icon packages unless requested; Lucide icons for logos.
- Check-in UI must be treated as locked unless the user asks: the user explicitly forbids changing screens, components, or text of AplicadorApp.tsx during backend fixes.

## Decisions, constraints & rationale

- Database changes must be made via NEW migrations only; never edit old migrations. Front-end untouched during permission fixes.
- Non-admin roles (aplicador, supervisor, coordenador, psicologo) have equal check-in permissions, always requiring an active user account and an existing assignment in `aplicador_atribuicoes`.
- Supervisors/coordenadores/psicólogos also get access to learners where they are the responsible clinician via `aplicador_criancas.medico_id`.
- Non-admin roles must NOT have admin powers: approving locations, editing/deleting atendimentos, managing users, creating assignments, deleting photos (admin-only).
- Migration `20261204000002_quatro_papeis_regras_atendimento` tightened/extended RLS: `aplicador_cri_aplicador`, `aplicador_loc_aplicador`, `aplicador_ate_proprio`, `aplicador_atr_proprio` now require one of the 4 non-admin roles + assignment/ownership; storage policies `aplicador_fotos_insert` and `aplicador_fotos_select` now require one of the 4 roles (select keeps admin-all; delete remains admin-only).
- RPCs `aplicador_checkin`, `aplicador_checkin_novo_local`, `aplicador_checkout` already accept the 4 roles (fixed in earlier migration `unificar_atendimento_quatro_classes`); role check helper is `aplicador_papel()` (returns value only for active accounts).
- No CHECK constraints/triggers/FKs on `aplicador_atribuicoes`/`aplicador_atendimentos` require a specific role.
- Pre-existing, intentional security warnings: SECURITY DEFINER functions executable by logged-in users; open policies on `certificados`/`job_applications` (public by design).
- Other tables: `aplicador_usuarios`, `aplicador_criancas`, `aplicador_locais`, `aplicador_atendimentos`, `aplicador_atribuicoes`; bucket `aplicador-fotos` with per-user folder storage policies.
- Policy naming pattern `{table}_{scope}` (e.g., `aplicador_cri_aplicador`, `aplicador_fotos_insert`).
- User writes in Portuguese; respond in the user's language.

## Open questions & assumptions

- If an assigned supervisor still sees no data after reload, the issue may be in the frontend loading logic, not RLS — unverified.
- Exact schema (columns/relationships) of `aplicador_*` tables only partially known.
- Whether admin UI can assign to supervisor/coordenador/psicologo in all flows — assumed yes per user request.