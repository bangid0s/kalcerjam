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
