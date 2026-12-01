-- 口袋營養獅官網・蓋章與等級（航海護照）
-- 先執行過 01-members.sql，再到 Supabase → SQL Editor 貼上整份執行一次；重複執行也安全。
--
-- 規則（docs/redesign-plan.md）：
-- - 文章下面的題目全部答完（不用全對）＝這個港口插旗＝一個章；同一個港口只算一次。
-- - 講座現場掃 QR Code＝講座章，也算進升級（講座功能之後再加，表格先留好）。
-- - 章怎麼算、等級怎麼升，全部在資料庫這邊算，網頁沒辦法自己幫自己加章。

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

-- ② 章
create table if not exists public.stamps (
  id         bigserial primary key,
  member_id  uuid not null references public.members (id) on delete cascade,
  kind       text not null default 'port' check (kind in ('port', 'lecture')),
  ref        text not null,                   -- 港口：文章網址；講座：講座代碼
  ocean      text,                            -- 港口章才有
  label      text not null,                   -- 蓋在護照上的字（港名／講座名）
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

-- ⑤ 蓋港口章：題目要全部答完（每題都有作答，不用全對）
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

-- ⑥ 確認結果：應該看到 ports、stamps 兩張表
select tablename as installed from pg_tables where schemaname = 'public' and tablename in ('ports', 'stamps');
