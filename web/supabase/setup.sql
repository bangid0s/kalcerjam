-- Kalcer Jam: full database setup for a NEW Supabase project.
-- Paste the whole file into Supabase dashboard -> SQL Editor -> Run. Run it once only.
-- It is the thirteen files in migrations/ in order, then the first super admin.
-- Generated from migrations/; edit those, not this file.

-- ===== migrations/20261113000000_kalcerjam_cms.sql =====
-- Kalcer Jam CMS: editable site content, spectator RSVPs, admin allowlist and media bucket.

-- Admins: only emails listed here can edit content (add yours after creating the auth user).
create table public.kj_admins (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.kj_admins enable row level security;

create or replace function public.is_kj_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.kj_admins a
    where a.email = lower(coalesce((select auth.jwt() ->> 'email'), ''))
  );
$$;
revoke all on function public.is_kj_admin() from public;
grant execute on function public.is_kj_admin() to anon, authenticated;

create policy "admins read admin list" on public.kj_admins
  for select to authenticated using ((select public.is_kj_admin()));

-- Content: one row per section key (settings, home, rules, ...). value is merged over the
-- defaults in web/src/lib/content.ts, so rows only need to exist for edited sections.
create table public.kj_content (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.kj_content enable row level security;

create policy "content is public" on public.kj_content
  for select to anon, authenticated using (true);
create policy "admins insert content" on public.kj_content
  for insert to authenticated with check ((select public.is_kj_admin()));
create policy "admins update content" on public.kj_content
  for update to authenticated using ((select public.is_kj_admin())) with check ((select public.is_kj_admin()));
create policy "admins delete content" on public.kj_content
  for delete to authenticated using ((select public.is_kj_admin()));

create or replace function public.kj_touch_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.jwt() ->> 'email');
  return new;
end;
$$;
create trigger kj_content_touch before insert or update on public.kj_content
  for each row execute function public.kj_touch_content();

-- Spectator RSVPs: anyone can submit, only admins can read or delete.
create table public.kj_rsvp (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254 and email like '%@%'),
  city text not null check (char_length(city) between 1 and 120),
  party int not null default 1 check (party between 1 and 10),
  news boolean not null default false,
  lang text not null default 'en' check (lang in ('en', 'id')),
  created_at timestamptz not null default now()
);
alter table public.kj_rsvp enable row level security;

create policy "anyone can rsvp" on public.kj_rsvp
  for insert to anon, authenticated with check (true);
create policy "admins read rsvps" on public.kj_rsvp
  for select to authenticated using ((select public.is_kj_admin()));
create policy "admins delete rsvps" on public.kj_rsvp
  for delete to authenticated using ((select public.is_kj_admin()));

-- Media: public images (photos, logos, merch) uploaded from /admin.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kj-media', 'kj-media', true, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'])
on conflict (id) do nothing;

create policy "admins upload media" on storage.objects
  for insert to authenticated with check (bucket_id = 'kj-media' and (select public.is_kj_admin()));
create policy "admins update media" on storage.objects
  for update to authenticated using (bucket_id = 'kj-media' and (select public.is_kj_admin()));
create policy "admins delete media" on storage.objects
  for delete to authenticated using (bucket_id = 'kj-media' and (select public.is_kj_admin()));
create policy "admins list media" on storage.objects
  for select to authenticated using (bucket_id = 'kj-media' and (select public.is_kj_admin()));

-- ===== migrations/20261114000000_kalcerjam_competition.sql =====
-- Kalcer Jam competition: accounts with roles, dancer registration, payments, judging,
-- brackets, 7 to Smoke and check-in.
--
-- Roles (kj_profiles.role):
--   spectator   default for every new account; free RSVP pass
--   participant a dancer; can enter categories and pay the fee
--   judge       scores prelims and votes on battles
--   mc          read-only run sheet (now on stage, up next, results)
--   team        event crew: check-in, payments, running the competition
-- Admins (kj_admins, from the CMS migration) can do everything the team can, and are the only
-- ones who can hand out the judge / mc / team roles.
--
-- Privacy rule from the PRD: the public sees pairings and winners only. Scores and votes are
-- visible to the crew, and each dancer sees their own scores once a category is published.

-- ---------------------------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------------------------
create table public.kj_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  role text not null default 'spectator' check (role in ('spectator', 'participant', 'judge', 'mc', 'team')),
  dancer_no integer generated always as identity unique,
  code text generated always as ('KJ-' || lpad(dancer_no::text, 4, '0')) stored,
  name text not null default '' check (char_length(name) <= 120),
  stage_name text not null default '' check (char_length(stage_name) <= 60),
  crew text not null default '' check (char_length(crew) <= 80),
  city text not null default '' check (char_length(city) <= 80),
  country text not null default 'ID' check (char_length(country) <= 2),
  birth_date date,
  gender text check (gender in ('f', 'm', 'x')),
  phone text not null default '' check (char_length(phone) <= 30),
  instagram text not null default '' check (char_length(instagram) <= 60),
  guardian_name text not null default '' check (char_length(guardian_name) <= 120),
  lang text not null default 'id' check (lang in ('en', 'id')),
  pass_token uuid not null default gen_random_uuid() unique,
  checked_in_at timestamptz,
  checked_in_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.kj_profiles enable row level security;

-- Role helpers. security definer so policies on kj_profiles can call them without recursion.
create or replace function public.kj_role()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role from public.kj_profiles p where p.id = (select auth.uid())), '');
$$;

create or replace function public.kj_is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_kj_admin() or public.kj_role() = 'team';
$$;

create or replace function public.kj_is_judge()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.kj_role() = 'judge';
$$;

create or replace function public.kj_is_crew()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.kj_is_staff() or public.kj_role() in ('judge', 'mc');
$$;

revoke all on function public.kj_role(), public.kj_is_staff(), public.kj_is_judge(), public.kj_is_crew() from public;
grant execute on function public.kj_role(), public.kj_is_staff(), public.kj_is_judge(), public.kj_is_crew() to anon, authenticated;

create policy "read own profile, staff read all" on public.kj_profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "create own profile" on public.kj_profiles
  for insert to authenticated with check (id = (select auth.uid()) and role in ('spectator', 'participant'));
create policy "edit own profile, staff edit all" on public.kj_profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select public.kj_is_staff()))
  with check (id = (select auth.uid()) or (select public.kj_is_staff()));

-- Dancers may switch themselves between spectator and participant. Crew roles are admin-only,
-- and nobody but staff can touch the pass token or check-in fields.
create or replace function public.kj_profiles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.email := old.email;
  if new.role is distinct from old.role then
    if not (public.is_kj_admin()
            or (new.role in ('spectator', 'participant') and old.role in ('spectator', 'participant')
                and (old.id = (select auth.uid()) or public.kj_is_staff()))) then
      raise exception 'Only an admin can give or remove the judge, mc and team roles';
    end if;
  end if;
  if not public.kj_is_staff() then
    new.pass_token := old.pass_token;
    new.checked_in_at := old.checked_in_at;
    new.checked_in_by := old.checked_in_by;
  end if;
  return new;
end;
$$;
create trigger kj_profiles_guard before update on public.kj_profiles
  for each row execute function public.kj_profiles_guard();

-- Every new auth user gets a profile.
create or replace function public.kj_handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.kj_profiles (id, email) values (new.id, lower(new.email)) on conflict (id) do nothing;
  return new;
end;
$$;
create trigger kj_on_auth_user_created after insert on auth.users
  for each row execute function public.kj_handle_new_user();

