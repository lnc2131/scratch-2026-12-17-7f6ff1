-- Every minute, ask the send-reminders function to send what is due.
-- The function URL and secret live in Vault so each install sets its own:
--   select vault.create_secret('https://<project>.supabase.co/functions/v1', 'functions_url');
--   select vault.create_secret('<same value as CRON_SECRET>', 'cron_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.dispatch_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select decrypted_secret from vault.decrypted_secrets where name = 'functions_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret');
begin
  if base is null or secret is null then return; end if;
  if not exists (select 1 from public.reminders where not sent and remind_at <= now()) then return; end if;
  perform net.http_post(
    url := base || '/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end $$;

revoke execute on function public.dispatch_reminders() from public, anon, authenticated;

select cron.schedule('send-reminders', '* * * * *', 'select public.dispatch_reminders()');
