-- OPTIONAL: run /api/cron every minute from Supabase (free), so delay steps
-- and webhook retries happen quickly. Vercel's free cron only runs once a day.
-- 1. Database → Extensions: enable "pg_cron" and "pg_net".
-- 2. Replace the URL and the secret (same value as CRON_SECRET in Vercel), then run:

select cron.schedule(
  'ig-dm-automation-tick',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://YOUR-APP.vercel.app/api/cron',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET')
  );
  $$
);

-- The timer writes a line each minute. This removes lines older than 7 days, so they don't fill up the database.
select cron.schedule(
  'ig-dm-automation-cleanup',
  '0 4 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '7 days' $$
);

-- To stop it: select cron.unschedule('ig-dm-automation-tick');
