-- ####### core schema: notes, tags, lists, reminders, senders.
-- Every table is private to its owner through Row Level Security.
-- The browser talks to these tables directly, so RLS is the security boundary.
-- Shapes follow docs/spec/behavior-spec.md §1 and §2.1.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- Random URL-safe token (used for the personal capture link).
create or replace function public.random_token(n_bytes int default 24)
returns text language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(n_bytes), 'base64'), '+/=', '-_')
$$;

-- ---------------------------------------------------------------- profiles
create table public.users_profile (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  first_name text,
  last_name text,
  phone text unique,                         -- primary texting phone, E.164
  phone_verified boolean not null default false,
  phone_verified_at timestamptz,
  timezone text,                             -- IANA zone; the dashboard fills it from the browser
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  ui_theme text not null default 'default' check (ui_theme in ('default', 'ink')),
  ink_shade text not null default 'light' check (ink_shade in ('light', 'dark')),
  ink_tag_style text,                        -- '#rrggbb' or 'multi'
  dashboard_font text not null default 'courier' check (dashboard_font in ('courier', 'modern', 'classic')),
  note_text_scale int not null default 100 check (note_text_scale in (90, 100, 115, 130, 150, 175)),
  tag_order text not null default 'created' check (tag_order in ('created', 'alphabetical', 'custom')),
  default_view_mode text not null default 'list'
    check (default_view_mode in ('list', 'board', 'calendar', 'flex', 'swipe')),
  show_date_sections boolean not null default true,
  compact_view boolean not null default false,
  sort_oldest boolean not null default false,
  hide_tag_bar boolean not null default false,
  hide_search_bar boolean not null default false,
  list_item_behavior text not null default 'cross_off' check (list_item_behavior in ('cross_off', 'delete')),
  reminder_after_send text not null default 'cross_off' check (reminder_after_send in ('cross_off', 'delete')),
  strip_tag_text boolean not null default false, -- display only: hide #tag tokens on cards
  show_weekday boolean not null default false,
  time_format text not null default '12h' check (time_format in ('12h', '24h')),
  push_reminders boolean not null default false,
  enable_2fa boolean not null default false,
  reply_on_save boolean not null default false, -- text back "Saved" after every note
  capture_token text not null unique default public.random_token(),
  role text not null default 'owner' check (role in ('owner', 'member')),
  onboarding_completed_at timestamptz,
  onboarding_exit_step text,
  app_first_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Extra phones and emails that may send into the same account.
create table public.additional_phones (
  id uuid primary key default gen_random_uuid(),
  account_user_id uuid not null references auth.users (id) on delete cascade,
  phone text not null unique,
  name text,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.additional_emails (
  id uuid primary key default gen_random_uuid(),
  account_user_id uuid not null references auth.users (id) on delete cascade,
  email text not null unique,
  name text,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- tags
-- name is the normalized form (behavior-spec §4.1): NFC, uppercase, only letters, marks,
-- numbers, '_' and '-'. The check counts characters, not bytes, and uses the database's
-- ICU locale, so non-Latin names (ÜBER, 日本, नमस्ते) are accepted.
create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (
    char_length(name) between 1 and 20
    and name = upper(name)
    and name is nfc normalized
    and translate(name, '-_', '') !~ '[[:space:][:cntrl:][:punct:]\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]'
  ),
  color text not null default 'sky' check (color in (
    'sky', 'green', 'amber', 'red', 'rose', 'teal', 'orange', 'cyan', 'lime', 'fuchsia',
    'slate', 'rose2', 'peach', 'white', 'lime2', 'lavender'
  )),
  keywords text[] not null default '{}',     -- trigger words for auto-tagging (§4.2)
  parent_tag_id uuid references public.tags (id) on delete set null,
  position double precision,                 -- custom order, spaced by 1024
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
create index tags_parent_idx on public.tags (parent_tag_id) where parent_tag_id is not null;

-- ---------------------------------------------------------------- notes
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null default '',
  title text,
  content_type text not null default 'note' check (content_type in ('note', 'todo')),
  -- [{ "id": "...", "text": "Eggs", "checked": false, "indent": 1 }]
  todo_items jsonb check (todo_items is null or jsonb_typeof(todo_items) = 'array'),
  sms_keywords text[] not null default '{}', -- list keywords: a text starting with one appends here
  media_url text,                            -- storage path in bucket message-media: <uid>/<file>
  media_urls text[],                         -- attachments 2..10, same path form
  media_content_type text,
  -- The next three are set by the messages_derive trigger from body; clients never send them.
  contains_url boolean not null default false,
  extracted_url text,
  extracted_urls text[],
  link_previews jsonb,                       -- { "<url>": { url, title, description, image, favicon, site_name, embed?, hidden? } }
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done boolean not null default false,
  pinned boolean not null default false,
  pinned_at timestamptz,
  archived boolean not null default false,
  archived_at timestamptz,
  source text check (source in (
    'app', 'sms', 'whatsapp', 'email', 'voice', 'extension', 'share_sheet', 'import',
    'shared', 'ai', 'ai-memory', 'api', 'telegram'
  )),
  sender text,                               -- phone or email it came from
  sender_name text,
  email_subject text,
  email_from text,
  email_raw_body text,
  external_id text,                          -- provider message id, for de-duplication
  fts tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(body, '') || ' ' || coalesce(email_subject, ''))
    || coalesce(
      jsonb_to_tsvector('simple', jsonb_path_query_array(todo_items, '$[*].text'), '["string"]'),
      ''::tsvector
    )
  ) stored,
  unique (user_id, external_id)
);

