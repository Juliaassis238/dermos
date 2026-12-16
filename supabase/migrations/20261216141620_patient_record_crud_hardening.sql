-- Endurece o CRUD clínico: autoria de anexos, exclusão auditável e consistência de dependentes.

-- A policy antiga era permissiva por OR e anulava a restrição de autoria abaixo.
DROP POLICY IF EXISTS attachments_update ON public.attachments;
DROP POLICY IF EXISTS attachments_delete ON public.attachments;
REVOKE DELETE ON TABLE public.attachments FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS attachments_update_clinician ON public.attachments;
CREATE POLICY attachments_update_clinician
  ON public.attachments FOR UPDATE TO authenticated
  USING (
    public.current_role() = 'owner'::public.app_role
    OR (
      public.current_role() = 'doctor'::public.app_role
      AND uploaded_by = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.current_role() = 'owner'::public.app_role
    OR (
      public.current_role() = 'doctor'::public.app_role
      AND uploaded_by = (SELECT auth.uid())
    )
  );

-- Autores podem editar metadados, não transferir anexos para outro paciente,
-- trocar o objeto físico nem reabrir um registro já ocultado.
CREATE OR REPLACE FUNCTION public.guard_attachment_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Um anexo ocultado não pode ser alterado ou reaberto.';
  END IF;
  IF OLD.patient_id IS DISTINCT FROM NEW.patient_id
     OR OLD.uploaded_by IS DISTINCT FROM NEW.uploaded_by
     OR OLD.storage_path IS DISTINCT FROM NEW.storage_path
     OR OLD.kind IS DISTINCT FROM NEW.kind THEN
    RAISE EXCEPTION 'Paciente, autora, arquivo e categoria do anexo são imutáveis.';
  END IF;
  IF OLD.encounter_id IS NOT NULL
     AND NEW.encounter_id IS DISTINCT FROM OLD.encounter_id THEN
    RAISE EXCEPTION 'O anexo não pode ser transferido para outra evolução.';
  END IF;
  IF NEW.encounter_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.encounters e
    WHERE e.id = NEW.encounter_id
      AND e.patient_id = NEW.patient_id
  ) THEN
    RAISE EXCEPTION 'O anexo e a evolução devem pertencer ao mesmo paciente.';
  END IF;
  IF NEW.deleted_at IS NOT NULL AND NEW.deleted_by IS NULL THEN
    RAISE EXCEPTION 'Informe quem ocultou o anexo.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_attachment_identity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS attachments_guard_identity ON public.attachments;
CREATE TRIGGER attachments_guard_identity
  BEFORE UPDATE ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION public.guard_attachment_identity();

-- Owner pode excluir arquivos privados de qualquer autora; a doutora continua
-- limitada aos objetos sob sua própria pasta no bucket clínico.
DROP POLICY IF EXISTS clinical_files_delete ON storage.objects;
CREATE POLICY clinical_files_delete
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'clinical-files'
    AND (
      public.current_role() = 'owner'::public.app_role
      OR (
        public.current_role() = 'doctor'::public.app_role
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      )
    )
  );

-- Perfil inexistente/inativo retorna current_role() = NULL; rejeitar NULL explicitamente
-- evita que a lógica tri-valuada de SQL permita acesso ao RPC SECURITY DEFINER.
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
  IF v_user_id IS NULL OR v_role IS NULL
     OR v_role NOT IN ('owner'::public.app_role, 'doctor'::public.app_role) THEN
    RAISE EXCEPTION 'Somente a doutora pode salvar ou editar prescrições.';
  END IF;
  IF p_patient_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.patients WHERE id = p_patient_id AND active = true
  ) THEN
    RAISE EXCEPTION 'Selecione um paciente ativo.';
  END IF;
  IF p_prescription_type IS NULL
     OR p_prescription_type NOT IN ('simple', 'special_control') THEN
    RAISE EXCEPTION 'Tipo de receituário inválido.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 100 THEN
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
    IF p_patient_id IS DISTINCT FROM (
      SELECT patient_id FROM public.prescriptions WHERE id = v_prescription_id
    ) THEN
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

-- Ao ocultar um procedimento, seus retornos não permanecem na lista ativa.
CREATE OR REPLACE FUNCTION public.hide_procedure_followups_on_parent_hide()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    UPDATE public.procedure_followups
    SET deleted_at = NEW.deleted_at,
        deleted_by = NEW.deleted_by,
        updated_at = now()
    WHERE procedure_id = NEW.id AND deleted_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.hide_procedure_followups_on_parent_hide() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS aesthetic_procedure_hide_followups ON public.aesthetic_procedures;
CREATE TRIGGER aesthetic_procedure_hide_followups
  AFTER UPDATE OF deleted_at ON public.aesthetic_procedures
  FOR EACH ROW EXECUTE FUNCTION public.hide_procedure_followups_on_parent_hide();
