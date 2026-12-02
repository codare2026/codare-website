# 新編輯後台：設定清單

新後台網址：<https://codaredietitian.com/admin/>

- 營養師用**官網航海護照的帳號**（Email＋密碼）登入，不需要 GitHub。
- 可以編輯：文章（含小測驗、排程上架）、跑馬燈、首頁活動橫幅／彈窗、靠港紀錄、合作夥伴、營養師團隊、會員管理。
- 存檔後網站會自動更新，所有營養師的修改都直接上線。
- 頁面上的固定文字（首頁標語、按鈕文字等）請跟 Claude 說要改什麼。

---

## ☐ 1. 建立後台的資料表（必做）

Supabase → **SQL Editor** → **New query**，把 `supabase/cms.sql` 整份貼上，按 **Run**。

最後結果應該看到：`staff`、`cms_entries`、`cms_docs`、`cms`、`owner`。
`owner` 那一列代表你（學員編號 CD-0001）已經是管理者。

### 1-1. 讓後台可以上傳短影片

如果 cms.sql 是 2026/12/2 之前跑的，再跑一次 `supabase/fix-cms-video.sql`（貼上 → Run），最後看到 `cms｜52428800` 就好。

## ☐ 2. 讓網站「存檔後幾分鐘就更新」（建議）

不做這步也可以用：網站每小時會自動更新一次。做了之後，存檔大約 3 分鐘就上線。

**A. 在 GitHub 產生一把只能「重新部署網站」的鑰匙**

1. 打開 <https://github.com/settings/personal-access-tokens/new>（用 codare2026 帳號）。
2. **Token name**：`codare 後台部署`
3. **Expiration**：選 **1 year**（一年後要換新的，Claude 會提醒）。
4. **Repository access**：選 **Only select repositories** → 選 `codare2026/codare-website`。
5. **Permissions** → **Repository permissions** → **Actions** 改成 **Read and write**（其他都不用動）。
6. 按 **Generate token**，複製那串 `github_pat_...`。⚠️ 不要貼給任何人，包括 Claude。

**B. 存進 Supabase**

Supabase → **SQL Editor** → New query，貼上下面這行，把 `貼上鑰匙` 換成剛剛複製的那串（保留前後的單引號），按 Run：

```sql
select vault.create_secret('貼上鑰匙', 'github_deploy_token');
```

## ☐ 3. 推上官網

GitHub Desktop → **Push origin**。
第一次部署時，網站會自動把現有的文章、團隊、跑馬燈、活動、合作夥伴**搬進新後台**（只會搬一次）。

## ☐ 4. 登入看看

打開 <https://codaredietitian.com/admin/>，用你的航海護照帳號登入，應該會看到所有文章。

## ☐ 5. 開通其他營養師

1. 請營養師先到 <https://codaredietitian.com/login/#signup> 註冊航海護照。
2. 你到後台 **會員管理**，找到他，把「權限」改成 **營養師**。
3. 他重新整理 `/admin/` 就能進來了。

---

## 小提醒

- 搬家之後，文章等內容以**後台為準**；repo 裡 `src/articles/` 那些檔案只是備份，改了也不會生效。
- 刪除文章沒辦法復原，不確定的話先勾「先隱藏」。
- 每個上傳圖片的地方都有建議尺寸；上傳時後台會自動縮小壓縮（封面約 220 KB、內文照片約 180 KB、Logo 約 50 KB），網站才跑得快。
- 影片上限 50 MB。比較長的影片請先發在 IG 或 YouTube，再把網址貼進「影片與 IG 貼文」。
- 按鈕會寫清楚存了會怎樣：「發布」＝馬上上線、「排程發布」＝到時間才上線、「儲存（先不公開）」＝網站看不到。
