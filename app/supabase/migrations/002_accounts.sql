-- More than one Instagram account in one app. Only adds things: the version that is still online keeps working.
--
-- Everything that is there now belongs to account 1. Its settings stay in the table "settings"; every other account has its own row
-- in "account_settings". The app adds the account to every request in one place (src/lib/account-scope.ts).

create sequence if not exists account_settings_id_seq as int start with 2;
create table if not exists account_settings (
  id int primary key default nextval('account_settings_id_seq') check (id > 1),
  ig_user_id text unique,
  ig_username text,
  access_token text,
  token_expires_at timestamptz,
  email_from text,
  email_reply_to text,
  brand_name text default 'My Business',
  newsletter_frequency text default 'monthly',
  retention_days int default 730,
  global_pause boolean default false,
  default_reply text,
  updated_at timestamptz default now(),
  removed_at timestamptz               -- the owner took this account out of the app; the row stays, without its settings
);
alter table settings add column if not exists removed_at timestamptz;
alter table account_settings enable row level security;
revoke all on account_settings from public, anon, authenticated;
revoke all on sequence account_settings_id_seq from public, anon, authenticated;
grant all on account_settings to service_role;
grant all on sequence account_settings_id_seq to service_role;

alter table automations add column if not exists account int not null default 1;
alter table contacts    add column if not exists account int not null default 1;
alter table runs        add column if not exists account int not null default 1;
alter table events      add column if not exists account int not null default 1;
alter table messages    add column if not exists account int not null default 1;
alter table newsletters add column if not exists account int not null default 1;
alter table email_log   add column if not exists account int not null default 1;

create index if not exists automations_account_idx on automations (account);
create index if not exists contacts_account_idx on contacts (account, last_interaction_at desc);
create index if not exists runs_account_idx on runs (account, status);
create index if not exists events_account_idx on events (account, type, created_at desc);

-- Deleting a person or a whole account looks for what belongs to it. Without these, it reads all events for every single row.
create index if not exists events_contact_idx on events (contact_id);
create index if not exists events_run_idx on events (run_id);
create index if not exists runs_automation_idx on runs (automation_id);
create index if not exists email_log_contact_idx on email_log (contact_id);
create index if not exists contacts_source_idx on contacts (source_automation_id);

-- The same view, with the account as its last column.
create or replace view automation_stats with (security_invoker = true) as
select
  a.id as automation_id,
  a.name,
  count(*) filter (where e.type = 'keyword_matched')      as triggered,
  count(*) filter (where e.type = 'dm_sent')              as dms_sent,
  count(*) filter (where e.type = 'opened')               as opened,
  count(*) filter (where e.type = 'follow_confirmed')     as follows_confirmed,
  count(*) filter (where e.type = 'email_collected')      as emails_collected,
  count(*) filter (where e.type = 'resource_delivered')   as delivered,
  count(*) filter (where e.type = 'link_clicked')         as link_clicks,
  count(*) filter (where e.type = 'newsletter_optin')     as newsletter_optins,
  a.account
from automations a
left join events e on e.automation_id = a.id
group by a.id, a.name, a.account;

-- The counts of one account. The app sends every request for stats_... here.
create or replace function account_stats_totals(for_account int, days int default 30)
returns table(type text, n bigint) language sql stable as $$
  select type, count(*) from events where account = for_account and created_at > now() - make_interval(days => days) group by type;
$$;

create or replace function account_stats_daily(for_account int, days int default 30)
returns table(day date, type text, n bigint) language sql stable as $$
  select (created_at at time zone 'utc')::date, type, count(*)
  from events where account = for_account and created_at > now() - make_interval(days => days)
  group by 1, 2 order by 1;
$$;

create or replace function account_stats_media(for_account int, days int default 3650)
returns table(media_id text, type text, n bigint) language sql stable as $$
  select media_id, type, count(*) from events
  where account = for_account and media_id is not null and created_at > now() - make_interval(days => days)
  group by 1, 2;
$$;

create or replace function account_stats_keywords(for_account int, days int default 30)
returns table(automation_id uuid, keyword text, n bigint) language sql stable as $$
  select automation_id, lower(coalesce(meta->>'text', '')), count(*) from events
  where account = for_account and type = 'keyword_matched' and created_at > now() - make_interval(days => days)
  group by 1, 2 order by 3 desc limit 200;
$$;

revoke execute on function account_stats_totals(int, int), account_stats_daily(int, int), account_stats_media(int, int), account_stats_keywords(int, int) from public, anon, authenticated;
grant execute on function account_stats_totals(int, int), account_stats_daily(int, int), account_stats_media(int, int), account_stats_keywords(int, int) to service_role;
revoke all on automation_stats from anon, authenticated;
grant select on automation_stats to service_role;

notify pgrst, 'reload schema';
