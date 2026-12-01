-- 口袋營養獅官網・會員資料（航海護照）
-- 專案：iqfnbwyjehwdbxptquyr（和陪跑系統同一個 Supabase）
-- 在 Supabase → SQL Editor 貼上整份執行一次即可；重複執行也安全。
--
-- 這份只建「官網會員」自己的資料表，完全不碰陪跑系統的 cd 表。
-- 帳號用 Supabase 內建的 Auth（Email＋密碼），密碼由 Supabase 加密保存，網站和營養師都看不到。
-- 每個會員只能讀、改自己的那一列（Row Level Security）。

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

-- ⑤ 確認結果：應該看到 members 表和 on_auth_user_created_member 觸發器
select 'members' as installed from pg_tables where schemaname = 'public' and tablename = 'members'
union all
select tgname from pg_trigger where tgname = 'on_auth_user_created_member';
