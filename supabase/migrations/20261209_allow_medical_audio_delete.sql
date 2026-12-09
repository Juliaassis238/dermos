grant delete on table public.attachments to authenticated;

create policy attachments_delete on public.attachments
for delete to authenticated
using ((select public.current_role()) in ('owner'::public.app_role, 'doctor'::public.app_role));

create policy clinical_files_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'clinical-files'
  and (select public.current_role()) in ('owner'::public.app_role, 'doctor'::public.app_role)
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
