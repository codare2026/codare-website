-- 講義下載：PDF 放在不公開的 handouts 空間，只有登入的航海護照會員拿得到下載連結。
-- 在 Supabase → SQL Editor 貼上全部、按 Run。重複執行也安全。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('handouts', 'handouts', false, 31457280, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 31457280, allowed_mime_types = array['application/pdf'];

-- 後台可以存「講義下載」的項目（原本只允許文章、活動、團隊）
alter table public.cms_entries drop constraint if exists cms_entries_collection_check;
alter table public.cms_entries add constraint cms_entries_collection_check
  check (collection in ('articles', 'events', 'team', 'resources'));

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
select id, public, file_size_limit from storage.buckets where id = 'handouts';
