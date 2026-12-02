# 口袋營養獅 Co-Dare 官網 2.0

營養師寫給你的日常健康讀本。以文章為主角，健康陪跑計畫為輔。

- 網站：用 [Eleventy](https://www.11ty.dev/) 產生的靜態網站，放在 GitHub Pages
- 網址：https://codaredietitian.com
- 編輯後台：https://codaredietitian.com/admin/ ，營養師用官網航海護照的帳號登入（設定見 `docs/admin-setup.md`）
- 文章、團隊、靠港紀錄、跑馬燈、活動、合作夥伴存在 Supabase；每次部署時 `scripts/content.mjs` 會把它們寫回 `src/`，所以 repo 裡那些檔案只是備份
- 各頁面的固定文字（`src/_data/pages/`）、閱讀主題、聯絡方式直接改檔案

## 在自己電腦上預覽

```bash
npm install
npm start
```

打開 http://localhost:8765 就能看到網站，改檔案會自動重新整理。

## 上線設定（第一次）

1. **放上 GitHub**：用 GitHub Desktop 把這個資料夾發布成 `codare2026/codare-website`（公開 Public）。
2. **開啟 GitHub Pages**：儲存庫 Settings → Pages → Source 選「GitHub Actions」，Custom domain 填 `codaredietitian.com`。之後每次推送或在後台發布，`.github/workflows/deploy.yml` 都會自動建置並上線。
3. **後台資料庫**：照 `docs/admin-setup.md` 設定 Supabase。
4. 確認 `src/_data/site.json` 的 `url` 是正式網址（用在 SEO 與分享預覽）。

## 資料夾說明

```
src/
  articles/     文章（每篇一個 .md 檔）
  team/         營養師名單
  events/       活動花絮
  _data/        聯絡資訊、閱讀主題、合作夥伴、公告與宣傳
  _data/pages/  各頁面文字
  _includes/    版型
  assets/       CSS、JS、圖片（後台上傳的圖片在 assets/uploads）
  admin/        編輯後台（畫面在 assets/js/admin.js）
```
