-- 讓後台可以上傳短影片（靠港紀錄用）。已經跑過 cms.sql 的話，再跑這份就好；重複執行也安全。
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm']
where id = 'cms';

-- 應該看到 cms｜52428800
select id, file_size_limit from storage.buckets where id = 'cms';
