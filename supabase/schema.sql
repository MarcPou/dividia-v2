-- Dividia v2 — esquema Supabase
-- Enganxa tot aquest fitxer a Supabase → SQL Editor i clica «Run».
-- És idempotent: es pot executar més d'una vegada sense esborrar dades.
-- Seguretat: RLS a totes les taules; només els membres d'un grup veuen
-- les seves dades. L'enllaç d'invitació porta un token aleatori de
-- 144 bits que només es pot comprovar exacte via RPC (no enumera grups).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- taules
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  type text not null default 'Altres'
    check (type in ('Viatge', 'Casa', 'Parella', 'Feina', 'Esdeveniment', 'Altres')),
  date date not null default current_date,
  owner_id uuid not null references auth.users (id),
  invite_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  display_name text not null check (char_length(trim(display_name)) > 0),
  role text not null default 'member' check (role in ('owner', 'member')),
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists group_members_one_row_per_user
  on public.group_members (group_id, user_id) where user_id is not null;
create index if not exists group_members_group_idx on public.group_members (group_id);
create index if not exists group_members_user_idx on public.group_members (user_id);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  description text not null check (char_length(trim(description)) > 0),
  amount_cents integer not null check (amount_cents > 0),
  date date not null default current_date,
  category text not null default 'Altre'
    check (category in ('Aliments', 'Autobús / tren', 'Avió', 'Combustible', 'Cotxe',
                        'Entrada activitat', 'Hotel', 'Pàrquing', 'Restaurants', 'Taxi', 'Altre')),
  payer_member_id uuid not null references public.group_members (id) on delete restrict,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expenses_group_idx on public.expenses (group_id);

create table if not exists public.expense_sharers (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  member_id uuid not null references public.group_members (id) on delete restrict,
  primary key (expense_id, member_id)
);

create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_member_id uuid not null references public.group_members (id) on delete restrict,
  to_member_id uuid not null references public.group_members (id) on delete restrict,
  amount_cents integer not null check (amount_cents > 0),
  paid_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id),
  check (from_member_id <> to_member_id)
);
create index if not exists settlements_group_idx on public.settlements (group_id);

-- ------------------------------------------------------- funcions auxiliars
create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_group_owner(p_group_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.groups
    where id = p_group_id and owner_id = auth.uid()
  );
$$;

create or replace function public.member_in_group(p_member_id uuid, p_group_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where id = p_member_id and group_id = p_group_id
  );
$$;

revoke all on function public.is_group_member(uuid) from public, anon;
revoke all on function public.is_group_owner(uuid) from public, anon;
revoke all on function public.member_in_group(uuid, uuid) from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.is_group_owner(uuid) to authenticated;
grant execute on function public.member_in_group(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_sharers enable row level security;
alter table public.settlements enable row level security;

-- Permisos de taula: sense aquests GRANT, PostgREST respon
-- «permission denied» encara que les polítiques RLS siguin correctes
-- (els projectes nous de Supabase no exposen les taules automàticament).
-- Només `authenticated`; RLS decideix quines files veu cadascú.
revoke all on public.profiles, public.groups, public.group_members,
  public.expenses, public.expense_sharers, public.settlements
  from public, anon;
grant select, insert, update on public.profiles to authenticated;
grant select, update, delete on public.groups to authenticated;
grant select on public.group_members to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, delete on public.expense_sharers to authenticated;
grant select, insert, delete on public.settlements to authenticated;

-- Temps real: afegir les taules a la publicació (idempotent).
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

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check (id = auth.uid());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Els grups només es creen via RPC create_group (sense política d'insert).
drop policy if exists groups_select_member on public.groups;
create policy groups_select_member on public.groups
  for select to authenticated using (public.is_group_member(id));
drop policy if exists groups_update_owner on public.groups;
create policy groups_update_owner on public.groups
  for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists groups_delete_owner on public.groups;
create policy groups_delete_owner on public.groups
  for delete to authenticated using (owner_id = auth.uid());

-- Els membres només es creen/esborren via RPC; lectura per a membres.
drop policy if exists members_select_member on public.group_members;
create policy members_select_member on public.group_members
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists expenses_select_member on public.expenses;
create policy expenses_select_member on public.expenses
  for select to authenticated using (public.is_group_member(group_id));
drop policy if exists expenses_insert_member on public.expenses;
create policy expenses_insert_member on public.expenses
  for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and created_by = auth.uid()
    and public.member_in_group(payer_member_id, group_id)
  );
drop policy if exists expenses_update_member on public.expenses;
create policy expenses_update_member on public.expenses
  for update to authenticated
  using (public.is_group_member(group_id))
  with check (
    public.is_group_member(group_id)
    and public.member_in_group(payer_member_id, group_id)
  );
drop policy if exists expenses_delete_member on public.expenses;
create policy expenses_delete_member on public.expenses
  for delete to authenticated using (public.is_group_member(group_id));

drop policy if exists sharers_select_member on public.expense_sharers;
create policy sharers_select_member on public.expense_sharers
  for select to authenticated
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_group_member(e.group_id)
  ));