create index messages_feed_idx on public.messages (user_id, archived, pinned desc, sent_at desc);
create index messages_pinned_idx on public.messages (user_id, pinned, pinned_at desc) where pinned;
create index messages_archived_idx on public.messages (user_id, archived_at desc) where archived;
create index messages_fts_idx on public.messages using gin (fts);
create index messages_body_trgm_idx on public.messages using gin (body extensions.gin_trgm_ops);

create table public.message_tags (
  message_id uuid not null references public.messages (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  primary key (message_id, tag_id)
);
create index message_tags_tag_idx on public.message_tags (tag_id);

-- ---------------------------------------------------------------- reminders
-- A repeating reminder is one reminder_rules row plus exactly one unsent reminders row
-- holding the next occurrence (behavior-spec §1.4, §1.5).
create table public.reminder_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null,
  freq text not null check (freq in ('daily', 'weekly', 'monthly', 'yearly')),
  interval int not null default 1 check (interval between 1 and 52),
  by_weekday int[] check (by_weekday <@ array[0, 1, 2, 3, 4, 5, 6]), -- 0 = Sunday
  by_month_day int check (by_month_day between 1 and 31),
  nth int check (nth between 1 and 5 or nth = -1),                    -- -1 = last
  by_month int check (by_month between 0 and 11),                     -- 0 = January
  by_year_day int check (by_year_day between 1 and 366),
  hour int not null default 9 check (hour between 0 and 23),
  minute int not null default 0 check (minute between 0 and 59),
  starts_at timestamptz default now(),
  ends_at timestamptz,
  max_count int check (max_count > 0),
  sent_count int not null default 0,
  summary text not null,                     -- "Every Monday at 8:00 AM"
  timezone text not null,
  target_phone text,
  message_id uuid references public.messages (id) on delete cascade,
  send_list boolean not null default false,
  active boolean not null default true,
  channel text not null default 'sms' check (channel in ('sms', 'whatsapp')),
  created_at timestamptz not null default now()
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null,
  remind_at timestamptz not null,
  sent boolean not null default false,
  sent_at timestamptz,
  rule_id uuid references public.reminder_rules (id) on delete set null,
  message_id uuid references public.messages (id) on delete cascade, -- set when it texts a list
  send_list boolean not null default false,
  channel text not null default 'sms' check (channel in ('sms', 'whatsapp')),
  created_at timestamptz not null default now()
);
create index reminders_due_idx on public.reminders (remind_at) where not sent;
create index reminders_rule_idx on public.reminders (rule_id) where rule_id is not null;
create index reminders_user_idx on public.reminders (user_id, remind_at);

create table public.reminder_tags (
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  primary key (reminder_id, tag_id)
);

-- ---------------------------------------------------------------- dashboard layout
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  tag_ids uuid[] not null default '{}',
  mode text not null default 'any' check (mode in ('any', 'all')),
  system_filter text check (system_filter in ('reminders', 'lists', 'archived', 'videos', 'untagged')),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table public.card_layouts (
  user_id uuid not null references auth.users (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  tag_context text not null default 'all',   -- 'all' = the main feed, else a tag id
  column_index int not null default 0,
  sort_key double precision not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, message_id, tag_context)
);

