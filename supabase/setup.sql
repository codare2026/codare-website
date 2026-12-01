-- 口袋營養獅官網・航海護照資料庫設定（全部在這一份）
-- 專案：iqfnbwyjehwdbxptquyr（和陪跑系統同一個 Supabase）
-- 到 Supabase → SQL Editor → New query，把整份貼上，按 Run。重複執行也安全。
--
-- 這份只建「官網會員」自己的東西，完全不碰陪跑系統的 cd 表。
-- 帳號用 Supabase 內建的 Auth（Email＋密碼），密碼由 Supabase 加密保存，網站和營養師都看不到。
-- 每個會員只能讀、改自己的資料（Row Level Security）。

-- ═══════════ 一、會員資料 ═══════════
-- ① 學員編號：CD-0001、CD-0002…
create sequence if not exists public.member_no_seq start 1;

-- ② 會員資料
create table if not exists public.members (
  id          uuid primary key references auth.users (id) on delete cascade,
  member_no   text not null unique default ('CD-' || lpad(nextval('public.member_no_seq')::text, 4, '0')),
  nickname    text not null check (char_length(nickname) between 1 and 20),
  goals       text[] not null default '{}'
              check (cardinality(goals) between 1 and 3
                     and goals <@ array['daily', 'body', 'sport', 'supplement', 'culture']),
  pledge      text check (pledge is null or char_length(pledge) <= 60),
  birth_month smallint check (birth_month is null or birth_month between 1 and 12),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.members enable row level security;

-- 只看得到、改得到自己
drop policy if exists "members: read own" on public.members;
create policy "members: read own" on public.members
  for select to authenticated using (id = auth.uid());

drop policy if exists "members: update own" on public.members;
create policy "members: update own" on public.members
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- 會員只能改這四個欄位；學員編號、建立時間由資料庫決定
revoke all on public.members from anon, authenticated;
grant select on public.members to authenticated;
grant update (nickname, goals, pledge, birth_month) on public.members to authenticated;

-- ③ 註冊時自動建立會員資料（暱稱、學習目標等從註冊表單帶進來）
create or replace function public.handle_new_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  g text[];
begin
  -- 只處理從官網註冊的帳號（表單會帶 source = 'website'）
  if m->>'source' is distinct from 'website' then
    return new;
  end if;

  select coalesce(array_agg(x), '{}') into g
  from (
    select distinct x from jsonb_array_elements_text(coalesce(m->'goals', '[]'::jsonb)) as x
    where x in ('daily', 'body', 'sport', 'supplement', 'culture')
    limit 3
  ) s;
  if cardinality(g) = 0 then g := array['daily']; end if;

  insert into public.members (id, nickname, goals, pledge, birth_month)
  values (
    new.id,
    left(coalesce(nullif(trim(m->>'nickname'), ''), '小海獅'), 20),
    g,
    nullif(left(trim(coalesce(m->>'pledge', '')), 60), ''),
    case when (m->>'birth_month') ~ '^(1[0-2]|[1-9])$' then (m->>'birth_month')::smallint end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_member on auth.users;
create trigger on_auth_user_created_member
after insert on auth.users
for each row execute function public.handle_new_member();

-- ④ 改資料時更新時間
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists members_touch on public.members;
create trigger members_touch before update on public.members
for each row execute function public.touch_updated_at();

-- ═══════════ 二、集章升級 ═══════════
-- 規則：文章下面的題目全部答完（不用全對）＝這個港口插旗＝一個章；同一個港口只算一次。
-- 講座現場掃 QR Code＝講座章，也算進升級。章怎麼算、等級怎麼升，全部在資料庫這邊算。

-- ① 港口清單：網站每次部署時自動同步（.github/workflows/deploy.yml 的 Sync ports 步驟）
create table if not exists public.ports (
  slug           text primary key,            -- 文章網址，例如 /articles/smart-carb-choice/
  ocean          text not null check (ocean in ('daily', 'body', 'sport', 'supplement', 'culture')),
  port_name      text not null,
  title          text not null,
  question_count smallint not null default 0 check (question_count >= 0),
  updated_at     timestamptz not null default now()
);
alter table public.ports enable row level security;
drop policy if exists "ports: public read" on public.ports;
create policy "ports: public read" on public.ports for select to anon, authenticated using (true);
revoke all on public.ports from anon, authenticated;
grant select on public.ports to anon, authenticated;
-- 部署時的同步程式（service_role）要能寫入港口清單
grant select, insert, update on public.ports to service_role;

-- ② 章
create table if not exists public.stamps (
  id         bigserial primary key,
  member_id  uuid not null references public.members (id) on delete cascade,
  kind       text not null default 'port' check (kind in ('port', 'lecture')),
  ref        text not null,                   -- 港口：文章網址；講座：講座代碼
  ocean      text,                            -- 港口章才有
  label      text not null,                   -- 印在護照上的字（港名／講座名）
  created_at timestamptz not null default now(),
  unique (member_id, kind, ref)
);
create index if not exists stamps_member_idx on public.stamps (member_id, created_at);
alter table public.stamps enable row level security;
drop policy if exists "stamps: read own" on public.stamps;
create policy "stamps: read own" on public.stamps for select to authenticated using (member_id = auth.uid());
revoke all on public.stamps from anon, authenticated;
grant select on public.stamps to authenticated;

-- ③ 等級：看章的總數；第 9 級另外要北冰洋、南冰洋各 ≥2，第 10 級要五大洋各 ≥2
create or replace function public.passport_level(total int, per_ocean jsonb)
returns int
language sql
immutable
as $$
  select case
    when total >= 80 and (select bool_and(coalesce((per_ocean->>o)::int, 0) >= 2)
                          from unnest(array['daily', 'body', 'sport', 'supplement', 'culture']) as o) then 10
    when total >= 60 and coalesce((per_ocean->>'body')::int, 0) >= 2
                     and coalesce((per_ocean->>'supplement')::int, 0) >= 2 then 9
    when total >= 45 then 8
    when total >= 32 then 7
    when total >= 22 then 6
    when total >= 14 then 5
    when total >= 8 then 4
    when total >= 4 then 3
    when total >= 1 then 2
    else 1
  end
$$;

-- ④ 我的護照：章、各洋章數、等級
create or replace function public.my_passport()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  per jsonb;
  total int;
begin
  if uid is null then return null; end if;
  select coalesce(jsonb_object_agg(ocean, n), '{}'::jsonb) into per
  from (select ocean, count(*)::int as n from stamps where member_id = uid and kind = 'port' group by ocean) s;
  select count(*)::int into total from stamps where member_id = uid;
  return jsonb_build_object(
    'total', total,
    'per_ocean', per,
    'level', passport_level(total, per),
    'stamps', coalesce((
      select jsonb_agg(jsonb_build_object('kind', kind, 'ref', ref, 'ocean', ocean, 'label', label, 'at', created_at) order by created_at)
      from stamps where member_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.my_passport() from public, anon;
grant execute on function public.my_passport() to authenticated;

-- ⑤ 集港口章：題目要全部答完（每題都有作答，不用全對）
create or replace function public.claim_port_stamp(p_slug text, p_answers int[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  p public.ports;
  added int;
  today int;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from members where id = uid) then raise exception 'no_member'; end if;

  select * into p from ports where slug = p_slug;
  if not found or p.question_count = 0 then raise exception 'unknown_port'; end if;
  if coalesce(array_length(p_answers, 1), 0) <> p.question_count
     or exists (select 1 from unnest(p_answers) a where a is null or a < 1 or a > 10) then
    raise exception 'not_finished';
  end if;

  -- 防洗章：一天最多 30 個港口章
  select count(*) into today from stamps
  where member_id = uid and kind = 'port' and created_at > now() - interval '1 day';
  if today >= 30 then raise exception 'too_many_today'; end if;

  insert into stamps (member_id, kind, ref, ocean, label)
  values (uid, 'port', p.slug, p.ocean, p.port_name)
  on conflict (member_id, kind, ref) do nothing;
  get diagnostics added = row_count;

  return my_passport() || jsonb_build_object('new_stamp', added > 0, 'port', p.port_name, 'ocean', p.ocean);
end;
$$;
revoke all on function public.claim_port_stamp(text, int[]) from public, anon;
grant execute on function public.claim_port_stamp(text, int[]) to authenticated;

-- ═══════════ 三、護照大頭照 ═══════════
-- 會員可以上傳一張照片放在護照上；沒上傳就用口袋營養獅的 Logo。
-- 照片放在 Storage 的 avatars 資料夾，每個人只能改自己的那一格；照片是公開的（顯示在護照上）。
-- 上傳時「覆蓋舊照片」需要讀、新增、修改三種權限，所以下面三條都要有。
alter table public.members add column if not exists avatar_path text
  check (avatar_path is null or char_length(avatar_path) <= 200);
grant update (avatar_path) on public.members to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "avatars: upload own" on storage.objects;
create policy "avatars: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars: read own" on storage.objects;
create policy "avatars: read own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars: replace own" on storage.objects;
create policy "avatars: replace own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars: delete own" on storage.objects;
create policy "avatars: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ═══════════ 確認結果 ═══════════
-- 應該看到 4 列：members、ports、stamps、avatars
select tablename as installed from pg_tables where schemaname = 'public' and tablename in ('members', 'ports', 'stamps')
union all
select id from storage.buckets where id = 'avatars';
