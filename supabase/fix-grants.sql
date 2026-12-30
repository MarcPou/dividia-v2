-- Dividia v2 — correcció de permisos (2026-12-30)
-- Enganxa això a Supabase → SQL Editor i clica «Run».
-- Causa de la pantalla sense dades: faltaven els GRANT de taula a
-- `authenticated`; les polítiques RLS ja eren correctes.
-- Idempotent i sense esborrar dades. (També ja és dins schema.sql.)

revoke all on public.profiles, public.groups, public.group_members,
  public.expenses, public.expense_sharers, public.settlements
  from public, anon;
grant select, insert, update on public.profiles to authenticated;
grant select, update, delete on public.groups to authenticated;
grant select on public.group_members to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, delete on public.expense_sharers to authenticated;
grant select, insert, delete on public.settlements to authenticated;

do $$
declare t text;
begin
  foreach t in array array['groups','group_members','expenses','expense_sharers','settlements']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
