-- Shop Sales Book: initial schema.
-- One shared database for every shop. Every row that belongs to a shop carries shop_id,
-- and row-level security (RLS) lets a signed-in user reach only the shops they are a member of.
-- Customers (not signed in) never touch tables directly: they use the get_public_menu,
-- place_qr_order and get_qr_order functions, which check and price everything on the server.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (char_length(name) between 1 and 60),
  accent text not null default '#0e6a5b' check (accent ~ '^#[0-9a-fA-F]{6}$'),
  currency text not null default '₹' check (char_length(currency) between 1 and 4),
  table_count int not null default 6 check (table_count between 0 and 200),
  qr_ordering boolean not null default true,
  -- delivery-app settings: {"zomato":{"fee":25,"markup":10},"swiggy":{...}}
  channels jsonb not null default '{"zomato":{"fee":0,"markup":0},"swiggy":{"fee":0,"markup":0}}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.shop_members (
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);

-- Menu items and add-ons live in one table; is_addon marks an add-on (extra cheese, etc.).
create table public.items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  section text not null default '' check (char_length(section) <= 40),
  price numeric(10, 2) not null default 0 check (price >= 0),
  flavours text[] not null default '{}',          -- same price, customer picks one
  sizes jsonb not null default '[]'::jsonb,        -- [{"name":"Small","price":90}, ...] each with its own price
  is_addon boolean not null default false,
  addon_ids uuid[] not null default '{}',          -- add-ons offered on this item
  visible boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index items_shop_idx on public.items (shop_id);

-- Orders keep their lines as JSON, copying name and price at the time of sale,
-- so editing or deleting a menu item never changes past sales.
-- line: {"item_id","name","price","size","flavour","addons":[{"id","name","price"}],"qty"}
create table public.orders (
  id uuid primary key default gen_random_uuid(),  -- the app sends its own id so offline retries never duplicate
  shop_id uuid not null references public.shops (id) on delete cascade,
  day date not null,
  day_no int not null,
  created_at timestamptz not null default now(),
  channel text not null check (channel in ('counter', 'qr', 'zomato', 'swiggy', 'phone')),
  table_no int,
  customer_name text check (customer_name is null or char_length(customer_name) <= 40),
  ref text check (ref is null or char_length(ref) <= 30),
  payment_method text not null default 'cash' check (payment_method in ('cash', 'upi')),
  payment_status text not null default 'paid' check (payment_status in ('paid', 'pending')),
  status text not null default 'placed' check (status in ('placed', 'void')),
  seen boolean not null default true,              -- false until the owner acknowledges a QR order
  total numeric(10, 2) not null default 0 check (total >= 0),
  fee_pct numeric(5, 2) not null default 0 check (fee_pct between 0 and 100),
  lines jsonb not null default '[]'::jsonb,
  view_token uuid not null default gen_random_uuid() -- lets the customer who placed a QR order see its status
);
create index orders_shop_day_idx on public.orders (shop_id, day);
create index orders_shop_created_idx on public.orders (shop_id, created_at);

create table public.feedback (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  message text not null check (char_length(message) between 1 and 2000),
  page text check (page is null or char_length(page) <= 60),
  created_at timestamptz not null default now()
);

-- Usage events: app opened, order saved, report viewed... one row each.
create table public.events (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 40),
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index events_shop_created_idx on public.events (shop_id, created_at);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from profiles where id = auth.uid()), false)
$$;

create function public.is_member(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shop_members where shop_id = s and user_id = auth.uid())
      or public.is_platform_admin()
$$;

-- New sign-ups get a profile row.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Every order gets its shop-local (India) day and a running number for that day.
create function public.orders_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- orders saved offline keep the time they were taken, but never a time in the future
  if new.created_at is null or new.created_at > now() + interval '5 minutes' then
    new.created_at := now();
  end if;
  new.day := (new.created_at at time zone 'Asia/Kolkata')::date;
  perform pg_advisory_xact_lock(hashtextextended(new.shop_id::text || new.day::text, 0));
  select coalesce(max(day_no), 0) + 1 into new.day_no
    from orders where shop_id = new.shop_id and day = new.day;
  return new;
end $$;

create trigger orders_number before insert on public.orders
  for each row execute function public.orders_before_insert();

