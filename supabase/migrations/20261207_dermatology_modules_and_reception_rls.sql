-- DermOS: módulos dermatológicos para perfis owner/doctor e correção das policies
-- de recepção que estavam divergentes no banco ativo. Não altera outros projetos.

-- A secretaria continua com agenda e diretório administrativos através das views/RPCs
-- já existentes; leituras clínicas diretas ficam restritas aos papéis clínicos.
drop policy if exists patients_clinical_read on public.patients;
drop policy if exists patients_clinical_insert on public.patients;
drop policy if exists patients_clinical_update on public.patients;
create policy patients_clinical_read on public.patients for select to authenticated
  using ((select public.can_read_clinical_data()));
create policy patients_clinical_insert on public.patients for insert to authenticated
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role));
create policy patients_clinical_update on public.patients for update to authenticated
  using ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role))
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role));

drop policy if exists lesions_read on public.lesions;
drop policy if exists lesions_insert on public.lesions;
create policy lesions_read on public.lesions for select to authenticated
  using ((select public.can_read_clinical_data()));
create policy lesions_insert on public.lesions for insert to authenticated
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role));

drop policy if exists attachments_read on public.attachments;
drop policy if exists attachments_insert on public.attachments;
create policy attachments_read on public.attachments for select to authenticated
  using ((select public.can_read_clinical_data()));
create policy attachments_insert on public.attachments for insert to authenticated
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role));

drop policy if exists prescriptions_read on public.prescriptions;
drop policy if exists prescriptions_insert on public.prescriptions;
create policy prescriptions_read on public.prescriptions for select to authenticated
  using ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role));
create policy prescriptions_insert on public.prescriptions for insert to authenticated
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role));

drop policy if exists prescription_items_read on public.prescription_items;
drop policy if exists prescription_items_insert on public.prescription_items;
create policy prescription_items_read on public.prescription_items for select to authenticated
  using ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role));
create policy prescription_items_insert on public.prescription_items for insert to authenticated
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role));

-- Fotos clínicas permanecem no bucket privado e sem acesso para reception/finance.
drop policy if exists clinical_files_select on storage.objects;
drop policy if exists clinical_files_insert on storage.objects;
create policy clinical_files_select on storage.objects for select to authenticated
  using (bucket_id = 'clinical-files' and (select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role));
create policy clinical_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'clinical-files' and (select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role,'assistant'::public.app_role) and (storage.foldername(name))[1] = (select auth.uid())::text);

alter table public.patients add column if not exists is_pregnant boolean;
alter table public.patients add column if not exists isotretinoin_use boolean;
alter table public.patients add column if not exists glogau text;
alter table public.patients add column if not exists profile_photo_path text;
alter table public.patients add column if not exists lgpd_consent_signed_at timestamptz;
alter table public.patients add column if not exists lgpd_consent_document_path text;

alter table public.encounters add column if not exists habits_and_routine text;
alter table public.encounters add column if not exists dermoscopic_exam text;
alter table public.encounters add column if not exists structured_dermatology_exam jsonb not null default '{}'::jsonb;
alter table public.encounters add column if not exists ai_draft_reviewed_at timestamptz;
alter table public.encounters add column if not exists ai_draft_source boolean not null default false;

-- Permitir revisão/edição médica posterior e autosalvamento de rascunhos.
drop policy if exists encounters_update_clinician on public.encounters;
create policy encounters_update_clinician on public.encounters for update to authenticated
  using ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role)
    and (professional_id = (select auth.uid()) or (select public.current_role()) = 'owner'::public.app_role))
  with check ((select public.current_role()) in ('owner'::public.app_role,'doctor'::public.app_role)
    and (professional_id = (select auth.uid()) or (select public.current_role()) = 'owner'::public.app_role));

create or replace function public.can_manage_dermatology_modules()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_role() in ('owner'::public.app_role,'doctor'::public.app_role), false); $$;
revoke all on function public.can_manage_dermatology_modules() from public, anon;
grant execute on function public.can_manage_dermatology_modules() to authenticated;

