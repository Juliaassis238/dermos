-- CRUD clínico solicitado: ocultação auditável para dados removidos da tela,
-- sem apagar silenciosamente o histórico médico ou arquivos privados.

ALTER TABLE public.attachments
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.lesions
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.prescription_items
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.aesthetic_procedures
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.financial_entries
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.procedure_followups
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.dermatology_scores
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.inventory_vials
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS attachments_active_patient_idx
  ON public.attachments(patient_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS lesions_active_patient_idx
  ON public.lesions(patient_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS prescription_items_active_idx
  ON public.prescription_items(prescription_id, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS aesthetic_procedures_active_patient_idx
  ON public.aesthetic_procedures(patient_id, performed_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS dermatology_scores_active_patient_idx
  ON public.dermatology_scores(patient_id, recorded_at DESC) WHERE deleted_at IS NULL;

-- A linha da lesão é preservada para auditoria; somente autora/owner podem alterá-la.
GRANT UPDATE ON public.lesions TO authenticated;
DROP POLICY IF EXISTS lesions_update_clinician ON public.lesions;
CREATE POLICY lesions_update_clinician
  ON public.lesions FOR UPDATE TO authenticated
  USING (
    public.current_role() = 'owner'::public.app_role
    OR (public.current_role() = 'doctor'::public.app_role AND created_by = (SELECT auth.uid()))
  )
  WITH CHECK (
    public.current_role() = 'owner'::public.app_role
    OR (public.current_role() = 'doctor'::public.app_role AND created_by = (SELECT auth.uid()))
  );

-- O profissional pode alterar/ocultar os anexos que enviou; owner administra todos.
GRANT UPDATE ON public.attachments TO authenticated;
DROP POLICY IF EXISTS attachments_update_clinician ON public.attachments;
CREATE POLICY attachments_update_clinician
  ON public.attachments FOR UPDATE TO authenticated
  USING (
    public.current_role() = 'owner'::public.app_role
    OR (public.current_role() = 'doctor'::public.app_role AND uploaded_by = (SELECT auth.uid()))
  )
  WITH CHECK (
    public.current_role() = 'owner'::public.app_role
    OR (public.current_role() = 'doctor'::public.app_role AND uploaded_by = (SELECT auth.uid()))
  );

-- Prescrições ainda não assinadas podem ser editadas/canceladas pelo autor; owner pode administrar.
GRANT UPDATE ON public.prescriptions TO authenticated;
DROP POLICY IF EXISTS prescriptions_update_draft ON public.prescriptions;
CREATE POLICY prescriptions_update_draft
  ON public.prescriptions FOR UPDATE TO authenticated
  USING (
    status = 'draft'::public.encounter_status
    AND (
      public.current_role() = 'owner'::public.app_role
      OR (public.current_role() = 'doctor'::public.app_role AND professional_id = (SELECT auth.uid()))
    )
  )
  WITH CHECK (
    status IN ('draft'::public.encounter_status, 'cancelled'::public.encounter_status)
    AND (
      public.current_role() = 'owner'::public.app_role
      OR (public.current_role() = 'doctor'::public.app_role AND professional_id = (SELECT auth.uid()))
    )
  );

-- Não é permitido alterar autor/paciente de uma receita já criada nem editar receita cancelada.
CREATE OR REPLACE FUNCTION public.guard_prescription_draft_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'draft'::public.encounter_status THEN
      RAISE EXCEPTION 'Somente rascunhos de prescrição podem ser editados.';
    END IF;
    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.professional_id IS DISTINCT FROM OLD.professional_id THEN
      RAISE EXCEPTION 'Paciente e profissional de uma prescrição não podem ser alterados.';
    END IF;
    IF NEW.status NOT IN ('draft'::public.encounter_status, 'cancelled'::public.encounter_status) THEN
      RAISE EXCEPTION 'O rascunho só pode permanecer em edição ou ser cancelado.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_prescription_draft_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prescriptions_guard_draft_change ON public.prescriptions;
CREATE TRIGGER prescriptions_guard_draft_change
  BEFORE UPDATE ON public.prescriptions
  FOR EACH ROW EXECUTE FUNCTION public.guard_prescription_draft_change();

-- Uma assinatura existente não é sobrescrita. Sua retirada da lista ativa é registrada
-- como cancelamento, mantendo todos os campos clínicos e signed_at originais intactos.
CREATE OR REPLACE FUNCTION public.guard_encounter_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  parent_patient_id uuid;
  parent_status public.encounter_status;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'signed'::public.encounter_status THEN
      IF NEW.status <> 'cancelled'::public.encounter_status
         OR (to_jsonb(NEW) - ARRAY['status', 'updated_at'])
            IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'updated_at']) THEN
        RAISE EXCEPTION 'Evoluções assinadas são imutáveis. Registre correções como adendo; para retirar da lista ativa, cancele sem alterar o conteúdo.';
      END IF;
    ELSIF OLD.status = 'cancelled'::public.encounter_status THEN
      RAISE EXCEPTION 'Uma evolução cancelada não pode ser reaberta ou alterada.';
    ELSIF NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.professional_id IS DISTINCT FROM OLD.professional_id THEN
      RAISE EXCEPTION 'Paciente e profissional de uma evolução não podem ser alterados.';
    END IF;
  END IF;

  IF NEW.parent_encounter_id IS NOT NULL THEN
    SELECT patient_id, status INTO parent_patient_id, parent_status
    FROM public.encounters WHERE id = NEW.parent_encounter_id;
    IF parent_patient_id IS NULL OR parent_patient_id <> NEW.patient_id THEN
      RAISE EXCEPTION 'O adendo deve pertencer ao mesmo paciente da evolução relacionada.';
    END IF;
    IF parent_status <> 'signed'::public.encounter_status THEN
      RAISE EXCEPTION 'Um adendo só pode ser vinculado a uma evolução assinada.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_encounter_change() FROM PUBLIC, anon, authenticated;

-- Salva a receita e todos os itens em uma única transação. Se um item falhar,
-- o cabeçalho e os demais itens também são revertidos.
CREATE OR REPLACE FUNCTION public.save_prescription_draft(
  p_prescription_id uuid,
  p_patient_id uuid,
  p_prescription_type text,
  p_patient_address text,
  p_patient_document text,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role := public.current_role();
  v_professional_id uuid;
  v_status public.encounter_status;
  v_prescription_id uuid := p_prescription_id;
BEGIN
  IF v_user_id IS NULL OR v_role NOT IN ('owner'::public.app_role, 'doctor'::public.app_role) THEN
    RAISE EXCEPTION 'Somente a doutora pode salvar ou editar prescrições.';
  END IF;
  IF p_prescription_type NOT IN ('simple', 'special_control') THEN
    RAISE EXCEPTION 'Tipo de receituário inválido.';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'Informe de 1 a 100 medicamentos.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) AS item
    WHERE coalesce(btrim(item->>'medication'), '') = ''
       OR coalesce(btrim(item->>'dosage'), '') = ''
  ) THEN
    RAISE EXCEPTION 'Cada medicamento precisa de nome e posologia.';
  END IF;
  IF p_prescription_type = 'special_control' AND (
    coalesce(btrim(p_patient_address), '') = ''
    OR coalesce(btrim(p_patient_document), '') = ''
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) AS item
      WHERE coalesce(btrim(item->>'concentration'), '') = ''
         OR coalesce(btrim(item->>'pharmaceutical_form'), '') = ''
         OR coalesce(btrim(item->>'quantity'), '') = ''
    )
  ) THEN
    RAISE EXCEPTION 'A RCE exige endereço, CPF/passaporte, concentração, forma farmacêutica e quantidade.';
  END IF;

  IF v_prescription_id IS NULL THEN
    INSERT INTO public.prescriptions (
      patient_id, professional_id, status, prescription_type, is_controlled,
      patient_address_snapshot, patient_document_snapshot
    ) VALUES (
      p_patient_id, v_user_id, 'draft'::public.encounter_status,
      p_prescription_type, p_prescription_type = 'special_control',
      CASE WHEN p_prescription_type = 'special_control' THEN btrim(p_patient_address) ELSE NULL END,
      CASE WHEN p_prescription_type = 'special_control' THEN btrim(p_patient_document) ELSE NULL END
    ) RETURNING id INTO v_prescription_id;
  ELSE
    SELECT professional_id, status INTO v_professional_id, v_status
    FROM public.prescriptions WHERE id = v_prescription_id FOR UPDATE;
    IF NOT FOUND OR v_status <> 'draft'::public.encounter_status THEN
      RAISE EXCEPTION 'A prescrição não existe ou não está em rascunho editável.';
    END IF;
    IF v_role <> 'owner'::public.app_role AND v_professional_id <> v_user_id THEN
      RAISE EXCEPTION 'Só a autora pode editar este rascunho.';
    END IF;
    IF p_patient_id IS DISTINCT FROM (SELECT patient_id FROM public.prescriptions WHERE id = v_prescription_id) THEN
      RAISE EXCEPTION 'Não é permitido transferir uma prescrição para outro paciente.';
    END IF;
    UPDATE public.prescriptions SET
      prescription_type = p_prescription_type,
      is_controlled = p_prescription_type = 'special_control',
      patient_address_snapshot = CASE WHEN p_prescription_type = 'special_control' THEN btrim(p_patient_address) ELSE NULL END,
      patient_document_snapshot = CASE WHEN p_prescription_type = 'special_control' THEN btrim(p_patient_document) ELSE NULL END,
      updated_at = now()
    WHERE id = v_prescription_id;
    UPDATE public.prescription_items
    SET deleted_at = now(), deleted_by = v_user_id
    WHERE prescription_id = v_prescription_id AND deleted_at IS NULL;
  END IF;

  INSERT INTO public.prescription_items (
    prescription_id, medication, concentration, pharmaceutical_form,
    quantity, dosage, duration, instructions, sort_order
  )
  SELECT
    v_prescription_id,
    btrim(item->>'medication'),
    nullif(btrim(item->>'concentration'), ''),
    nullif(btrim(item->>'pharmaceutical_form'), ''),
    nullif(btrim(item->>'quantity'), ''),
    btrim(item->>'dosage'),
    nullif(btrim(item->>'duration'), ''),
    nullif(btrim(item->>'instructions'), ''),
    ordinal::integer - 1
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS rows(item, ordinal);

  RETURN v_prescription_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_prescription_draft(uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_prescription_draft(uuid, uuid, text, text, text, jsonb) TO authenticated;

-- Auditoria registra ator, tabela e nomes de campos alterados, nunca os valores clínicos.
CREATE OR REPLACE FUNCTION public.audit_patient_record_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new jsonb;
  v_old jsonb := '{}'::jsonb;
  v_changed jsonb := '[]'::jsonb;
  v_id uuid;
  v_action text;
BEGIN
  v_new := to_jsonb(NEW);
  v_id := (v_new->>'id')::uuid;
  IF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    SELECT coalesce(jsonb_agg(key), '[]'::jsonb) INTO v_changed
    FROM jsonb_each(v_new) AS fields(key, value)
    WHERE v_old->key IS DISTINCT FROM value AND key <> 'updated_at';
    IF v_changed = '[]'::jsonb THEN RETURN NEW; END IF;
  ELSE
    v_changed := '[]'::jsonb;
  END IF;

  v_action := CASE
    WHEN TG_OP = 'INSERT' THEN 'patient_record.created'
    WHEN (v_new->>'deleted_at') IS DISTINCT FROM (v_old->>'deleted_at') AND v_new->>'deleted_at' IS NOT NULL THEN 'patient_record.hidden'
    WHEN (v_new->>'status') = 'cancelled' AND (v_old->>'status') IS DISTINCT FROM 'cancelled' THEN 'patient_record.cancelled'
    ELSE 'patient_record.updated'
  END;

  INSERT INTO public.audit_logs(actor_id, action, resource_type, resource_id, metadata)
  VALUES (
    auth.uid(), v_action, TG_TABLE_NAME, v_id,
    jsonb_build_object('changed_fields', v_changed)
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_patient_record_change() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'patients', 'appointments', 'attachments', 'encounters', 'lesions',
    'prescriptions', 'prescription_items', 'aesthetic_procedures', 'financial_entries',
    'procedure_followups', 'dermatology_scores', 'inventory_vials'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_patient_record_change ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER audit_patient_record_change AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_patient_record_change()',
      t
    );
  END LOOP;
END;
$$;
