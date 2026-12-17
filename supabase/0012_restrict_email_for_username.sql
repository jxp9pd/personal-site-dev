-- Apply only after every production username sign-in uses the shared-account function.
begin;
grant execute on function public.email_for_username(text) to service_role;
revoke execute on function public.email_for_username(text) from public, anon, authenticated;
commit;
