-- 2026-12-02 修正：部署時同步港口清單失敗（permission denied for table ports）
-- 已經執行過 setup.sql 的話，只要再執行這一段。重複執行也安全。
grant select, insert, update on public.ports to service_role;