drop policy if exists sharers_insert_member on public.expense_sharers;
create policy sharers_insert_member on public.expense_sharers
  for insert to authenticated
  with check (exists (
    select 1 from public.expenses e
    where e.id = expense_id
      and public.is_group_member(e.group_id)
      and public.member_in_group(member_id, e.group_id)
  ));
drop policy if exists sharers_delete_member on public.expense_sharers;
create policy sharers_delete_member on public.expense_sharers
  for delete to authenticated
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_group_member(e.group_id)
  ));

drop policy if exists settlements_select_member on public.settlements;
create policy settlements_select_member on public.settlements
  for select to authenticated using (public.is_group_member(group_id));
drop policy if exists settlements_insert_member on public.settlements;
create policy settlements_insert_member on public.settlements
  for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and created_by = auth.uid()
    and public.member_in_group(from_member_id, group_id)
    and public.member_in_group(to_member_id, group_id)
  );
drop policy if exists settlements_delete_member on public.settlements;
create policy settlements_delete_member on public.settlements
  for delete to authenticated using (public.is_group_member(group_id));

-- ------------------------------------------------------------------- RPC
-- Crea el grup i la fila de membre del creador. Retorna l'id del grup.
create or replace function public.create_group(
  p_name text, p_type text, p_date date, p_my_name text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_group_id uuid;
  v_name text := trim(coalesce(p_my_name, ''));
begin
  if auth.uid() is null then raise exception 'Cal iniciar sessió'; end if;
  if v_name = '' then
    select display_name into v_name from public.profiles where id = auth.uid();
  end if;
  if coalesce(v_name, '') = '' then raise exception 'Falta el teu nom'; end if;

  insert into public.profiles (id, display_name) values (auth.uid(), v_name)
  on conflict (id) do update set display_name = excluded.display_name;

  insert into public.groups (name, type, date, owner_id)
  values (trim(p_name), coalesce(nullif(p_type, ''), 'Altres'),
          coalesce(p_date, current_date), auth.uid())
  returning id into v_group_id;

  insert into public.group_members (group_id, user_id, display_name, role, claimed_at)
  values (v_group_id, auth.uid(), v_name, 'owner', now());

  return v_group_id;
end;
$$;

-- Vista prèvia d'una invitació: només amb el token exacte.
-- Retorna el grup i els membres encara sense reclamar (per triar «Sóc X»).
create or replace function public.get_invite_preview(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_group public.groups%rowtype;
begin
  if auth.uid() is null then raise exception 'Cal iniciar sessió'; end if;
  select * into v_group from public.groups where invite_token = p_token;
  if not found then raise exception 'Invitació no vàlida o caducada'; end if;
  return jsonb_build_object(
    'group_id', v_group.id,
    'name', v_group.name,
    'type', v_group.type,
    'date', v_group.date,
    'already_member', exists (
      select 1 from public.group_members
      where group_id = v_group.id and user_id = auth.uid()
    ),
    'unclaimed', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name)
                       order by m.created_at)
      from public.group_members m
      where m.group_id = v_group.id and m.user_id is null
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', m.display_name, 'claimed', m.user_id is not null)
                       order by m.created_at)
      from public.group_members m
      where m.group_id = v_group.id
    ), '[]'::jsonb)
  );
