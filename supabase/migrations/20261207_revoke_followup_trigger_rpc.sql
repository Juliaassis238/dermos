-- A função é invocada exclusivamente pelo trigger AFTER INSERT.
-- Evita exposição como RPC para anon/authenticated; não altera dados existentes.
revoke all on function public.create_procedure_followups() from public, anon, authenticated;
