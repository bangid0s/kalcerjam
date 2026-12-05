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
