ALTER TABLE public.prescriptions
  ADD COLUMN IF NOT EXISTS patient_address_snapshot text,
  ADD COLUMN IF NOT EXISTS patient_document_snapshot text;

ALTER TABLE public.prescription_items
  ADD COLUMN IF NOT EXISTS quantity text;

COMMENT ON COLUMN public.prescriptions.patient_address_snapshot IS
  'Snapshot do endereço completo do paciente informado para o receituário de controle especial.';
COMMENT ON COLUMN public.prescriptions.patient_document_snapshot IS
  'Snapshot do CPF ou passaporte informado para o receituário de controle especial.';
COMMENT ON COLUMN public.prescription_items.quantity IS
  'Quantidade prescrita desta apresentação do medicamento.';