-- Owners and staff may not change which shop an order belongs to, its number or its token.
create function public.orders_before_update() returns trigger
language plpgsql as $$
begin
  new.id := old.id;
  new.shop_id := old.shop_id;
  new.day := old.day;
  new.day_no := old.day_no;
  new.view_token := old.view_token;
  return new;
end $$;

create trigger orders_lock_keys before update on public.orders
  for each row execute function public.orders_before_update();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.items enable row level security;
alter table public.orders enable row level security;
alter table public.feedback enable row level security;
alter table public.events enable row level security;

create policy "own profile" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_platform_admin());

create policy "members read shop" on public.shops for select to authenticated
  using (public.is_member(id));
create policy "members update shop" on public.shops for update to authenticated
  using (public.is_member(id)) with check (public.is_member(id));

create policy "read memberships" on public.shop_members for select to authenticated
  using (user_id = auth.uid() or public.is_member(shop_id));

create policy "members read items" on public.items for select to authenticated
  using (public.is_member(shop_id));
create policy "members add items" on public.items for insert to authenticated
  with check (public.is_member(shop_id));
create policy "members edit items" on public.items for update to authenticated
  using (public.is_member(shop_id)) with check (public.is_member(shop_id));
create policy "members delete items" on public.items for delete to authenticated
  using (public.is_member(shop_id));

create policy "members read orders" on public.orders for select to authenticated
  using (public.is_member(shop_id));
create policy "members add orders" on public.orders for insert to authenticated
  with check (public.is_member(shop_id));
create policy "members edit orders" on public.orders for update to authenticated
  using (public.is_member(shop_id)) with check (public.is_member(shop_id));

create policy "members send feedback" on public.feedback for insert to authenticated
  with check (public.is_member(shop_id) and user_id = auth.uid());
create policy "admins read feedback" on public.feedback for select to authenticated
  using (public.is_platform_admin() or user_id = auth.uid());

create policy "members log events" on public.events for insert to authenticated
  with check (public.is_member(shop_id) and user_id = auth.uid());
create policy "admins read events" on public.events for select to authenticated
  using (public.is_platform_admin());

-- Customers are anonymous: no direct table access at all.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------

-- A signed-in user creates a shop and becomes its owner.
create function public.create_shop(p_name text, p_slug text) returns public.shops
language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '28000'; end if;
  insert into shops (name, slug) values (trim(p_name), lower(trim(p_slug))) returning * into s;
  insert into shop_members (shop_id, user_id, role) values (s.id, auth.uid(), 'owner');
  return s;
end $$;

-- The public menu a customer sees after scanning a table QR code.
create function public.get_public_menu(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shop', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'accent', s.accent,
                               'currency', s.currency, 'table_count', s.table_count, 'qr_ordering', s.qr_ordering),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'section', i.section, 'price', i.price,
                                          'flavours', i.flavours, 'sizes', i.sizes, 'is_addon', i.is_addon,
                                          'addon_ids', i.addon_ids, 'sort', i.sort)
                       order by i.sort, i.name)
      from items i where i.shop_id = s.id and i.visible), '[]'::jsonb))
  from shops s where s.slug = lower(p_slug)
$$;

