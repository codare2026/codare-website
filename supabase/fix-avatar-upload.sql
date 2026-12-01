-- 2026-12-02 修正：大頭照上傳失敗（覆蓋舊照片需要「讀取」權限）
-- 已經執行過 setup.sql 的話，只要再執行這一段。重複執行也安全。
drop policy if exists "avatars: read own" on storage.objects;
create policy "avatars: read own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
select policyname from pg_policies where tablename = 'objects' and policyname like 'avatars:%';
