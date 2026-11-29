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