create table if not exists public.aesthetic_procedures (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  professional_id uuid not null references public.profiles(id),
  encounter_id uuid references public.encounters(id) on delete set null,
  procedure_type text not null,
  body_region text not null,
  product_name text,
  amount numeric(12,3),
  amount_unit text,
  lot text,
  performed_at timestamptz not null default now(),
  planned_touchup_at timestamptz,
  cost_amount numeric(12,2) not null default 0 check (cost_amount >= 0),
  price_amount numeric(12,2) not null default 0 check (price_amount >= 0),
  before_photo_path text,
  after_photo_path text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_vials (
  id uuid primary key default gen_random_uuid(),
  product_name text not null,
  lot text not null,
  expires_at date not null,
  opened_at date,
  units_remaining numeric(12,3) not null default 0 check (units_remaining >= 0),
  unit_name text not null default 'unidades',
  unit_cost numeric(12,4) check (unit_cost is null or unit_cost >= 0),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(product_name, lot)
);

create table if not exists public.financial_entries (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  procedure_id uuid references public.aesthetic_procedures(id) on delete set null,
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  status text not null default 'pending' check (status in ('pending','paid','cancelled')),
  due_at timestamptz,
  paid_at timestamptz,
  payment_method text,
  notes text,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.procedure_followups (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  procedure_id uuid not null references public.aesthetic_procedures(id) on delete cascade,
  day_offset integer not null,
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','done','cancelled')),
  reply text,
  responded_at timestamptz,
  possible_intercurrence boolean not null default false,
  created_at timestamptz not null default now(),
  unique(procedure_id, day_offset)
);

create table if not exists public.dermatology_scores (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  professional_id uuid not null references public.profiles(id),
  scale text not null check (scale in ('EASI','SCORAD','DLQI','SALT','Sinclair','PASI','BSA','IGA')),
  score numeric(10,3) not null check (score >= 0),
  details text,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists aesthetic_procedures_patient_idx on public.aesthetic_procedures(patient_id, performed_at desc);
create index if not exists aesthetic_procedures_touchup_idx on public.aesthetic_procedures(planned_touchup_at) where planned_touchup_at is not null;
create index if not exists inventory_vials_expiry_idx on public.inventory_vials(expires_at);
create index if not exists procedure_followups_due_idx on public.procedure_followups(status, due_at);
create index if not exists financial_entries_patient_idx on public.financial_entries(patient_id, created_at desc);
create index if not exists dermatology_scores_patient_idx on public.dermatology_scores(patient_id, recorded_at desc);

create or replace function public.create_procedure_followups()
returns trigger language plpgsql security definer set search_path = public
as $$
declare offset_days integer;
begin
  foreach offset_days in array array[1,3,15,120] loop
    insert into public.procedure_followups(patient_id, procedure_id, day_offset, due_at)
    values (new.patient_id, new.id, offset_days, new.performed_at + make_interval(days => offset_days))
    on conflict (procedure_id, day_offset) do nothing;
  end loop;
  if new.planned_touchup_at is not null then
    insert into public.procedure_followups(patient_id, procedure_id, day_offset, due_at)
    values (new.patient_id, new.id, 0, new.planned_touchup_at)
    on conflict (procedure_id, day_offset) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists aesthetic_procedure_followups on public.aesthetic_procedures;
create trigger aesthetic_procedure_followups after insert on public.aesthetic_procedures
for each row execute function public.create_procedure_followups();

alter table public.aesthetic_procedures enable row level security;
alter table public.inventory_vials enable row level security;
alter table public.financial_entries enable row level security;
alter table public.procedure_followups enable row level security;
alter table public.dermatology_scores enable row level security;

revoke all on public.aesthetic_procedures, public.inventory_vials, public.financial_entries, public.procedure_followups, public.dermatology_scores from anon, authenticated;
grant select, insert, update on public.aesthetic_procedures, public.inventory_vials, public.financial_entries, public.procedure_followups, public.dermatology_scores to authenticated;

create policy aesthetic_procedures_clinician_all on public.aesthetic_procedures for all to authenticated
  using ((select public.can_manage_dermatology_modules())) with check ((select public.can_manage_dermatology_modules()));
create policy inventory_vials_clinician_all on public.inventory_vials for all to authenticated
  using ((select public.can_manage_dermatology_modules())) with check ((select public.can_manage_dermatology_modules()));
create policy financial_entries_clinician_all on public.financial_entries for all to authenticated
  using ((select public.can_manage_dermatology_modules())) with check ((select public.can_manage_dermatology_modules()));
create policy procedure_followups_clinician_all on public.procedure_followups for all to authenticated
  using ((select public.can_manage_dermatology_modules())) with check ((select public.can_manage_dermatology_modules()));
create policy dermatology_scores_clinician_all on public.dermatology_scores for all to authenticated
  using ((select public.can_manage_dermatology_modules())) with check ((select public.can_manage_dermatology_modules()));
