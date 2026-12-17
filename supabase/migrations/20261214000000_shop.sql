-- CLEMENT 쇼핑몰: 회원 · 쿠폰 · 적립금 · 주문
-- 상품 · 배너는 GitHub(js/products.js, js/banners.js)에 있고, 여기에는 돈과 사람에 관한 것만 둔다.
-- 주문 생성 · 결제 승인 · 취소는 서버 함수(supabase/functions)만 할 수 있다. 브라우저는 읽기와 회원정보 수정만.

-- ------------------------------------------------------------------ 회원
create table public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  name        text not null default '',
  phone       text not null default '',
  marketing   boolean not null default false,
  points      integer not null default 0 check (points >= 0),
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------------------ 쿠폰
create table public.coupons (
  id            serial primary key,
  code          text unique not null,
  name          text not null,
  rate          numeric(4,3) not null default 0 check (rate >= 0 and rate < 1),  -- 0.1 = 10%
  amount        integer not null default 0 check (amount >= 0),                 -- 정액 할인 (원)
  min_order     integer not null default 0,
  max_discount  integer,                                                         -- 정률 할인 상한 (원)
  valid_days    integer not null default 30,
  first_order_only boolean not null default false,
  on_signup     boolean not null default false,   -- 가입하면 자동 지급
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

create table public.user_coupons (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles on delete cascade,
  coupon_id   integer not null references public.coupons,
  issued_at   timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  order_id    text
);
create index on public.user_coupons (user_id);

-- ------------------------------------------------------------------ 적립금 내역 (잔액은 profiles.points)
create table public.point_ledger (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles on delete cascade,
  delta       integer not null,
  reason      text not null,          -- signup · use · earn · refund · admin
  order_id    text,
  created_at  timestamptz not null default now()
);
create index on public.point_ledger (user_id);

-- ------------------------------------------------------------------ 주문
create table public.orders (
  id            text primary key,                          -- CL20261214-AB12CD
  user_id       uuid references public.profiles on delete set null,
  status        text not null default 'pending'
                check (status in ('pending', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'failed')),
  items         jsonb not null,                            -- [{id, name, size, qty, price, orig}]
  goods         integer not null,                          -- 정가 합계
  deal_off      integer not null default 0,
  coupon_off    integer not null default 0,
  point_used    integer not null default 0,
  total         integer not null check (total > 0),        -- 실제 결제 금액
  earn          integer not null default 0,                -- 배송 완료 때 적립
  user_coupon_id bigint references public.user_coupons,
  name          text not null,
  phone         text not null,
  zip           text not null default '',
  addr1         text not null,
  addr2         text not null default '',
  memo          text not null default '',
  gift          boolean not null default false,
  gift_msg      text not null default '',
  pay_method    text,
  payment_key   text unique,
  receipt_url   text,
  paid_at       timestamptz,
  carrier       text,
  tracking_no   text,
  shipped_at    timestamptz,
  delivered_at  timestamptz,
  cancelled_at  timestamptz,
  cancel_reason text,
  created_at    timestamptz not null default now()
);
create index on public.orders (user_id, created_at desc);
create index on public.orders (status, created_at desc);
create index on public.orders (paid_at);

-- ------------------------------------------------------------------ 도우미
create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

create function public.add_points(p_user uuid, p_delta integer, p_reason text, p_order text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_delta = 0 or p_user is null then return; end if;
  update public.profiles set points = points + p_delta where id = p_user;   -- check (points >= 0) 가 마이너스를 막는다
  insert into public.point_ledger (user_id, delta, reason, order_id) values (p_user, p_delta, p_reason, p_order);
end $$;

-- 가입하면 회원정보를 만들고, 가입 쿠폰과 가입 적립금을 준다
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  insert into public.profiles (id, name, phone, marketing)
  values (new.id,
          left(coalesce(new.raw_user_meta_data->>'name', ''), 20),
          left(coalesce(new.raw_user_meta_data->>'phone', ''), 20),
          coalesce((new.raw_user_meta_data->>'marketing')::boolean, false));
  for c in select * from public.coupons where on_signup and active loop
    insert into public.user_coupons (user_id, coupon_id, expires_at)
    values (new.id, c.id, now() + make_interval(days => c.valid_days));
  end loop;
  perform public.add_points(new.id, 10000, 'signup', null);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 결제 승인 뒤 한 번에: 주문 결제완료 · 쿠폰 사용 · 적립금 차감 (서버 함수만 호출)
create function public.finalize_order(p_order text, p_payment_key text, p_method text, p_receipt text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'order not found'; end if;
  if o.status <> 'pending' then return o; end if;
  update public.orders set status = 'paid', payment_key = p_payment_key, pay_method = p_method,
         receipt_url = p_receipt, paid_at = now()
   where id = p_order returning * into o;
  if o.user_coupon_id is not null then
    update public.user_coupons set used_at = now(), order_id = p_order where id = o.user_coupon_id;
  end if;
  if o.point_used > 0 then perform public.add_points(o.user_id, -o.point_used, 'use', p_order); end if;
  return o;
end $$;

-- 취소: 쓴 쿠폰 · 적립금을 돌려주고, 이미 적립했다면 회수 (결제 취소는 서버 함수가 먼저 PG사에 요청)
create function public.cancel_order(p_order text, p_reason text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'order not found'; end if;
  if o.status in ('cancelled', 'failed') then return o; end if;
  if o.status <> 'pending' then
    if o.user_coupon_id is not null then
      update public.user_coupons set used_at = null, order_id = null where id = o.user_coupon_id;
    end if;
    if o.point_used > 0 then perform public.add_points(o.user_id, o.point_used, 'refund', p_order); end if;
    if o.status = 'delivered' and o.earn > 0 then
      update public.profiles set points = greatest(0, points - o.earn) where id = o.user_id;
      insert into public.point_ledger (user_id, delta, reason, order_id) values (o.user_id, -o.earn, 'cancel_earn', p_order);
    end if;
  end if;
  update public.orders set status = case when o.status = 'pending' then 'failed' else 'cancelled' end,
         cancelled_at = now(), cancel_reason = p_reason
   where id = p_order returning * into o;
  return o;
end $$;

-- 관리자: 배송 단계 바꾸기 (배송 완료되면 적립금 지급)
create function public.admin_set_status(p_order text, p_status text, p_carrier text default null, p_tracking text default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_status not in ('paid', 'preparing', 'shipped', 'delivered') then raise exception 'bad status'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.status in ('pending', 'cancelled', 'failed') then raise exception 'order not payable state'; end if;
  if p_status = 'shipped' and (coalesce(p_carrier, o.carrier, '') = '' or coalesce(p_tracking, o.tracking_no, '') = '') then
    raise exception 'carrier and tracking required';
  end if;
  update public.orders set status = p_status,
         carrier = coalesce(nullif(p_carrier, ''), carrier),
         tracking_no = coalesce(nullif(p_tracking, ''), tracking_no),
         shipped_at = case when p_status = 'shipped' and shipped_at is null then now() else shipped_at end,
         delivered_at = case when p_status = 'delivered' and delivered_at is null then now() else delivered_at end
   where id = p_order returning * into o;
  if p_status = 'delivered' and o.earn > 0
     and not exists (select 1 from public.point_ledger where order_id = p_order and reason = 'earn') then
    perform public.add_points(o.user_id, o.earn, 'earn', p_order);
  end if;
  return o;
end $$;

-- 관리자: 매출 (결제된 주문, 취소 제외) — 한국 날짜 기준
create function public.admin_sales(p_from date, p_to date)
returns table (day date, orders bigint, revenue bigint, items bigint)
language sql stable security definer set search_path = public as $$
  select (paid_at at time zone 'Asia/Seoul')::date as day, count(*), sum(total)::bigint,
         sum((select sum((x->>'qty')::int) from jsonb_array_elements(items) x))::bigint
    from public.orders
   where public.is_admin() and paid_at is not null and status <> 'cancelled'
     and (paid_at at time zone 'Asia/Seoul')::date between p_from and p_to
   group by 1 order by 1;
$$;

-- ------------------------------------------------------------------ 권한 (RLS)
alter table public.profiles     enable row level security;
alter table public.coupons      enable row level security;
alter table public.user_coupons enable row level security;
alter table public.point_ledger enable row level security;
alter table public.orders       enable row level security;

create policy "본인 또는 관리자" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "본인 정보 수정" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated, anon;
grant update (name, phone, marketing) on public.profiles to authenticated;   -- 적립금 · 관리자 여부는 못 바꾼다

create policy "누구나 쿠폰 종류 보기" on public.coupons for select using (active or public.is_admin());
create policy "관리자 쿠폰 관리" on public.coupons for all using (public.is_admin()) with check (public.is_admin());

create policy "본인 쿠폰" on public.user_coupons for select using (user_id = auth.uid() or public.is_admin());
create policy "관리자 쿠폰 지급" on public.user_coupons for insert with check (public.is_admin());

create policy "본인 적립금 내역" on public.point_ledger for select using (user_id = auth.uid() or public.is_admin());

create policy "본인 주문" on public.orders for select using (user_id = auth.uid() or public.is_admin());
-- 주문 쓰기는 서버 함수(service role)와 위 관리자 함수로만

revoke execute on function public.finalize_order, public.cancel_order, public.add_points from public, anon, authenticated;

-- ------------------------------------------------------------------ 기본 쿠폰
insert into public.coupons (code, name, rate, valid_days, first_order_only, on_signup)
values ('WELCOME10', '첫 구매 10% 할인', 0.10, 30, true, true);
