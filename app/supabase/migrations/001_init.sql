-- Instagram DM Automation – initial schema
-- Run this once in Supabase → SQL Editor (project region: EU, e.g. Frankfurt).
--
-- Security model: Row Level Security is ON for every table and there are NO
-- policies. That means the public (anon / publishable) key cannot read or write
-- anything. Only server code using the SECRET key (Next.js server, webhook,
-- MCP server) can access data, and the dashboard checks that the logged-in
-- user is the owner before it queries.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- settings
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  ig_user_id text,
  ig_username text,
  access_token text,
  token_expires_at timestamptz,
  email_from text,                     -- e.g. "Your Name <hello@yourdomain.com>"
  email_reply_to text,
  brand_name text default 'My Business',
  newsletter_frequency text default 'monthly',
  retention_days int default 730,      -- inactive contacts are deleted after this
  global_pause boolean default false,
  default_reply text,                  -- optional reply to DMs that match nothing
  updated_at timestamptz default now()
);
insert into settings (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------- automations
create table if not exists automations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default false,
  trigger_type text not null default 'comment'
    check (trigger_type in ('comment','dm_keyword','story_reply','ref_link')),
  keywords text[] not null default '{}',
  match_mode text not null default 'contains' check (match_mode in ('contains','exact','any')),
  media_id text,                        -- null = any post / reel
  media_permalink text,
  media_caption text,
  media_thumbnail text,
  public_reply_enabled boolean not null default true,
  public_replies text[] not null default '{}',
  steps jsonb not null default '[]'::jsonb,
  resource_title text,
  resource_url text,
  email_subject text,
  email_body text,
  cooldown_hours int not null default 24, -- don't restart the same flow for the same person within X hours
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ---------------------------------------------------------------- contacts
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  igsid text unique not null,           -- Instagram-scoped user id
  username text,
  name text,
  is_follower boolean,
  follower_checked_at timestamptz,
  email text,
  email_collected_at timestamptz,
  newsletter_status text not null default 'none'
    check (newsletter_status in ('none','pending','subscribed','unsubscribed')),
  newsletter_consent_at timestamptz,
  newsletter_consent_text text,
  newsletter_confirmed_at timestamptz,
  unsubscribe_token uuid not null default gen_random_uuid(),
  tags text[] not null default '{}',
  custom jsonb not null default '{}'::jsonb,
  source_automation_id uuid references automations(id) on delete set null,
  last_inbound_at timestamptz,          -- opens the 24h messaging window
  last_interaction_at timestamptz default now(),
  created_at timestamptz default now()
);
create index if not exists contacts_email_idx on contacts (lower(email));
create index if not exists contacts_newsletter_idx on contacts (newsletter_status);

-- ---------------------------------------------------------------- runs (a contact going through an automation)
create table if not exists runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid references automations(id) on delete cascade,
  contact_id uuid references contacts(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active','waiting','completed','failed','expired','cancelled')),
  step_index int not null default 0,
  waiting_for text,                     -- 'postback' | 'email' | 'text' | null
  resume_at timestamptz,                -- for delay steps
  comment_id text,
  media_id text,
  attempts int not null default 0,      -- retries on the current step
  data jsonb not null default '{}'::jsonb,
  error text,
  started_at timestamptz default now(),
  updated_at timestamptz default now(),
  completed_at timestamptz
);
create index if not exists runs_contact_status_idx on runs (contact_id, status);
create index if not exists runs_resume_idx on runs (resume_at) where resume_at is not null;

-- ---------------------------------------------------------------- analytics events
create table if not exists events (
  id bigserial primary key,
  type text not null,
  automation_id uuid references automations(id) on delete set null,
  contact_id uuid references contacts(id) on delete cascade,
  run_id uuid references runs(id) on delete set null,
  media_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);
create index if not exists events_type_time_idx on events (type, created_at desc);
create index if not exists events_automation_idx on events (automation_id, type);
create index if not exists events_media_idx on events (media_id, type);

-- ---------------------------------------------------------------- message log (live inbox)
create table if not exists messages (
  id bigserial primary key,
  contact_id uuid references contacts(id) on delete cascade,
  direction text not null check (direction in ('in','out')),
  text text,
  payload jsonb,
  mid text,
  created_at timestamptz default now()
);
create index if not exists messages_contact_idx on messages (contact_id, created_at desc);

-- ---------------------------------------------------------------- raw webhook queue
create table if not exists webhook_events (
  id bigserial primary key,
  payload jsonb not null,
  dedupe_key text unique,
  received_at timestamptz default now(),
  processed_at timestamptz,
  attempts int not null default 0,
  error text
);
create index if not exists webhook_unprocessed_idx on webhook_events (received_at) where processed_at is null;

-- ---------------------------------------------------------------- newsletters
create table if not exists newsletters (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  body text not null,
  status text not null default 'draft' check (status in ('draft','sending','sent','failed')),
  recipients int default 0,
  sent_at timestamptz,
  created_at timestamptz default now()
);

-- ---------------------------------------------------------------- email log
create table if not exists email_log (
  id bigserial primary key,
  contact_id uuid references contacts(id) on delete cascade,
  kind text not null,                   -- resource | newsletter_confirm | newsletter
  subject text,
  provider_id text,
  status text,
  created_at timestamptz default now()
);

-- ---------------------------------------------------------------- RLS: lock everything
alter table settings enable row level security;
alter table automations enable row level security;
alter table contacts enable row level security;
alter table runs enable row level security;
alter table events enable row level security;
alter table messages enable row level security;
alter table webhook_events enable row level security;
alter table newsletters enable row level security;
alter table email_log enable row level security;
-- (No policies on purpose: only the secret/service key can access data.)

-- ---------------------------------------------------------------- stats view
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
  count(*) filter (where e.type = 'newsletter_optin')     as newsletter_optins
from automations a
left join events e on e.automation_id = a.id
group by a.id, a.name;

-- ---------------------------------------------------------------- stats functions (aggregate in SQL, not in the browser)
create or replace function stats_totals(days int default 30)
returns table(type text, n bigint) language sql stable as $$
  select type, count(*) from events where created_at > now() - make_interval(days => days) group by type;
$$;

create or replace function stats_daily(days int default 30)
returns table(day date, type text, n bigint) language sql stable as $$
  select (created_at at time zone 'utc')::date, type, count(*)
  from events where created_at > now() - make_interval(days => days)
  group by 1, 2 order by 1;
$$;

create or replace function stats_media(days int default 3650)
returns table(media_id text, type text, n bigint) language sql stable as $$
  select media_id, type, count(*) from events
  where media_id is not null and created_at > now() - make_interval(days => days)
  group by 1, 2;
$$;

create or replace function stats_keywords(days int default 30)
returns table(automation_id uuid, keyword text, n bigint) language sql stable as $$
  select automation_id, lower(coalesce(meta->>'text', '')), count(*) from events
  where type = 'keyword_matched' and created_at > now() - make_interval(days => days)
  group by 1, 2 order by 3 desc limit 200;
$$;

revoke execute on function stats_totals(int), stats_daily(int), stats_media(int), stats_keywords(int) from public, anon, authenticated;
revoke all on automation_stats from anon, authenticated;

-- ---------------------------------------------------------------- explicit grants
-- Works whether or not "Grant API access to new tables automatically" was enabled:
-- only the server's secret key (service_role) gets access, never anon/authenticated.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function stats_totals(int), stats_daily(int), stats_media(int), stats_keywords(int) to service_role;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
