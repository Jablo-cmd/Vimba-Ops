-- Daily compliance expiry notifications. Uses pg_cron when the extension is available (Supabase: enable it in Database > Extensions).
-- Where it is not available this migration does nothing and the manual "Send expiry alerts" button remains the trigger.
-- The job runs as the database owner with no JWT claims, which private.is_trusted_caller() accepts.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'vimba_compliance_expiry_alerts';
    perform cron.schedule('vimba_compliance_expiry_alerts', '15 4 * * *', $job$select public.compliance_generate_expiry_notifications()$job$);
  else
    raise notice 'pg_cron not available: expiry alerts must be triggered manually or by an external scheduler';
  end if;
end $$;
