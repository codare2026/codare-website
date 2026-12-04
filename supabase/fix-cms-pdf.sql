-- 讓後台可以上傳 PDF 講義（講義下載用）。重複執行也安全。
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm', 'application/pdf']
where id = 'cms';

-- 應該看到 cms｜52428800｜…application/pdf
select id, file_size_limit, allowed_mime_types from storage.buckets where id = 'cms';
