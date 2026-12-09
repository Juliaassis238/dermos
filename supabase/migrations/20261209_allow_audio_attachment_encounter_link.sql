grant update on table public.attachments to authenticated;

create policy attachments_update on public.attachments
for update to authenticated
using ((select public.current_role()) in ('owner'::public.app_role, 'doctor'::public.app_role))
with check ((select public.current_role()) in ('owner'::public.app_role, 'doctor'::public.app_role));
