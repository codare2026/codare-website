-- 口袋營養獅・新編輯後台（/admin/）資料庫設定
-- 先執行過 setup.sql，再到 Supabase → SQL Editor 貼上整份執行一次。重複執行也安全。
--
-- 營養師用跟會員一樣的 Email 帳號登入；在 staff 表裡的人才進得了後台。
--   owner＝管理者（可以設定誰是營養師）、editor＝營養師（可以改所有內容）。
-- 文章、團隊、靠港紀錄、跑馬燈、活動、合作夥伴都存在這裡；網站部署時會把它們抓下來做成網頁。

-- ═══════════ 一、營養師名單 ═══════════
create table if not exists public.staff (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'editor' check (role in ('owner', 'editor')),
  created_at timestamptz not null default now()
);
alter table public.staff enable row level security;
revoke all on public.staff from anon, authenticated;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid())
$$;
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid() and role = 'owner')
$$;
grant execute on function public.is_staff(), public.is_owner() to authenticated;

drop policy if exists "staff: staff read" on public.staff;
create policy "staff: staff read" on public.staff for select to authenticated using (public.is_staff());
grant select on public.staff to authenticated;

-- ═══════════ 二、內容 ═══════════
-- 文章（articles）、靠港紀錄（events）、營養師（team）：一篇一列，data＝欄位，body＝內文
create table if not exists public.cms_entries (
  collection text not null check (collection in ('articles', 'events', 'team', 'resources')),
  slug       text not null check (slug ~ '^[a-z0-9-]+$'),
  data       jsonb not null default '{}'::jsonb,
  body       text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  primary key (collection, slug)
);
-- 跑馬燈（announcements）、活動橫幅與彈窗（promo）、合作夥伴（partners）：一個設定一列
create table if not exists public.cms_docs (
  key        text primary key check (key in ('announcements', 'promo', 'partners')),
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.cms_entries enable row level security;
alter table public.cms_docs enable row level security;
revoke all on public.cms_entries, public.cms_docs from anon, authenticated;
grant select, insert, update, delete on public.cms_entries, public.cms_docs to authenticated;
grant select, insert, update, delete on public.cms_entries, public.cms_docs to service_role;

drop policy if exists "cms_entries: staff" on public.cms_entries;
create policy "cms_entries: staff" on public.cms_entries for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists "cms_docs: staff" on public.cms_docs;
create policy "cms_docs: staff" on public.cms_docs for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create or replace function public.cms_stamp()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
drop trigger if exists cms_entries_stamp on public.cms_entries;
create trigger cms_entries_stamp before insert or update on public.cms_entries for each row execute function public.cms_stamp();
drop trigger if exists cms_docs_stamp on public.cms_docs;
create trigger cms_docs_stamp before insert or update on public.cms_docs for each row execute function public.cms_stamp();

-- ═══════════ 三、後台上傳的圖片與短影片 ═══════════
-- 圖片在後台就會先壓縮；影片上限 50 MB（長影片請放 IG／YouTube 再貼連結）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cms', 'cms', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = true, file_size_limit = 52428800,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm'];

drop policy if exists "cms files: staff read" on storage.objects;
create policy "cms files: staff read" on storage.objects for select to authenticated
  using (bucket_id = 'cms' and public.is_staff());
drop policy if exists "cms files: staff upload" on storage.objects;
create policy "cms files: staff upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'cms' and public.is_staff());
drop policy if exists "cms files: staff replace" on storage.objects;
create policy "cms files: staff replace" on storage.objects for update to authenticated
  using (bucket_id = 'cms' and public.is_staff());
drop policy if exists "cms files: staff delete" on storage.objects;
create policy "cms files: staff delete" on storage.objects for delete to authenticated
  using (bucket_id = 'cms' and public.is_staff());