-- ---------------------------------------------------------------- server-only tables
-- No RLS policies: only Edge Functions (service role) read or write these.
create table public.outbound_messages (
  id uuid primary key default gen_random_uuid(),
  to_address text not null,
  channel text not null default 'sms',
  body text not null,
  provider text not null default 'log',      -- 'log' (dev phone) or 'twilio'
  provider_id text,
  status text not null default 'queued',
  error text,
  created_at timestamptz not null default now()
);
create index outbound_messages_to_idx on public.outbound_messages (to_address, created_at desc);

create table public.inbound_log (
  id uuid primary key default gen_random_uuid(),
  from_address text not null,
  channel text not null,
  body text,
  matched_user_id uuid,
  result text,
  created_at timestamptz not null default now()
);

create table public.verification_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('phone', 'email', 'login')),
  target text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- triggers
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create trigger messages_touch before update on public.messages
  for each row execute function public.touch_updated_at();
create trigger users_profile_touch before update on public.users_profile
  for each row execute function public.touch_updated_at();

-- Every http(s) URL in a text, in order, without duplicates or trailing punctuation.
-- Same rule as extractUrls() in supabase/functions/_shared/textrules.ts (behavior-spec §4.6).
create or replace function public.message_urls(p_body text) returns text[]
language sql immutable set search_path = '' as $$
  select array_agg(u order by pos)
  from (
    select u, min(pos) as pos
    from (
      select regexp_replace(m[1], '[.,;:!?)\]}''"’”»]+$', '') as u, pos
      from regexp_matches(coalesce(p_body, ''), '(https?://[^[:space:]<>"]+)', 'gi') with ordinality as t (m, pos)
    ) found
    where u ~* '^https?://[^/]'
    group by u
  ) uniq
$$;

-- URL fields always follow the body, whatever the client sends.
create or replace function public.messages_derive() returns trigger
language plpgsql set search_path = '' as $$
declare
  urls text[] := public.message_urls(new.body);
begin
  new.extracted_urls := urls;
  new.extracted_url := urls[1];
  new.contains_url := urls is not null;
  return new;
end $$;

create trigger messages_derive before insert or update on public.messages
  for each row execute function public.messages_derive();

-- A profile row for every new sign-up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users_profile (id, email, first_name, last_name)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'last_name'
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Signed-in users edit their own settings, but never the server-owned columns:
-- phone fields change only through phone-verify, the capture token only through
-- rotate_capture_token(), and role only on the server. Edge Functions use the
-- service role and security-definer functions run as their owner, so both pass.
create or replace function public.guard_profile_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.phone := null;
      new.phone_verified := false;
      new.phone_verified_at := null;
      new.email := auth.jwt() ->> 'email';
      new.role := 'owner';
      new.capture_token := public.random_token();
    else
      new.id := old.id;
      new.email := old.email;
      new.phone := old.phone;
      new.phone_verified := old.phone_verified;
      new.phone_verified_at := old.phone_verified_at;
      new.role := old.role;
      new.capture_token := old.capture_token;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;

create trigger users_profile_guard before insert or update on public.users_profile
  for each row execute function public.guard_profile_write();

create or replace function public.guard_sender_update() returns trigger
language plpgsql as $$
begin
  if coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'role'), '') = 'authenticated' then
    if tg_op = 'INSERT' then
      new.verified := false;
    else
      new.verified := old.verified;
      if tg_table_name = 'additional_phones' then new.phone := old.phone; else new.email := old.email; end if;
    end if;
  end if;
  return new;
end $$;

create trigger additional_phones_guard before insert or update on public.additional_phones
  for each row execute function public.guard_sender_update();
create trigger additional_emails_guard before insert or update on public.additional_emails
  for each row execute function public.guard_sender_update();

-- New personal capture link; the old one stops working at once.
create or replace function public.rotate_capture_token() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  token text;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  update public.users_profile
    set capture_token = public.random_token()
    where id = auth.uid()
    returning capture_token into token;
  return token;
end $$;

revoke execute on function public.rotate_capture_token() from public, anon;
grant execute on function public.rotate_capture_token() to authenticated;

-- ---------------------------------------------------------------- row level security
alter table public.users_profile enable row level security;
alter table public.additional_phones enable row level security;
alter table public.additional_emails enable row level security;
alter table public.tags enable row level security;
alter table public.messages enable row level security;
alter table public.message_tags enable row level security;
alter table public.reminder_rules enable row level security;
alter table public.reminders enable row level security;
alter table public.reminder_tags enable row level security;
alter table public.saved_views enable row level security;
alter table public.card_layouts enable row level security;
alter table public.outbound_messages enable row level security;
alter table public.inbound_log enable row level security;
alter table public.verification_codes enable row level security;

