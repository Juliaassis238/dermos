-- DermOS: campos explícitos para fatos mencionados pela IA, trilha mínima de consentimento
-- e adendos sem alterar evoluções já assinadas. Nenhuma linha de paciente é inserida.

alter table public.encounters
  add column if not exists medications_mentioned text,
  add column if not exists allergies_mentioned text,
  add column if not exists parent_encounter_id uuid references public.encounters(id) on delete set null;

create or replace function public.guard_encounter_change()
returns trigger language plpgsql set search_path = public
as $$
declare parent_patient_id uuid;
begin
  if tg_op = 'UPDATE' and old.status = 'signed' then
    raise exception 'Evoluções assinadas são imutáveis. Registre uma correção como novo adendo.';
  end if;
  if new.parent_encounter_id is not null then
    select patient_id into parent_patient_id
    from public.encounters where id = new.parent_encounter_id;
    if parent_patient_id is null or parent_patient_id <> new.patient_id then
      raise exception 'O adendo deve pertencer ao mesmo paciente da evolução relacionada.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_encounter_change() from public, anon, authenticated;
drop trigger if exists encounters_guard_signed on public.encounters;
create trigger encounters_guard_signed
  before insert or update on public.encounters
  for each row execute function public.guard_encounter_change();

create table if not exists public.consultation_audio_consents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  professional_id uuid not null references public.profiles(id),
  consented_at timestamptz not null default now(),
  terms_version text not null,
  created_at timestamptz not null default now()
);

create index if not exists consultation_audio_consents_patient_idx
  on public.consultation_audio_consents(patient_id, consented_at desc);

alter table public.consultation_audio_consents enable row level security;
revoke all on public.consultation_audio_consents from anon, authenticated;
grant select, insert on public.consultation_audio_consents to authenticated;

create policy consultation_audio_consents_clinician_read
  on public.consultation_audio_consents for select to authenticated
  using ((select public.can_manage_dermatology_modules()));
create policy consultation_audio_consents_clinician_insert
  on public.consultation_audio_consents for insert to authenticated
  with check (
    (select public.can_manage_dermatology_modules())
    and professional_id = (select auth.uid())
  );