-- Places a customer's table order. Prices come from the menu, never from the customer.
create function public.place_qr_order(p_slug text, p_table int, p_name text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s shops;
  l jsonb;
  it items;
  ad items;
  addon_id text;
  qty int;
  base numeric;
  addon_sum numeric;
  size_name text;
  flav text;
  addons jsonb;
  out_lines jsonb := '[]'::jsonb;
  total numeric := 0;
  o orders;
begin
  select * into s from shops where slug = lower(p_slug);
  if s.id is null or not s.qr_ordering then raise exception 'This shop is not taking table orders'; end if;
  if p_table is null or p_table < 1 or p_table > s.table_count then raise exception 'Unknown table'; end if;
  p_name := trim(coalesce(p_name, ''));
  if char_length(p_name) < 1 or char_length(p_name) > 40 then raise exception 'Please enter your name'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 50 then
    raise exception 'Your order is empty';
  end if;
  -- simple flood guard: at most 15 orders from one table in 10 minutes
  if (select count(*) from orders where shop_id = s.id and table_no = p_table and channel = 'qr'
        and created_at > now() - interval '10 minutes') >= 15 then
    raise exception 'Too many orders from this table. Please ask at the counter.';
  end if;

  for l in select * from jsonb_array_elements(p_lines) loop
    select * into it from items
      where id = (l->>'item_id')::uuid and shop_id = s.id and visible and not is_addon;
    if it.id is null then raise exception 'An item in your order is no longer available'; end if;

    qty := coalesce((l->>'qty')::int, 0);
    if qty < 1 or qty > 50 then raise exception 'Invalid quantity'; end if;

    size_name := nullif(l->>'size', '');
    if jsonb_array_length(it.sizes) > 0 then
      select (sz->>'price')::numeric into base from jsonb_array_elements(it.sizes) sz where sz->>'name' = size_name;
      if base is null then raise exception 'Please pick a size for %', it.name; end if;
    else
      size_name := null;
      base := it.price;
    end if;

    flav := nullif(l->>'flavour', '');
    if cardinality(it.flavours) > 0 then
      if flav is null or not (flav = any (it.flavours)) then raise exception 'Please pick a flavour for %', it.name; end if;
    else
      flav := null;
    end if;

    addons := '[]'::jsonb;
    addon_sum := 0;
    for addon_id in select jsonb_array_elements_text(coalesce(l->'addon_ids', '[]'::jsonb)) loop
      select * into ad from items
        where id = addon_id::uuid and shop_id = s.id and is_addon and visible and id = any (it.addon_ids);
      if ad.id is null then raise exception 'An extra in your order is no longer available'; end if;
      addons := addons || jsonb_build_object('id', ad.id, 'name', ad.name, 'price', ad.price);
      addon_sum := addon_sum + ad.price;
    end loop;

    total := total + (base + addon_sum) * qty;
    out_lines := out_lines || jsonb_build_object(
      'item_id', it.id, 'name', it.name, 'price', base,
      'size', size_name, 'flavour', flav, 'addons', addons, 'qty', qty);
  end loop;

  insert into orders (shop_id, channel, table_no, customer_name, payment_method, payment_status, seen, total, lines)
  values (s.id, 'qr', p_table, p_name, 'cash', 'pending', false, round(total, 2), out_lines)
  returning * into o;

  return jsonb_build_object('id', o.id, 'day_no', o.day_no, 'view_token', o.view_token, 'total', o.total);
end $$;

-- A customer checks the status of the order they placed.
create function public.get_qr_order(p_id uuid, p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', o.id, 'day_no', o.day_no, 'total', o.total, 'lines', o.lines,
                            'payment_status', o.payment_status, 'status', o.status, 'seen', o.seen,
                            'table_no', o.table_no, 'created_at', o.created_at,
                            'shop', jsonb_build_object('name', s.name, 'accent', s.accent, 'currency', s.currency, 'slug', s.slug))
  from orders o join shops s on s.id = o.shop_id
  where o.id = p_id and o.view_token = p_token
$$;

-- Platform admins: how each shop is doing.
create function public.admin_shop_stats() returns table (
  shop_id uuid, name text, slug text, created_at timestamptz, members bigint,
  orders_today bigint, orders_7d bigint, active_days_7d bigint, last_order_at timestamptz,
  events_7d bigint, feedback_count bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query
  select s.id, s.name, s.slug, s.created_at,
    (select count(*) from shop_members m where m.shop_id = s.id),
    (select count(*) from orders o where o.shop_id = s.id and o.status = 'placed'
       and o.day = (now() at time zone 'Asia/Kolkata')::date),
    (select count(*) from orders o where o.shop_id = s.id and o.status = 'placed'
       and o.created_at > now() - interval '7 days'),
    (select count(distinct o.day) from orders o where o.shop_id = s.id
       and o.created_at > now() - interval '7 days'),
    (select max(o.created_at) from orders o where o.shop_id = s.id),
    (select count(*) from events e where e.shop_id = s.id and e.created_at > now() - interval '7 days'),
    (select count(*) from feedback f where f.shop_id = s.id)
  from shops s
  order by s.created_at desc;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function public.is_member(uuid), public.is_platform_admin() to authenticated;
grant execute on function public.create_shop(text, text), public.admin_shop_stats() to authenticated;
grant execute on function public.get_public_menu(text), public.place_qr_order(text, int, text, jsonb),
  public.get_qr_order(uuid, uuid) to anon, authenticated;

-- Live new-order alerts for the owner app.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;