insert into public.kj_profiles (id, email)
select u.id, lower(u.email) from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Categories (competition settings; display copy stays in the CMS under the same slug)
-- ---------------------------------------------------------------------------------------------
create table public.kj_categories (
  slug text primary key,
  name text not null,
  sort integer not null default 0,
  rule text not null default 'open' check (rule in ('open', 'bgirl', 'u12', 'o35')),
  team boolean not null default false,          -- 2vs2
  smoke boolean not null default false,         -- 7 to Smoke final instead of a bracket
  registration_open boolean not null default false,
  phase text not null default 'setup' check (phase in ('setup', 'prelims', 'bracket', 'smoke', 'finished')),
  bracket_size integer not null default 16 check (bracket_size in (2, 4, 8, 16, 32)),
  smoke_qualifiers integer not null default 4 check (smoke_qualifiers between 0 and 16),
  smoke_target integer not null default 7 check (smoke_target between 1 and 20),
  age_ref_date date not null default '2027-07-26',
  results_published boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.kj_categories enable row level security;

create policy "categories are public" on public.kj_categories for select to anon, authenticated using (true);
create policy "staff edit categories" on public.kj_categories for update to authenticated
  using ((select public.kj_is_staff())) with check ((select public.kj_is_staff()));
create policy "admins add categories" on public.kj_categories for insert to authenticated
  with check ((select public.is_kj_admin()));
create policy "admins remove categories" on public.kj_categories for delete to authenticated
  using ((select public.is_kj_admin()));

insert into public.kj_categories (slug, name, sort, rule, team, smoke) values
  ('7-to-smoke-breaking', '7 to Smoke — Breaking', 1, 'open', false, true),
  ('7-to-smoke-openstyle', '7 to Smoke — Openstyle', 2, 'open', false, true),
  ('bgirl', 'Bgirl', 3, 'bgirl', false, false),
  ('kids-u12', 'Kids U-12', 4, 'u12', false, false),
  ('over-35', 'Over 35', 5, 'o35', false, false),
  ('2vs2-breaking', '2vs2 Breaking', 6, 'open', true, false),
  ('toprock', 'Toprock', 7, 'open', false, false),
  ('footwork', 'Footwork', 8, 'open', false, false)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Entries: one row per dancer (or 2vs2 team) per category
-- ---------------------------------------------------------------------------------------------
create table public.kj_entries (
  id bigint generated always as identity primary key,
  category text not null references public.kj_categories (slug) on update cascade on delete cascade,
  dancer_id uuid references public.kj_profiles (id) on delete cascade,
  partner_id uuid references public.kj_profiles (id) on delete set null,
  partner_status text check (partner_status in ('pending', 'accepted', 'declined')),
  guest_name text check (char_length(guest_name) <= 120),   -- invited dancers without an account
  invited boolean not null default false,
  team_name text not null default '' check (char_length(team_name) <= 60),
  seed integer,
  status text not null default 'active' check (status in ('active', 'withdrawn', 'disqualified')),
  created_at timestamptz not null default now(),
  unique (category, dancer_id),
  check (dancer_id is not null or guest_name is not null),
  check (partner_id is null or partner_id <> dancer_id)
);
alter table public.kj_entries enable row level security;
create index kj_entries_dancer on public.kj_entries (dancer_id);
create index kj_entries_partner on public.kj_entries (partner_id);

create policy "read own entries, staff read all" on public.kj_entries for select to authenticated
  using (dancer_id = (select auth.uid()) or partner_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "enter yourself, staff enter anyone" on public.kj_entries for insert to authenticated
  with check (dancer_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "edit own entries, staff edit all" on public.kj_entries for update to authenticated
  using (dancer_id = (select auth.uid()) or partner_id = (select auth.uid()) or (select public.kj_is_staff()))
  with check (dancer_id = (select auth.uid()) or partner_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "leave while registration is open, staff remove any" on public.kj_entries for delete to authenticated
  using ((select public.kj_is_staff())
         or (dancer_id = (select auth.uid())
             and exists (select 1 from public.kj_categories c where c.slug = category and c.registration_open and c.phase = 'setup')));

-- Eligibility and edit rules for dancers (staff bypass them).
create or replace function public.kj_entries_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  cat public.kj_categories;
  me public.kj_profiles;
  mate public.kj_profiles;
  age integer;
  uid uuid := (select auth.uid());
begin
  if public.kj_is_staff() then
    if new.partner_id is not null and new.partner_status is null then new.partner_status := 'accepted'; end if;
    return new;
  end if;

  select * into cat from public.kj_categories where slug = new.category;

  if tg_op = 'UPDATE' then
    -- The invited partner may only answer the invite.
    if uid = old.partner_id and uid is distinct from old.dancer_id then
      if new.partner_status not in ('accepted', 'declined')
         or (to_jsonb(new) - 'partner_status') <> (to_jsonb(old) - 'partner_status') then
        raise exception 'You can only accept or decline this invite';
      end if;
      if new.partner_status = 'declined' then new.partner_id := null; end if;
      return new;
    end if;
    -- The dancer may rename the team or change a partner who hasn't accepted yet.
    if new.category <> old.category or new.dancer_id is distinct from old.dancer_id or new.seed is distinct from old.seed
       or new.status <> old.status or new.invited <> old.invited or new.guest_name is distinct from old.guest_name then
      raise exception 'Ask the registration team to change this entry';
    end if;
    if new.partner_id is distinct from old.partner_id then
      if old.partner_status = 'accepted' then raise exception 'Your partner already accepted. Ask the registration team to change teams'; end if;
      new.partner_status := case when new.partner_id is null then null else 'pending' end;
    elsif new.partner_status is distinct from old.partner_status then
      raise exception 'Only your partner can answer the invite';
    end if;
  else
    if new.dancer_id is distinct from uid or new.invited or new.seed is not null or new.status <> 'active' or new.guest_name is not null then
      raise exception 'Not allowed';
    end if;
    if cat.slug is null or not cat.registration_open or cat.phase <> 'setup' then
      raise exception 'Registration for this category is closed';
    end if;
    new.partner_status := case when new.partner_id is null then null else 'pending' end;
  end if;

  select * into me from public.kj_profiles where id = new.dancer_id;
  if me.role <> 'participant' then raise exception 'Switch your account to dancer first'; end if;
  if me.stage_name = '' or me.birth_date is null or me.gender is null then
    raise exception 'Finish your profile (dancer name, birth date, gender) first';
  end if;
  age := extract(year from age(cat.age_ref_date, me.birth_date));
  if cat.rule = 'bgirl' and me.gender <> 'f' then raise exception 'Bgirl is for bgirls only'; end if;
  if cat.rule = 'u12' and age >= 12 then raise exception 'Kids U-12 is for dancers under 12 on %', cat.age_ref_date; end if;
  if cat.rule = 'u12' and me.guardian_name = '' then raise exception 'Kids need a guardian name on their profile'; end if;
  if cat.rule = 'o35' and age < 35 then raise exception 'Over 35 is for dancers aged 35 or older on %', cat.age_ref_date; end if;

  if new.partner_id is not null then
    if not cat.team then raise exception 'This category is solo'; end if;
    select * into mate from public.kj_profiles where id = new.partner_id;
    if mate.id is null or mate.role <> 'participant' then raise exception 'Partner must have a dancer account'; end if;
    if exists (select 1 from public.kj_entries e
               where e.category = new.category and e.id is distinct from new.id and e.status = 'active'
                 and (e.dancer_id in (new.dancer_id, new.partner_id) or (e.partner_id in (new.dancer_id, new.partner_id) and e.partner_status = 'accepted'))) then
      raise exception 'One of you is already on a team in this category';
    end if;
  elsif exists (select 1 from public.kj_entries e
                where e.category = new.category and e.id is distinct from new.id and e.status = 'active'
                  and e.partner_id = new.dancer_id and e.partner_status = 'accepted') then
    raise exception 'You are already on a team in this category';
  end if;
  return new;
end;
$$;
create trigger kj_entries_guard before insert or update on public.kj_entries
  for each row execute function public.kj_entries_guard();

-- ---------------------------------------------------------------------------------------------
-- Payments: one flat fee per dancer covers every category
-- ---------------------------------------------------------------------------------------------
create table public.kj_payments (
  dancer_id uuid primary key references public.kj_profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  method text not null default '' check (char_length(method) <= 30),
  amount text not null default '' check (char_length(amount) <= 30),
  reference text not null default '' check (char_length(reference) <= 120),
  proof_path text,
  note text not null default '' check (char_length(note) <= 300),
  submitted_at timestamptz not null default now(),
  verified_at timestamptz,
  verified_by text
);
alter table public.kj_payments enable row level security;

create policy "read own payment, staff read all" on public.kj_payments for select to authenticated
  using (dancer_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "submit own payment" on public.kj_payments for insert to authenticated
  with check (dancer_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "update own payment, staff verify" on public.kj_payments for update to authenticated
  using (dancer_id = (select auth.uid()) or (select public.kj_is_staff()))
  with check (dancer_id = (select auth.uid()) or (select public.kj_is_staff()));

create or replace function public.kj_payments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.kj_is_staff() then
    if new.status is distinct from (case when tg_op = 'UPDATE' then old.status end) and new.status in ('paid', 'rejected') then
      new.verified_at := now();
      new.verified_by := (select auth.jwt() ->> 'email');
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'paid' then raise exception 'This payment is already confirmed'; end if;
  new.status := 'pending';
  new.verified_at := null;
  new.verified_by := null;
  new.submitted_at := now();
  return new;
end;
$$;
create trigger kj_payments_guard before insert or update on public.kj_payments
  for each row execute function public.kj_payments_guard();

-- Payment proofs: private bucket, one folder per user.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kj-proofs', 'kj-proofs', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "dancers upload own proof" on storage.objects for insert to authenticated
  with check (bucket_id = 'kj-proofs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "dancers replace own proof" on storage.objects for update to authenticated
  using (bucket_id = 'kj-proofs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "read own proof, staff read all" on storage.objects for select to authenticated
  using (bucket_id = 'kj-proofs' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.kj_is_staff())));

-- ---------------------------------------------------------------------------------------------
-- Battles: prelim heats, bracket battles and 7 to Smoke exchanges
-- ---------------------------------------------------------------------------------------------
create table public.kj_battles (
  id bigint generated always as identity primary key,
  category text not null references public.kj_categories (slug) on update cascade on delete cascade,
  kind text not null check (kind in ('prelim', 'bracket', 'smoke')),
  round integer not null default 1,     -- bracket: 1 = first round; prelim/smoke: 1
  slot integer not null default 0,      -- position in the round (prelim heat no., smoke exchange no.)
  a_entry bigint references public.kj_entries (id) on delete set null,
  b_entry bigint references public.kj_entries (id) on delete set null,
  winner_entry bigint references public.kj_entries (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'live', 'done')),
  walkover boolean not null default false,
  vote_round integer not null default 1,  -- goes up with every extra round
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (category, kind, round, slot)
);
alter table public.kj_battles enable row level security;
create unique index kj_battles_one_live on public.kj_battles ((true)) where status = 'live';

create policy "battles are public" on public.kj_battles for select to anon, authenticated using (true);
create policy "staff run battles" on public.kj_battles for all to authenticated
  using ((select public.kj_is_staff())) with check ((select public.kj_is_staff()));

-- ---------------------------------------------------------------------------------------------
-- Prelim scores: every judge scores Mind, Body and Soul from 1 to 10 for every dancer
-- ---------------------------------------------------------------------------------------------
create table public.kj_scores (
  entry_id bigint not null references public.kj_entries (id) on delete cascade,
  judge_id uuid not null references public.kj_profiles (id) on delete cascade,
  battle_id bigint references public.kj_battles (id) on delete set null,
  mind smallint not null check (mind between 1 and 10),
  body smallint not null check (body between 1 and 10),
  soul smallint not null check (soul between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (entry_id, judge_id)
);
alter table public.kj_scores enable row level security;

create or replace function public.kj_entry_in_prelims(e bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kj_entries x join public.kj_categories c on c.slug = x.category
                 where x.id = e and c.phase = 'prelims');
$$;
revoke all on function public.kj_entry_in_prelims(bigint) from public;
grant execute on function public.kj_entry_in_prelims(bigint) to authenticated;

create policy "judges read own scores, staff read all, dancers read published" on public.kj_scores for select to authenticated
  using (judge_id = (select auth.uid())
         or (select public.kj_is_staff())
         or exists (select 1 from public.kj_entries e join public.kj_categories c on c.slug = e.category
                    where e.id = entry_id and c.results_published
                      and (e.dancer_id = (select auth.uid()) or e.partner_id = (select auth.uid()))));
create policy "judges score during prelims" on public.kj_scores for insert to authenticated
  with check (judge_id = (select auth.uid()) and (select public.kj_is_judge()) and public.kj_entry_in_prelims(entry_id));
create policy "judges rescore during prelims" on public.kj_scores for update to authenticated
  using (judge_id = (select auth.uid()) and (select public.kj_is_judge()) and public.kj_entry_in_prelims(entry_id))
  with check (judge_id = (select auth.uid()) and public.kj_entry_in_prelims(entry_id));
create policy "staff remove scores" on public.kj_scores for delete to authenticated
  using ((select public.kj_is_staff()));

create or replace function public.kj_touch_updated()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
create trigger kj_scores_touch before update on public.kj_scores
  for each row execute function public.kj_touch_updated();
create trigger kj_categories_touch before update on public.kj_categories
  for each row execute function public.kj_touch_updated();

-- ---------------------------------------------------------------------------------------------
-- Votes: the digital hand-raise for bracket battles and 7 to Smoke exchanges
-- ---------------------------------------------------------------------------------------------
create table public.kj_votes (
  battle_id bigint not null references public.kj_battles (id) on delete cascade,
  judge_id uuid not null references public.kj_profiles (id) on delete cascade,
  vote_round integer not null default 1,
  pick text not null check (pick in ('a', 'b', 'tie')),
  created_at timestamptz not null default now(),
  primary key (battle_id, judge_id, vote_round)
);
alter table public.kj_votes enable row level security;

create or replace function public.kj_battle_votable(b bigint, r integer)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kj_battles x
                 where x.id = b and x.kind in ('bracket', 'smoke') and x.status = 'live' and x.vote_round = r);
$$;
revoke all on function public.kj_battle_votable(bigint, integer) from public;
grant execute on function public.kj_battle_votable(bigint, integer) to authenticated;

create policy "judges read own votes, staff read all" on public.kj_votes for select to authenticated
  using (judge_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "judges vote on the live battle" on public.kj_votes for insert to authenticated
  with check (judge_id = (select auth.uid()) and (select public.kj_is_judge()) and public.kj_battle_votable(battle_id, vote_round));
create policy "judges change vote on the live battle" on public.kj_votes for update to authenticated
  using (judge_id = (select auth.uid()) and public.kj_battle_votable(battle_id, vote_round))
  with check (judge_id = (select auth.uid()) and public.kj_battle_votable(battle_id, vote_round));
create policy "staff clear votes" on public.kj_votes for delete to authenticated
  using ((select public.kj_is_staff()));

-- ---------------------------------------------------------------------------------------------
-- 7 to Smoke state: who holds the floor, the line behind them and everyone's points
-- ---------------------------------------------------------------------------------------------
create table public.kj_smoke (
  category text primary key references public.kj_categories (slug) on update cascade on delete cascade,
  lineup bigint[] not null default '{}',  -- starting order, used to replay the board on undo
  on_floor bigint references public.kj_entries (id) on delete set null,
  queue bigint[] not null default '{}',
  points jsonb not null default '{}',     -- { "<entry id>": points }
  champion bigint references public.kj_entries (id) on delete set null,
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.kj_smoke enable row level security;

create policy "smoke boards are public" on public.kj_smoke for select to anon, authenticated using (true);
create policy "staff run smoke" on public.kj_smoke for all to authenticated
  using ((select public.kj_is_staff())) with check ((select public.kj_is_staff()));
create trigger kj_smoke_touch before update on public.kj_smoke
  for each row execute function public.kj_touch_updated();

-- ---------------------------------------------------------------------------------------------
-- Spectator passes: RSVPs can now belong to an account and be checked in
-- ---------------------------------------------------------------------------------------------
alter table public.kj_rsvp
  add column user_id uuid references auth.users (id) on delete set null,
  add column pass_token uuid not null default gen_random_uuid() unique,
  add column checked_in_at timestamptz,
  add column checked_in_by text;
create unique index kj_rsvp_one_per_user on public.kj_rsvp (user_id) where user_id is not null;

drop policy "anyone can rsvp" on public.kj_rsvp;
create policy "anyone can rsvp" on public.kj_rsvp for insert to anon, authenticated
  with check (user_id is null or user_id = (select auth.uid()));
create policy "read own rsvp, staff read all" on public.kj_rsvp for select to authenticated
  using (user_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "staff check in rsvps" on public.kj_rsvp for update to authenticated
  using ((select public.kj_is_staff())) with check ((select public.kj_is_staff()));

-- ---------------------------------------------------------------------------------------------
-- Audit log for transfers, payment decisions and competition changes
-- ---------------------------------------------------------------------------------------------
create table public.kj_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text default (auth.jwt() ->> 'email'),
  action text not null check (char_length(action) <= 60),
  detail jsonb not null default '{}'
);
alter table public.kj_log enable row level security;
create policy "staff write log" on public.kj_log for insert to authenticated with check ((select public.kj_is_staff()));
create policy "staff read log" on public.kj_log for select to authenticated using ((select public.kj_is_staff()));

-- ---------------------------------------------------------------------------------------------
-- Public views: only the fields the brackets, boards and partner search need
-- ---------------------------------------------------------------------------------------------
create view public.kj_people as
  select p.id, p.code, coalesce(nullif(p.stage_name, ''), 'Dancer ' || p.code) as stage_name, p.crew, p.city, p.country, p.role
  from public.kj_profiles p
  where p.role in ('participant', 'judge', 'mc');

create view public.kj_public_entries as
  select e.id, e.category, e.seed, e.status, e.invited,
         coalesce(nullif(e.team_name, ''),
                  nullif(concat_ws(' & ', coalesce(nullif(d.stage_name, ''), e.guest_name, d.code),
                                   case when e.partner_status = 'accepted' then coalesce(nullif(m.stage_name, ''), m.code) end), ''),
                  'TBA') as label,
         d.code, coalesce(d.crew, '') as crew, coalesce(d.city, '') as city, coalesce(d.country, '') as country
  from public.kj_entries e
  left join public.kj_profiles d on d.id = e.dancer_id
  left join public.kj_profiles m on m.id = e.partner_id;

grant select on public.kj_people, public.kj_public_entries to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Check-in desk: look up a QR pass token or dancer code and mark it as arrived
-- ---------------------------------------------------------------------------------------------
create or replace function public.kj_check_in(token text, confirm boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.kj_profiles;
  r public.kj_rsvp;
  t text := upper(trim(token));
  who text := (select auth.jwt() ->> 'email');
  first boolean;
begin
  if not public.kj_is_staff() then raise exception 'Staff only'; end if;

  select * into p from public.kj_profiles
  where code = t or pass_token::text = lower(t) or code = 'KJ-' || lpad(regexp_replace(t, '\D', '', 'g'), 4, '0')
  limit 1;
  if p.id is not null then
    first := p.checked_in_at is null;
    if confirm and first then
      update public.kj_profiles set checked_in_at = now(), checked_in_by = who where id = p.id returning * into p;
    end if;
    return jsonb_build_object(
      'kind', 'dancer', 'first', first, 'code', p.code, 'name', p.name, 'stage_name', p.stage_name, 'role', p.role,
      'crew', p.crew, 'city', p.city, 'checked_in_at', p.checked_in_at,
      'paid', coalesce((select y.status = 'paid' from public.kj_payments y where y.dancer_id = p.id), false),
      'categories', coalesce((select jsonb_agg(c.name order by c.sort) from public.kj_entries e join public.kj_categories c on c.slug = e.category
                              where (e.dancer_id = p.id or (e.partner_id = p.id and e.partner_status = 'accepted')) and e.status = 'active'), '[]'::jsonb));
  end if;

  select * into r from public.kj_rsvp where pass_token::text = lower(t) limit 1;
  if r.id is not null then
    first := r.checked_in_at is null;
    if confirm and first then
      update public.kj_rsvp set checked_in_at = now(), checked_in_by = who where id = r.id returning * into r;
    end if;
    return jsonb_build_object('kind', 'spectator', 'first', first, 'name', r.name, 'city', r.city, 'party', r.party, 'checked_in_at', r.checked_in_at);
  end if;

  return jsonb_build_object('kind', 'none');
end;
$$;
revoke all on function public.kj_check_in(text, boolean) from public;
grant execute on function public.kj_check_in(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Realtime: push changes to the live page, judges and MC
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.kj_battles, public.kj_smoke, public.kj_categories, public.kj_votes, public.kj_scores;
  end if;
end;
$$;

-- ===== migrations/20261115000000_kalcerjam_sync.sql =====
-- Live participant lists: push entry changes (new entries, partners accepting, withdrawals,
-- seeds) to the dashboards and the public categories page through Supabase Realtime.
-- Realtime still applies row-level security, so each client only hears about rows it can read.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'kj_entries') then
    alter publication supabase_realtime add table public.kj_entries;
  end if;
end;
$$;

-- ===== migrations/20261116000000_kalcerjam_super_admin.sql =====
-- Super admins: admins who can also create, edit and delete login accounts (through the
-- kj-admin-users Edge Function, which holds the service-role key) and manage the admin list.

alter table public.kj_admins add column if not exists super boolean not null default false;

update public.kj_admins set super = true where email = 'info@mjfird.com';

create or replace function public.is_kj_super()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.kj_admins a
    where a.super and a.email = lower(coalesce((select auth.jwt() ->> 'email'), ''))
  );
$$;
revoke all on function public.is_kj_super() from public;
grant execute on function public.is_kj_super() to anon, authenticated;

-- Super admins add and remove admins (the function above, not this policy, guards the super flag
-- itself: only super admins can write rows at all).
create policy "super admins add admins" on public.kj_admins
  for insert to authenticated with check ((select public.is_kj_super()));
create policy "super admins edit admins" on public.kj_admins
  for update to authenticated using ((select public.is_kj_super())) with check ((select public.is_kj_super()));
create policy "super admins remove admins" on public.kj_admins
  for delete to authenticated using ((select public.is_kj_super()) and email <> lower(coalesce((select auth.jwt() ->> 'email'), '')));

-- The kj-admin-users Edge Function writes profiles with the service-role key. Let that bypass the
-- self-service guard (it is only reachable after the function has checked for a super admin).
create or replace function public.kj_profiles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if (select auth.jwt() ->> 'role') = 'service_role' then
    return new;
  end if;
  new.email := old.email;
  if new.role is distinct from old.role then
    if not (public.is_kj_admin()
            or (new.role in ('spectator', 'participant') and old.role in ('spectator', 'participant')
                and (old.id = (select auth.uid()) or public.kj_is_staff()))) then
      raise exception 'Only an admin can give or remove the judge, mc and team roles';
    end if;
  end if;
  if not public.kj_is_staff() then
    new.pass_token := old.pass_token;
    new.checked_in_at := old.checked_in_at;
    new.checked_in_by := old.checked_in_by;
  end if;
  return new;
end;
$$;

-- ===== migrations/20261117000000_kalcerjam_super_edits_site.sql =====
-- Website editing is for super admins only. Regular admins keep running the event and the
-- competition (kj_is_staff() still includes them), the RSVP list and role assignment.

drop policy if exists "admins insert content" on public.kj_content;
drop policy if exists "admins update content" on public.kj_content;
drop policy if exists "admins delete content" on public.kj_content;
create policy "super admins insert content" on public.kj_content
  for insert to authenticated with check ((select public.is_kj_super()));
create policy "super admins update content" on public.kj_content
  for update to authenticated using ((select public.is_kj_super())) with check ((select public.is_kj_super()));
create policy "super admins delete content" on public.kj_content
  for delete to authenticated using ((select public.is_kj_super()));

drop policy if exists "admins upload media" on storage.objects;
drop policy if exists "admins update media" on storage.objects;
drop policy if exists "admins delete media" on storage.objects;
drop policy if exists "admins list media" on storage.objects;
create policy "super admins upload media" on storage.objects
  for insert to authenticated with check (bucket_id = 'kj-media' and (select public.is_kj_super()));
create policy "super admins update media" on storage.objects
  for update to authenticated using (bucket_id = 'kj-media' and (select public.is_kj_super()));
create policy "super admins delete media" on storage.objects
  for delete to authenticated using (bucket_id = 'kj-media' and (select public.is_kj_super()));
create policy "super admins list media" on storage.objects
  for select to authenticated using (bucket_id = 'kj-media' and (select public.is_kj_super()));

-- ===== migrations/20261118000000_kalcerjam_category_formats.sql =====
-- Category formats: every category is a "module" that runs one of three formats.
--
--   smoke            7 to Smoke, straight away. No prelims: the line-up is every confirmed dancer.
--   prelims_bracket  Prelim heats (judges score Mind / Body / Soul), then a seeded Top 16/8/4 bracket.
--   bracket          Bracket only, no prelims: random draw.
--
-- `smoke` stays as a read-only column derived from the format so existing queries keep working.
-- Admins create, duplicate, edit and delete categories from /dashboard → Categories.

alter table public.kj_categories
  add column if not exists format text not null default 'prelims_bracket'
    check (format in ('smoke', 'prelims_bracket', 'bracket'));

update public.kj_categories set format = 'smoke' where smoke;

alter table public.kj_categories drop column smoke;
alter table public.kj_categories add column smoke boolean generated always as (format = 'smoke') stored;

-- 7 to Smoke no longer has prelim qualifiers. If a smoke category was halfway through prelims,
-- send it back to registration so the team can start the 7 to Smoke line directly.
update public.kj_categories c set phase = 'setup'
where c.format = 'smoke' and c.phase = 'prelims';
delete from public.kj_battles b using public.kj_categories c
where b.category = c.slug and c.format = 'smoke' and b.kind = 'prelim';

-- ===== migrations/20261119000000_kalcerjam_judge_panels.sql =====
-- Judge panels: each category has its own panel of judges, picked for the styles they know.
--
--   * Only judges on a category's panel can score its prelims or vote on its bracket battles.
--     A category with no panel can't be judged at all (strict: the team must assign one).
--   * 7 to Smoke has no panel and no judge votes. The team taps the winner of every exchange.
--   * A panel is locked once its category leaves registration (setup). Admins can still change
--     it; the app asks them to confirm. Scores and votes from judges taken off a panel are kept
--     for the record but no longer count.

create table public.kj_category_judges (
  category text not null references public.kj_categories (slug) on update cascade on delete cascade,
  judge_id uuid not null references public.kj_profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (category, judge_id)
);
alter table public.kj_category_judges enable row level security;

-- Is this account a judge on the category's panel right now?
create or replace function public.kj_on_panel(cat text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.kj_role() = 'judge'
     and exists (select 1 from public.kj_category_judges j where j.category = cat and j.judge_id = (select auth.uid()));
$$;

-- Can this panel still be changed by this account? Team during registration, admins always.
create or replace function public.kj_panel_editable(cat text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_kj_admin()
      or (public.kj_is_staff() and exists (select 1 from public.kj_categories c where c.slug = cat and c.phase = 'setup'));
$$;

revoke all on function public.kj_on_panel(text), public.kj_panel_editable(text) from public;
grant execute on function public.kj_on_panel(text), public.kj_panel_editable(text) to authenticated;

create policy "crew read panels" on public.kj_category_judges for select to authenticated
  using ((select public.kj_is_crew()));
create policy "staff add to panels" on public.kj_category_judges for insert to authenticated
  with check (public.kj_panel_editable(category));
create policy "staff remove from panels" on public.kj_category_judges for delete to authenticated
  using (public.kj_panel_editable(category));

-- Only accounts with the judge role can sit on a panel, and never on a 7 to Smoke category.
create or replace function public.kj_category_judges_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.kj_profiles p where p.id = new.judge_id and p.role = 'judge') then
    raise exception 'Only accounts with the judge role can sit on a panel';
  end if;
  if exists (select 1 from public.kj_categories c where c.slug = new.category and c.format = 'smoke') then
    raise exception '7 to Smoke has no judge panel: the team decides every exchange';
  end if;
  return new;
end;
$$;
create trigger kj_category_judges_guard before insert on public.kj_category_judges
  for each row execute function public.kj_category_judges_guard();

-- ---------------------------------------------------------------------------------------------
-- Scores: only the category's panel, only during prelims
-- ---------------------------------------------------------------------------------------------
create or replace function public.kj_can_score(e bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kj_entries x join public.kj_categories c on c.slug = x.category
                 where x.id = e and c.phase = 'prelims' and public.kj_on_panel(c.slug));
$$;
revoke all on function public.kj_can_score(bigint) from public;
grant execute on function public.kj_can_score(bigint) to authenticated;

drop policy "judges score during prelims" on public.kj_scores;
drop policy "judges rescore during prelims" on public.kj_scores;
create policy "panel judges score during prelims" on public.kj_scores for insert to authenticated
  with check (judge_id = (select auth.uid()) and public.kj_can_score(entry_id));
create policy "panel judges rescore during prelims" on public.kj_scores for update to authenticated
  using (judge_id = (select auth.uid()) and public.kj_can_score(entry_id))
  with check (judge_id = (select auth.uid()) and public.kj_can_score(entry_id));

-- ---------------------------------------------------------------------------------------------
-- Votes: only bracket battles (7 to Smoke is decided by the team), only the category's panel
-- ---------------------------------------------------------------------------------------------
create or replace function public.kj_battle_votable(b bigint, r integer)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kj_battles x
                 where x.id = b and x.kind = 'bracket' and x.status = 'live' and x.vote_round = r
                   and public.kj_on_panel(x.category));
$$;

drop policy "judges vote on the live battle" on public.kj_votes;
drop policy "judges change vote on the live battle" on public.kj_votes;
create policy "panel judges vote on the live battle" on public.kj_votes for insert to authenticated
  with check (judge_id = (select auth.uid()) and public.kj_battle_votable(battle_id, vote_round));
create policy "panel judges change vote on the live battle" on public.kj_votes for update to authenticated
  using (judge_id = (select auth.uid()) and public.kj_battle_votable(battle_id, vote_round))
  with check (judge_id = (select auth.uid()) and public.kj_battle_votable(battle_id, vote_round));

-- Votes cast on 7 to Smoke exchanges before this change no longer mean anything.
delete from public.kj_votes v using public.kj_battles b where b.id = v.battle_id and b.kind = 'smoke';

-- Live updates for the judges' phones and the team screens.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'kj_category_judges') then
    alter publication supabase_realtime add table public.kj_category_judges;
  end if;
end;
$$;

-- ===== migrations/20261120000000_kalcerjam_judge_role_categories.sql =====
-- Pick a judge's categories at the moment they get the judge role.
--
-- kj_set_judge(judge, cats) gives the account the judge role (admins only, as before) and sets
-- exactly which category panels they sit on, in one step: it all saves or nothing does.
-- At least one category is required, and 7 to Smoke can't be picked (it has no panel).
-- Panels of categories that have started can still only be changed by an admin.
--
-- When someone stops being a judge, they leave every panel of a category still in
-- registration. Seats in started categories stay for the record (they no longer count).

create or replace function public.kj_set_judge(judge uuid, cats text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  cur text[];
  c text;
begin
  if not public.kj_is_staff() then
    raise exception 'Only the team can assign judges';
  end if;
  cats := coalesce(cats, '{}');
  if cardinality(cats) = 0 then
    raise exception 'Pick at least one category for this judge';
  end if;
  if exists (select 1 from unnest(cats) x left join public.kj_categories k on k.slug = x
             where k.slug is null or k.format = 'smoke') then
    raise exception 'Unknown category, or 7 to Smoke (it has no judge panel)';
  end if;
  if not exists (select 1 from public.kj_profiles p where p.id = judge) then
    raise exception 'No such account';
  end if;

  -- The profile guard still allows only admins to hand out the judge role.
  update public.kj_profiles set role = 'judge' where id = judge and role <> 'judge';

  select coalesce(array_agg(j.category), '{}') into cur from public.kj_category_judges j where j.judge_id = judge;

  for c in select unnest(cats) except select unnest(cur) loop
    if not public.kj_panel_editable(c) then
      raise exception '% has started: only an admin can change its panel', (select k.name from public.kj_categories k where k.slug = c);
    end if;
    insert into public.kj_category_judges (category, judge_id) values (c, judge);
  end loop;

  for c in select unnest(cur) except select unnest(cats) loop
    if not public.kj_panel_editable(c) then
      raise exception '% has started: only an admin can change its panel', (select k.name from public.kj_categories k where k.slug = c);
    end if;
    delete from public.kj_category_judges where category = c and judge_id = judge;
  end loop;

  insert into public.kj_log (action, detail)
  values ('judge.set', jsonb_build_object('judge', judge, 'categories', to_jsonb(cats)));
end;
$$;
revoke all on function public.kj_set_judge(uuid, text[]) from public;
grant execute on function public.kj_set_judge(uuid, text[]) to authenticated;

-- No longer a judge: leave the panels of categories that haven't started.
create or replace function public.kj_profiles_left_judging()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'judge' and new.role <> 'judge' then
    delete from public.kj_category_judges j
    using public.kj_categories c
    where j.judge_id = new.id and c.slug = j.category and c.phase = 'setup';
  end if;
  return new;
end;
$$;
create trigger kj_profiles_left_judging after update of role on public.kj_profiles
  for each row execute function public.kj_profiles_left_judging();

-- ===== migrations/20261121000000_kalcerjam_showcase.sql =====
-- Showcase format: a dance competition judged on a score sheet instead of battles.
-- Based on the FDBI FORDA 2025 showcase form, simplified to numbers only.
--
--   * Each crew performs once, in a running order. Every judge on the category's panel scores
--     five criteria from 1 to 20 (max 100): Performance, Technique, Choreography, Creativity,
--     Presentation.
--   * Each judge also records deductions: illegal props (-1 each, max -5), seconds over the
--     music limit (-0.5 per second), offensive words (-0.5 per word), sync errors or crashes
--     (-0.5 each). A judge's final = their total minus their deductions.
--   * The category result is the average of the panel's finals. Ties break on Performance,
--     then Choreography. Scores stay crew-only; the public sees the podium (top 3).

-- Formats and phases ---------------------------------------------------------------------------
alter table public.kj_categories drop constraint kj_categories_format_check;
alter table public.kj_categories add constraint kj_categories_format_check
  check (format in ('smoke', 'prelims_bracket', 'bracket', 'showcase'));
alter table public.kj_categories drop constraint kj_categories_phase_check;
alter table public.kj_categories add constraint kj_categories_phase_check
  check (phase in ('setup', 'prelims', 'bracket', 'smoke', 'showcase', 'finished'));
-- The podium, set when the team locks the results: entry ids in finishing order (1st, 2nd, 3rd).
alter table public.kj_categories add column if not exists podium bigint[] not null default '{}';

-- A showcase performance is a "battle" with one entry, so the stage queue, live screen and
-- running order work the same as prelim heats.
alter table public.kj_battles drop constraint kj_battles_kind_check;
alter table public.kj_battles add constraint kj_battles_kind_check
  check (kind in ('prelim', 'bracket', 'smoke', 'showcase'));

-- Score sheets ---------------------------------------------------------------------------------
create table public.kj_showcase_scores (
  entry_id bigint not null references public.kj_entries (id) on delete cascade,
  judge_id uuid not null references public.kj_profiles (id) on delete cascade,
  battle_id bigint references public.kj_battles (id) on delete set null,
  performance smallint not null check (performance between 1 and 20),
  technique smallint not null check (technique between 1 and 20),
  choreography smallint not null check (choreography between 1 and 20),
  creativity smallint not null check (creativity between 1 and 20),
  presentation smallint not null check (presentation between 1 and 20),
  props smallint not null default 0 check (props between 0 and 20),               -- illegal props, -1 each (max -5)
  over_seconds smallint not null default 0 check (over_seconds between 0 and 600), -- -0.5 per second over
  bad_words smallint not null default 0 check (bad_words between 0 and 100),       -- -0.5 per word
  crashes smallint not null default 0 check (crashes between 0 and 100),           -- -0.5 per sync error / crash
  updated_at timestamptz not null default now(),
  primary key (entry_id, judge_id)
);
alter table public.kj_showcase_scores enable row level security;

create or replace function public.kj_can_score_showcase(e bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kj_entries x join public.kj_categories c on c.slug = x.category
                 where x.id = e and c.format = 'showcase' and c.phase = 'showcase' and public.kj_on_panel(c.slug));
$$;
revoke all on function public.kj_can_score_showcase(bigint) from public;
grant execute on function public.kj_can_score_showcase(bigint) to authenticated;

create policy "judges read own sheets, staff read all, dancers read published" on public.kj_showcase_scores for select to authenticated
  using (judge_id = (select auth.uid())
         or (select public.kj_is_staff())
         or exists (select 1 from public.kj_entries e join public.kj_categories c on c.slug = e.category
                    where e.id = entry_id and c.results_published
                      and (e.dancer_id = (select auth.uid()) or e.partner_id = (select auth.uid()))));
create policy "panel judges score the showcase" on public.kj_showcase_scores for insert to authenticated
  with check (judge_id = (select auth.uid()) and public.kj_can_score_showcase(entry_id));
create policy "panel judges rescore the showcase" on public.kj_showcase_scores for update to authenticated
  using (judge_id = (select auth.uid()) and public.kj_can_score_showcase(entry_id))
  with check (judge_id = (select auth.uid()) and public.kj_can_score_showcase(entry_id));
create policy "staff remove showcase sheets" on public.kj_showcase_scores for delete to authenticated
  using ((select public.kj_is_staff()));

create trigger kj_showcase_scores_touch before update on public.kj_showcase_scores
  for each row execute function public.kj_touch_updated();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'kj_showcase_scores') then
    alter publication supabase_realtime add table public.kj_showcase_scores;
  end if;
end;
$$;

-- ===== migrations/20261122000000_kalcerjam_walkin_payments.sql =====
-- Payment status for dancers the team adds by hand (walk-ins and invited dancers without an
-- account). Dancers with an account keep paying through kj_payments; these columns only matter
-- on entries with no dancer_id. Only staff can set them; the time and who are stamped here.

alter table public.kj_entries
  add column if not exists guest_pay_status text not null default 'paid'
    check (guest_pay_status in ('paid', 'unpaid', 'waived')),
  add column if not exists guest_pay_method text not null default '' check (char_length(guest_pay_method) <= 30),
  add column if not exists guest_pay_amount text not null default '' check (char_length(guest_pay_amount) <= 30),
  add column if not exists guest_pay_note text not null default '' check (char_length(guest_pay_note) <= 300),
  add column if not exists guest_pay_at timestamptz,
  add column if not exists guest_pay_by text;

-- Invited dancers were counted as paid until now: mark them as waived (free entry).
update public.kj_entries set guest_pay_status = 'waived' where dancer_id is null and invited and guest_pay_status = 'paid';

create or replace function public.kj_entries_guest_pay_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.kj_is_staff() then
    if tg_op = 'INSERT' or new.guest_pay_status is distinct from old.guest_pay_status then
      new.guest_pay_at := now();
      new.guest_pay_by := (select auth.jwt() ->> 'email');
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.guest_pay_status := 'paid';
    new.guest_pay_method := '';
    new.guest_pay_amount := '';
    new.guest_pay_note := '';
    new.guest_pay_at := null;
    new.guest_pay_by := null;
  elsif (new.guest_pay_status, new.guest_pay_method, new.guest_pay_amount, new.guest_pay_note, new.guest_pay_at, new.guest_pay_by)
        is distinct from (old.guest_pay_status, old.guest_pay_method, old.guest_pay_amount, old.guest_pay_note, old.guest_pay_at, old.guest_pay_by) then
    raise exception 'Only the team can change a walk-in payment';
  end if;
  return new;
end;
$$;
drop trigger if exists kj_entries_guest_pay_guard on public.kj_entries;
create trigger kj_entries_guest_pay_guard before insert or update on public.kj_entries
  for each row execute function public.kj_entries_guest_pay_guard();

-- ===== migrations/20261203000000_kalcerjam_event_day.sql =====
-- Event-day upgrades: partner invite links, private judge notes, tie-break battles on the prelim
-- cut line, keeping crewmates apart in round 1, and "has this judge signed in yet?" for the
-- team's checklist. Safe to run more than once.

-- ---------------------------------------------------------------------------------------------
-- Partner invite links: the captain shares /dashboard?join=<token>; whoever opens it and signs in
-- becomes the partner (accepted straight away). The token is only readable by the entry's own
-- dancers and staff (same row-level security as the entry).
-- ---------------------------------------------------------------------------------------------
alter table public.kj_entries add column if not exists join_token uuid not null default gen_random_uuid();
create unique index if not exists kj_entries_join_token on public.kj_entries (join_token);

-- What the invite is for, so the link can say "Kilat invited you to 2vs2" before sign-in.
create or replace function public.kj_join_preview(token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'category', e.category,
    'category_name', c.name,
    'captain', coalesce(nullif(d.stage_name, ''), d.code),
    'captain_code', d.code,
    'full', e.partner_status = 'accepted',
    'open', c.registration_open and c.phase = 'setup' and e.status = 'active')
  from public.kj_entries e
  join public.kj_categories c on c.slug = e.category
  join public.kj_profiles d on d.id = e.dancer_id
  where e.join_token = token and c.team;
$$;
revoke all on function public.kj_join_preview(uuid) from public;
grant execute on function public.kj_join_preview(uuid) to anon, authenticated;

-- Join a team from an invite link. The caller must have a finished dancer profile and be
-- eligible for the category themselves.
create or replace function public.kj_join_team(token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.kj_entries;
  c public.kj_categories;
  me public.kj_profiles;
  uid uuid := (select auth.uid());
  age integer;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into e from public.kj_entries where join_token = token;
  if e.id is null then raise exception 'This invite link is not valid any more. Ask your partner for a new one.'; end if;
  select * into c from public.kj_categories where slug = e.category;
  if e.dancer_id = uid then raise exception 'This is your own invite link. Send it to your partner.'; end if;
  if e.partner_id = uid and e.partner_status = 'accepted' then
    return jsonb_build_object('category', e.category, 'already', true);
  end if;
  if e.partner_status = 'accepted' then raise exception 'This team is already complete.'; end if;
  if e.status <> 'active' or not c.registration_open or c.phase <> 'setup' then
    raise exception 'Registration for % is closed.', c.name;
  end if;

  select * into me from public.kj_profiles where id = uid;
  if me.role <> 'participant' then raise exception 'Switch your account to dancer first'; end if;
  if me.stage_name = '' or me.birth_date is null or me.gender is null then
    raise exception 'Finish your profile (dancer name, birth date, gender) first';
  end if;
  age := extract(year from age(c.age_ref_date, me.birth_date));
  if c.rule = 'bgirl' and me.gender <> 'f' then raise exception '% is for bgirls only', c.name; end if;
  if c.rule = 'u12' and age >= 12 then raise exception '% is for dancers under 12 on %', c.name, c.age_ref_date; end if;
  if c.rule = 'u12' and me.guardian_name = '' then raise exception 'Kids need a guardian name on their profile'; end if;
  if c.rule = 'o35' and age < 35 then raise exception '% is for dancers aged 35 or older on %', c.name, c.age_ref_date; end if;

  -- Two steps so kj_entries_guard keeps checking everything: set the partner (pending), then
  -- answer the invite as that partner.
  if e.partner_id is distinct from uid then
    update public.kj_entries set partner_id = uid where id = e.id;
  end if;
  update public.kj_entries set partner_status = 'accepted' where id = e.id;
  insert into public.kj_log (action, detail) values ('team.join', jsonb_build_object('entry', e.id, 'category', e.category, 'partner', me.code));
  return jsonb_build_object('category', e.category, 'already', false);
end;
$$;
revoke all on function public.kj_join_team(uuid) from public;
grant execute on function public.kj_join_team(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Private judge notes: one line per dancer, seen by that judge and the team only (never by
-- dancers, unlike published scores).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.kj_judge_notes (
  entry_id bigint not null references public.kj_entries (id) on delete cascade,
  judge_id uuid not null default auth.uid() references public.kj_profiles (id) on delete cascade,
  note text not null default '' check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  primary key (entry_id, judge_id)
);
alter table public.kj_judge_notes enable row level security;

drop policy if exists "judges read own notes, staff read all" on public.kj_judge_notes;
drop policy if exists "judges write own notes" on public.kj_judge_notes;
drop policy if exists "judges edit own notes" on public.kj_judge_notes;
drop policy if exists "judges remove own notes, staff remove any" on public.kj_judge_notes;
create policy "judges read own notes, staff read all" on public.kj_judge_notes for select to authenticated
  using (judge_id = (select auth.uid()) or (select public.kj_is_staff()));
create policy "judges write own notes" on public.kj_judge_notes for insert to authenticated
  with check (judge_id = (select auth.uid()) and (select public.kj_is_judge()));
create policy "judges edit own notes" on public.kj_judge_notes for update to authenticated
  using (judge_id = (select auth.uid()) and (select public.kj_is_judge()))
  with check (judge_id = (select auth.uid()) and (select public.kj_is_judge()));
create policy "judges remove own notes, staff remove any" on public.kj_judge_notes for delete to authenticated
  using (judge_id = (select auth.uid()) or (select public.kj_is_staff()));

drop trigger if exists kj_judge_notes_touch on public.kj_judge_notes;
create trigger kj_judge_notes_touch before update on public.kj_judge_notes
  for each row execute function public.kj_touch_updated();

-- ---------------------------------------------------------------------------------------------
-- Tie-break battles: when prelim scores are level on the cut line, the panel votes on one extra
-- battle between the tied dancers instead of the lower entry id going through.
-- ---------------------------------------------------------------------------------------------
alter table public.kj_battles drop constraint if exists kj_battles_kind_check;
alter table public.kj_battles add constraint kj_battles_kind_check
  check (kind in ('prelim', 'bracket', 'smoke', 'showcase', 'tiebreak'));

create or replace function public.kj_battle_votable(b bigint, r integer)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kj_battles x
                 where x.id = b and x.kind in ('bracket', 'tiebreak') and x.status = 'live' and x.vote_round = r
                   and public.kj_on_panel(x.category));
$$;

-- ---------------------------------------------------------------------------------------------
-- Keep crewmates apart in the first bracket round (per category, off by default).
-- ---------------------------------------------------------------------------------------------
alter table public.kj_categories add column if not exists separate_crews boolean not null default false;

-- ---------------------------------------------------------------------------------------------
-- Event-day checklist: when judges, MCs and the team last signed in. Staff only.
-- ---------------------------------------------------------------------------------------------
create or replace function public.kj_crew_last_seen()
returns table (id uuid, role text, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.kj_is_staff() then raise exception 'Staff only'; end if;
  return query
    select p.id, p.role, u.last_sign_in_at
    from public.kj_profiles p
    join auth.users u on u.id = p.id
    where p.role in ('judge', 'mc', 'team');
end;
$$;
revoke all on function public.kj_crew_last_seen() from public;
grant execute on function public.kj_crew_last_seen() to authenticated;

-- ===== migrations/20261203120000_kalcerjam_three_way_heats.sql =====
-- Three-way prelim heats: when a category has an odd number of dancers, the last heat takes three
-- dancers instead of leaving one to dance alone. The judges score all three in the same heat.
-- Safe to run more than once.
alter table public.kj_battles add column if not exists c_entry bigint references public.kj_entries (id) on delete set null;

comment on column public.kj_battles.c_entry is 'Third dancer of a 3-way prelim heat (odd number of dancers). Null everywhere else.';

-- ===== migrations/20261205000000_kalcerjam_judges_decide_and_screen.sql =====
-- Judges decide + big-screen control.
--
--   1. Per category, who confirms a knockout result (bracket battles and prelim tie-breaks):
--        decide_by = 'team'   (default) judges vote, the team confirms the winner and runs the stage.
--        decide_by = 'judges' the result is confirmed the moment the panel has a majority; a split
--                             (everyone voted, no majority) starts an extra round by itself; the
--                             next battle of the category goes on stage by itself. The team can
--                             still override, undo or call a walkover.
--   2. kj_screen: one row the team edits to choose what the projector (/screen) shows: which
--      categories, what kind of view, and a light or dark theme. Public read (the screen is
--      anonymous), staff write.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------------------------
-- 1. Who confirms knockout results
-- ---------------------------------------------------------------------------------------------
alter table public.kj_categories add column if not exists decide_by text not null default 'team';
alter table public.kj_categories drop constraint if exists kj_categories_decide_by_check;
alter table public.kj_categories add constraint kj_categories_decide_by_check check (decide_by in ('team', 'judges'));
comment on column public.kj_categories.decide_by is 'Knockout results: team = the team confirms after the votes; judges = a panel majority confirms by itself.';

-- Runs after every vote. Only acts on live bracket / tie-break battles of a category in judges mode.
create or replace function public.kj_votes_auto_decide()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  bt public.kj_battles%rowtype;
  cat public.kj_categories%rowtype;
  panel integer;
  need integer;
  va integer;
  vb integer;
  cast_n integer;
  win bigint;
  last_round integer;
  nxt public.kj_battles%rowtype;
  up_next bigint;
begin
  -- Lock the battle so two judges voting at the same moment are counted one after the other.
  select * into bt from public.kj_battles where id = new.battle_id for update;
  if not found or bt.kind not in ('bracket', 'tiebreak') or bt.status <> 'live' or bt.winner_entry is not null
     or bt.vote_round <> new.vote_round or bt.a_entry is null or bt.b_entry is null then
    return null;
  end if;
  select * into cat from public.kj_categories where slug = bt.category;
  if not found or cat.decide_by <> 'judges' then return null; end if;

  -- Only judges on the panel (with the judge role) count, as in the app.
  select count(*) into panel from public.kj_category_judges j join public.kj_profiles p on p.id = j.judge_id
   where j.category = bt.category and p.role = 'judge';
  if panel = 0 then return null; end if;
  need := panel / 2 + 1;
  select count(*) filter (where v.pick = 'a'), count(*) filter (where v.pick = 'b'), count(*)
    into va, vb, cast_n
    from public.kj_votes v
    join public.kj_category_judges j on j.judge_id = v.judge_id and j.category = bt.category
    join public.kj_profiles p on p.id = v.judge_id and p.role = 'judge'
   where v.battle_id = bt.id and v.vote_round = bt.vote_round;

  if va >= need then win := bt.a_entry;
  elsif vb >= need then win := bt.b_entry;
  elsif cast_n >= panel then
    -- Everyone voted and nobody has a majority: the judges go again.
    update public.kj_battles set vote_round = vote_round + 1 where id = bt.id;
    insert into public.kj_log (actor, action, detail)
      values ('judges', 'battle.auto_extra', jsonb_build_object('category', bt.category, 'battle', bt.id, 'a', va, 'b', vb, 'cast', cast_n));
    return null;
  else
    return null; -- still waiting for votes
  end if;

  update public.kj_battles set winner_entry = win, walkover = false, status = 'done', decided_at = now() where id = bt.id;
  insert into public.kj_log (actor, action, detail)
    values ('judges', case when bt.kind = 'tiebreak' then 'tiebreak.auto_decide' else 'battle.auto_decide' end,
            jsonb_build_object('category', bt.category, 'battle', bt.id, 'winner', win, 'a', va, 'b', vb, 'panel', panel));

  if bt.kind = 'tiebreak' then return null; end if; -- the team locks prelims and builds the bracket

  -- Bracket: move the winner into the next round (same rule as nextSlot in src/lib/tournament.ts).
  last_round := round(ln(cat.bracket_size) / ln(2))::integer;
  if bt.round >= last_round then
    update public.kj_categories set phase = 'finished' where slug = bt.category;
    return null;
  end if;
  select * into nxt from public.kj_battles
   where category = bt.category and kind = 'bracket' and round = bt.round + 1 and slot = bt.slot / 2;
  if found then
    if bt.slot % 2 = 0 then update public.kj_battles set a_entry = win where id = nxt.id;
    else update public.kj_battles set b_entry = win where id = nxt.id; end if;
  else
    insert into public.kj_battles (category, kind, round, slot, a_entry, b_entry)
    values (bt.category, 'bracket', bt.round + 1, bt.slot / 2,
            case when bt.slot % 2 = 0 then win end, case when bt.slot % 2 = 1 then win end);
  end if;

  -- Call the next ready battle of this category, in running order, if nothing else is on stage.
  if not exists (select 1 from public.kj_battles where status = 'live') then
    select id into up_next from public.kj_battles
     where category = bt.category and kind = 'bracket' and status = 'pending' and winner_entry is null
       and a_entry is not null and b_entry is not null
     order by round, slot limit 1;
    if up_next is not null then update public.kj_battles set status = 'live' where id = up_next; end if;
  end if;
  return null;
end;
$$;
revoke all on function public.kj_votes_auto_decide() from public;

drop trigger if exists kj_votes_auto_decide on public.kj_votes;
create trigger kj_votes_auto_decide after insert or update on public.kj_votes
  for each row execute function public.kj_votes_auto_decide();

-- ---------------------------------------------------------------------------------------------
-- 2. What the projector shows
-- ---------------------------------------------------------------------------------------------
create table if not exists public.kj_screen (
  id smallint primary key default 1 check (id = 1),
  -- Categories the screen may show. Empty = all of them.
  cats text[] not null default '{}',
  -- auto  = battle on stage when there is one, otherwise the boards rotate (the old behaviour)
  -- stage = only the battle on stage (and who's next)
  -- board = only the bracket / 7 to Smoke / running order / podium of the chosen categories
  -- logo  = just the Kalcer Jam logo (breaks, opening, sponsors)
  view text not null default 'auto' check (view in ('auto', 'stage', 'board', 'logo')),
  theme text not null default 'light' check (theme in ('light', 'dark')),
  updated_at timestamptz not null default now()
);
alter table public.kj_screen enable row level security;
insert into public.kj_screen (id) values (1) on conflict (id) do nothing;

drop policy if exists "screen settings are public" on public.kj_screen;
create policy "screen settings are public" on public.kj_screen for select to anon, authenticated using (true);
drop policy if exists "staff set the screen" on public.kj_screen;
create policy "staff set the screen" on public.kj_screen for update to authenticated
  using ((select public.kj_is_staff())) with check ((select public.kj_is_staff()));

drop trigger if exists kj_screen_touch on public.kj_screen;
create trigger kj_screen_touch before update on public.kj_screen
  for each row execute function public.kj_touch_updated();

-- ===== First super admin =====
-- Also create this login in Authentication -> Users -> Add user (tick Auto confirm).
insert into public.kj_admins (email, super) values ('info@mjfird.com', true)
  on conflict (email) do update set super = true;
