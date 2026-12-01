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