-- ═══════════ 四、會員管理 ═══════════
-- 營養師看得到全部會員（含 Email、章數）；只有管理者能設定誰是營養師。
create or replace function public.admin_members()
returns table (id uuid, email text, member_no text, nickname text, goals text[], created_at timestamptz,
               last_sign_in_at timestamptz, stamps int, level int, staff_role text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'not_staff'; end if;
  return query
  select m.id, u.email::text, m.member_no, m.nickname, m.goals, m.created_at, u.last_sign_in_at,
         (select count(*)::int from stamps s where s.member_id = m.id),
         passport_level(
           (select count(*)::int from stamps s where s.member_id = m.id),
           coalesce((select jsonb_object_agg(x.ocean, x.n) from (select s.ocean, count(*)::int n from stamps s
                     where s.member_id = m.id and s.kind = 'port' group by s.ocean) x), '{}'::jsonb)),
         (select st.role from staff st where st.user_id = m.id)
  from members m join auth.users u on u.id = m.id
  order by m.created_at desc;
end;
$$;
revoke all on function public.admin_members() from public, anon;
grant execute on function public.admin_members() to authenticated;

create or replace function public.set_staff_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'not_owner'; end if;
  if p_user = auth.uid() then raise exception 'not_yourself'; end if;
  if p_role is null or p_role = '' then
    delete from staff where user_id = p_user;
  elsif p_role in ('owner', 'editor') then
    insert into staff (user_id, role) values (p_user, p_role)
    on conflict (user_id) do update set role = excluded.role;
  else
    raise exception 'bad_role';
  end if;
end;
$$;
revoke all on function public.set_staff_role(uuid, text) from public, anon;
grant execute on function public.set_staff_role(uuid, text) to authenticated;

-- ═══════════ 五、改了內容就自動更新網站 ═══════════
-- 內容一有變動，就請 GitHub 重新部署網站（約 2～3 分鐘上線）。
-- 需要一把 GitHub 鑰匙，存在 Supabase Vault 的 github_deploy_token（見 docs/admin-setup.md）。
-- 沒設定鑰匙也沒關係：網站每小時本來就會自動更新一次。
create extension if not exists pg_net with schema extensions;

create or replace function public.cms_request_deploy()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  token text;
begin
  select decrypted_secret into token from vault.decrypted_secrets where name = 'github_deploy_token' limit 1;
  if token is null then return null; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/codare2026/codare-website/actions/workflows/deploy.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'User-Agent', 'codare-cms',
      'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main')
  );
  return null;
exception when others then
  return null; -- a failed deploy request must never block saving
end;
$$;
drop trigger if exists cms_entries_deploy on public.cms_entries;
create trigger cms_entries_deploy after insert or update or delete on public.cms_entries
  for each statement execute function public.cms_request_deploy();
drop trigger if exists cms_docs_deploy on public.cms_docs;
create trigger cms_docs_deploy after insert or update or delete on public.cms_docs
  for each statement execute function public.cms_request_deploy();

-- 後台用來顯示「幾分鐘後上線」還是「一小時內上線」
create or replace function public.cms_deploy_ready()
returns boolean language sql stable security definer set search_path = public as $$
  select is_staff() and exists (select 1 from vault.decrypted_secrets where name = 'github_deploy_token')
$$;
revoke all on function public.cms_deploy_ready() from public, anon;
grant execute on function public.cms_deploy_ready() to authenticated;

-- ═══════════ 六、把第一位會員（學員編號 CD-0001，也就是你）設成管理者 ═══════════
insert into public.staff (user_id, role)
select id, 'owner' from public.members where member_no = 'CD-0001'
on conflict (user_id) do update set role = 'owner';

-- ═══════════ 確認結果 ═══════════
-- 應該看到：staff、cms_entries、cms_docs、cms（圖片空間）、owner（你）
select tablename as installed from pg_tables where schemaname = 'public' and tablename in ('staff', 'cms_entries', 'cms_docs')
union all select id from storage.buckets where id = 'cms'
union all select role from public.staff where role = 'owner';

-- ═══════════ 講義下載（會員限定 PDF，內容同 supabase/handouts.sql）═══════════
alter table public.cms_entries drop constraint if exists cms_entries_collection_check;
alter table public.cms_entries add constraint cms_entries_collection_check
  check (collection in ('articles', 'events', 'team', 'resources'));
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('handouts', 'handouts', false, 31457280, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 31457280, allowed_mime_types = array['application/pdf'];

-- 會員（有登入的人）可以下載
drop policy if exists "handouts: members read" on storage.objects;
create policy "handouts: members read" on storage.objects for select to authenticated
  using (bucket_id = 'handouts');
-- 只有後台的營養師可以上傳、替換、刪除
drop policy if exists "handouts: staff upload" on storage.objects;
create policy "handouts: staff upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'handouts' and public.is_staff());
drop policy if exists "handouts: staff replace" on storage.objects;
create policy "handouts: staff replace" on storage.objects for update to authenticated
  using (bucket_id = 'handouts' and public.is_staff());
drop policy if exists "handouts: staff delete" on storage.objects;
create policy "handouts: staff delete" on storage.objects for delete to authenticated
  using (bucket_id = 'handouts' and public.is_staff());

-- 應該看到 handouts｜false｜31457280