end;
$$;

-- Uneix-se a un grup amb el token: reclama un membre existent
-- (p_member_id) o en crea un de nou amb p_new_name.
create or replace function public.join_group(
  p_token text, p_member_id uuid default null, p_new_name text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_group public.groups%rowtype;
  v_member public.group_members%rowtype;
  v_name text := trim(coalesce(p_new_name, ''));
begin
  if auth.uid() is null then raise exception 'Cal iniciar sessió'; end if;
  select * into v_group from public.groups where invite_token = p_token;
  if not found then raise exception 'Invitació no vàlida o caducada'; end if;

  -- Ja en sóc membre: no duplicar.
  select * into v_member from public.group_members
  where group_id = v_group.id and user_id = auth.uid();
  if found then return v_group.id; end if;

  if p_member_id is not null then
    select * into v_member from public.group_members
    where id = p_member_id and group_id = v_group.id
    for update;
    if not found then raise exception 'Aquest membre no és del grup'; end if;
    if v_member.user_id is not null then
      raise exception 'Aquest nom ja està reclamat per una altra persona';
    end if;
    update public.group_members
    set user_id = auth.uid(), claimed_at = now()
    where id = v_member.id;
    v_name := v_member.display_name;
  else
    if v_name = '' then
      select display_name into v_name from public.profiles where id = auth.uid();
    end if;
    if coalesce(v_name, '') = '' then raise exception 'Escriu el teu nom'; end if;
    insert into public.group_members (group_id, user_id, display_name, claimed_at)
    values (v_group.id, auth.uid(), v_name, now());
  end if;

  insert into public.profiles (id, display_name) values (auth.uid(), v_name)
  on conflict (id) do nothing;

  return v_group.id;
end;
$$;

-- Regenera el token d'invitació (només el propietari). L'enllaç antic
-- deixa de funcionar a l'instant.
create or replace function public.regenerate_invite(p_group_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_token text;
begin
  if not public.is_group_owner(p_group_id) then
    raise exception 'Només qui ha creat el grup pot regenerar la invitació';
  end if;
  v_token := encode(gen_random_bytes(18), 'hex');
  update public.groups set invite_token = v_token where id = p_group_id;
  return v_token;
end;
$$;

-- Afegeix un membre encara sense dispositiu (placeholder reclamable).
create or replace function public.add_member(p_group_id uuid, p_name text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'No ets membre d''aquest grup';
  end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Falta el nom'; end if;
  insert into public.group_members (group_id, display_name)
  values (p_group_id, trim(p_name))
  returning id into v_id;
  return v_id;
end;
$$;

-- Treu un membre: el propietari pot treure qualsevol (excepte ell mateix);
-- qualsevol pot sortir ell mateix. Bloquejat si té despeses/pagaments.
create or replace function public.remove_member(p_group_id uuid, p_member_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_member public.group_members%rowtype;
begin
  select * into v_member from public.group_members
  where id = p_member_id and group_id = p_group_id;
  if not found then raise exception 'Membre no trobat'; end if;
  if v_member.role = 'owner' then
    raise exception 'No es pot treure qui ha creat el grup';
  end if;
  if not (public.is_group_owner(p_group_id) or v_member.user_id = auth.uid()) then
    raise exception 'Només qui ha creat el grup pot treure membres';
  end if;
  if exists (select 1 from public.expenses
             where payer_member_id = p_member_id)
     or exists (select 1 from public.expense_sharers where member_id = p_member_id)
     or exists (select 1 from public.settlements
                where from_member_id = p_member_id or to_member_id = p_member_id) then
    raise exception 'No es pot treure: participa en despeses o pagaments del grup';
  end if;
  delete from public.group_members where id = p_member_id;
end;
$$;

-- Canvia el nom d'un membre sense reclamar (qualsevol membre del grup).
create or replace function public.rename_member(p_member_id uuid, p_name text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_member public.group_members%rowtype;
begin
  select * into v_member from public.group_members where id = p_member_id;
  if not found then raise exception 'Membre no trobat'; end if;
  if v_member.user_id is not null then
    raise exception 'Aquesta persona ja té el seu dispositiu; només ella es pot canviar el nom';
  end if;
  if not public.is_group_member(v_member.group_id) then
    raise exception 'No ets membre d''aquest grup';
  end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Falta el nom'; end if;
  update public.group_members set display_name = trim(p_name) where id = p_member_id;
end;
$$;

-- Canvia el meu nom a tot arreu (perfil + files de membre meves).
create or replace function public.rename_me(p_name text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Cal iniciar sessió'; end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Falta el nom'; end if;
  insert into public.profiles (id, display_name) values (auth.uid(), trim(p_name))
  on conflict (id) do update set display_name = excluded.display_name;
  update public.group_members set display_name = trim(p_name)
  where user_id = auth.uid();
end;
$$;

-- Desa una despesa i els seus compartidors en una sola transacció.
create or replace function public.save_expense(
  p_expense_id uuid,
  p_group_id uuid,
  p_description text,
  p_amount_cents integer,
  p_date date,
  p_category text,
  p_payer_member_id uuid,
  p_sharer_member_ids uuid[]
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_sharer uuid;
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'No ets membre d''aquest grup';
  end if;
  if not public.member_in_group(p_payer_member_id, p_group_id) then
    raise exception 'Qui paga no és membre del grup';
  end if;
  if p_sharer_member_ids is null or array_length(p_sharer_member_ids, 1) is null then
    raise exception 'Cal almenys una persona que comparteixi la despesa';
  end if;
  foreach v_sharer in array p_sharer_member_ids loop
    if not public.member_in_group(v_sharer, p_group_id) then
      raise exception 'Algun compartidor no és membre del grup';
    end if;
  end loop;

  if p_expense_id is null then
    insert into public.expenses
      (group_id, description, amount_cents, date, category, payer_member_id, created_by)
    values
      (p_group_id, trim(p_description), p_amount_cents, p_date, p_category,
       p_payer_member_id, auth.uid())
    returning id into v_id;
  else
    update public.expenses
    set description = trim(p_description), amount_cents = p_amount_cents,
        date = p_date, category = p_category,
        payer_member_id = p_payer_member_id, updated_at = now()
    where id = p_expense_id and group_id = p_group_id
    returning id into v_id;
    if v_id is null then raise exception 'Despesa no trobada'; end if;
    delete from public.expense_sharers where expense_id = v_id;
  end if;

  insert into public.expense_sharers (expense_id, member_id)
  select v_id, unnest(p_sharer_member_ids)
  on conflict do nothing;

  return v_id;
end;
$$;

revoke all on function public.create_group(text, text, date, text) from public, anon;
revoke all on function public.get_invite_preview(text) from public, anon;
revoke all on function public.join_group(text, uuid, text) from public, anon;
revoke all on function public.regenerate_invite(uuid) from public, anon;
revoke all on function public.add_member(uuid, text) from public, anon;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
revoke all on function public.rename_member(uuid, text) from public, anon;
revoke all on function public.rename_me(text) from public, anon;
revoke all on function public.save_expense(uuid, uuid, text, integer, date, text, uuid, uuid[]) from public, anon;

grant execute on function public.create_group(text, text, date, text) to authenticated;
grant execute on function public.get_invite_preview(text) to authenticated;
grant execute on function public.join_group(text, uuid, text) to authenticated;
grant execute on function public.regenerate_invite(uuid) to authenticated;
grant execute on function public.add_member(uuid, text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.rename_member(uuid, text) to authenticated;
grant execute on function public.rename_me(text) to authenticated;
grant execute on function public.save_expense(uuid, uuid, text, integer, date, text, uuid, uuid[]) to authenticated;

-- ------------------------------------------------------------- temps real
do $$
begin
  begin
    alter publication supabase_realtime add table public.groups;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.group_members;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.expenses;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.expense_sharers;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.settlements;
  exception when duplicate_object then null;
  end;
end $$;