create policy "own profile" on public.users_profile
  for all to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "own phones" on public.additional_phones
  for all to authenticated
  using (account_user_id = (select auth.uid())) with check (account_user_id = (select auth.uid()));
create policy "own emails" on public.additional_emails
  for all to authenticated
  using (account_user_id = (select auth.uid())) with check (account_user_id = (select auth.uid()));

create policy "own tags" on public.tags
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own messages" on public.messages
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own reminder rules" on public.reminder_rules
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own reminders" on public.reminders
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own saved views" on public.saved_views
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own card layouts" on public.card_layouts
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Join tables: both sides must belong to the caller.
create policy "own message tags" on public.message_tags
  for all to authenticated
  using (
    exists (select 1 from public.messages m where m.id = message_id and m.user_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.messages m where m.id = message_id and m.user_id = (select auth.uid()))
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = (select auth.uid()))
  );

create policy "own reminder tags" on public.reminder_tags
  for all to authenticated
  using (
    exists (select 1 from public.reminders r where r.id = reminder_id and r.user_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.reminders r where r.id = reminder_id and r.user_id = (select auth.uid()))
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------- search
-- behavior-spec §2.1. p_from and p_to are inclusive row offsets (0 and 24 = the first 25 rows).
-- Matches title, body, email subject and list item texts (full text, then substring), plus
-- notes carrying the tag when the query is "#name". Runs as the caller, so RLS applies;
-- p_user_id is accepted for client compatibility and ignored.
create or replace function public.search_messages(
  p_query text,
  p_from int default 0,
  p_to int default 24,
  p_ascending boolean default false,
  p_archived boolean default false,
  p_user_id uuid default null
)
returns setof public.messages
language sql stable security invoker set search_path = '' as $$
  with q as (
    select
      trim(coalesce(p_query, '')) as raw,
      websearch_to_tsquery('simple', trim(coalesce(p_query, ''))) as tsq,
      '%' || replace(replace(replace(trim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
      case when trim(coalesce(p_query, '')) ~ '^#[^[:space:]#]+$' then
        upper(normalize(regexp_replace(
          normalize(substr(trim(p_query), 2), nfc),
          '[[:space:][:cntrl:]\x21-\x2c\x2e\x2f\x3a-\x40\x5b-\x5e\x60\x7b-\x7e]', '', 'g'
        ), nfc))
      end as tag_name
  )
  select m.*
  from public.messages m, q
  where m.user_id = (select auth.uid())
    and m.archived = coalesce(p_archived, false)
    and q.raw <> ''
    and (
      m.fts @@ q.tsq
      or m.body ilike q.pat
      or m.title ilike q.pat
      or m.email_subject ilike q.pat
      or exists (
        select 1 from jsonb_array_elements(coalesce(m.todo_items, '[]'::jsonb)) item
        where item ->> 'text' ilike q.pat
      )
      or (q.tag_name is not null and exists (
        select 1 from public.message_tags mt join public.tags t on t.id = mt.tag_id
        where mt.message_id = m.id and t.name = q.tag_name
      ))
    )
  order by
    case when p_ascending then m.sent_at end asc,
    case when p_ascending then m.id end asc,
    case when not p_ascending then m.sent_at end desc,
    case when not p_ascending then m.id end desc
  offset greatest(coalesce(p_from, 0), 0)
  limit greatest(coalesce(p_to, 24) - greatest(coalesce(p_from, 0), 0) + 1, 0)
$$;

-- ---------------------------------------------------------------- storage
-- Private bucket: the dashboard signs URLs for paths stored in messages.media_url(s).
insert into storage.buckets (id, name, public)
values ('message-media', 'message-media', false)
on conflict (id) do nothing;

-- Files live under <user_id>/...
create policy "own media read" on storage.objects for select to authenticated
  using (bucket_id = 'message-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own media write" on storage.objects for insert to authenticated
  with check (bucket_id = 'message-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'message-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- realtime
-- Full row images so UPDATE and DELETE events carry every column to the dashboard.
alter table public.messages replica identity full;
alter table public.reminders replica identity full;
alter publication supabase_realtime add table public.messages, public.reminders, public.tags;
