-- Three-way prelim heats: when a category has an odd number of dancers, the last heat takes three
-- dancers instead of leaving one to dance alone. The judges score all three in the same heat.
-- Safe to run more than once.
alter table public.kj_battles add column if not exists c_entry bigint references public.kj_entries (id) on delete set null;

comment on column public.kj_battles.c_entry is 'Third dancer of a 3-way prelim heat (odd number of dancers). Null everywhere else.';
