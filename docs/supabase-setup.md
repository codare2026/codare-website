# 航海護照：Supabase 設定清單

專案：`iqfnbwyjehwdbxptquyr`（和陪跑系統同一個）。進後台：<https://supabase.com/dashboard/project/iqfnbwyjehwdbxptquyr>

照順序做，每一步做完打勾。全部做完大約 15 分鐘。

---

## ☐ 1. 建立資料表（必做）

1. 左邊選 **SQL Editor** → 右上 **New query**。
2. 打開專案裡的 `supabase/setup.sql`，全選複製，貼進去。
3. 按右下 **Run**。
4. 下面結果出現 **4 列**：`members`、`ports`、`stamps`、`avatars`，就成功了。

> 這份只新增官網會員用的東西，不會動到陪跑的資料。重複執行也沒關係。

## ☐ 2. 設定網址（必做）

左邊 **Authentication** → **URL Configuration**：

- **Site URL**：`https://codaredietitian.com`
- **Redirect URLs** → Add URL，加這兩個：
  - `https://codaredietitian.com/**`
  - `http://localhost:8765/**`（在電腦上預覽時用）

按 Save。

## ☐ 3. 打開 Email 註冊（必做）

左邊 **Authentication** → **Sign In / Providers**：

- 上面的 **Allow new users to sign up** 要打開。
- 點 **Email**：**Enable Email provider** 打開、**Confirm email** 打開。
- 如果有 **Minimum password length**，設成 **8**（和網站的規定一樣）。

按 Save。

## ☐ 4. 讓網站把文章清單同步到資料庫（必做，集章才會動）

1. Supabase 左邊 **Project Settings** → **API Keys**，找到 **service_role**（secret）那一組，按複製。
   ⚠️ 這組鑰匙權限很大：**不要**貼在網頁、聊天、LINE，也不要貼給 Claude。
2. 打開 GitHub 網站的 `codare2026/codare-website`。
3. **Settings** → 左邊 **Secrets and variables** → **Actions** → **New repository secret**。
4. **Name** 填 `SUPABASE_SERVICE_ROLE_KEY`，**Secret** 貼上剛剛複製的鑰匙 → **Add secret**。

改版上線後，網站每次部署都會自動把港口清單同步過去。

## ☐ 5. 確認信、重設密碼信改成中文＋驗證碼（必做）

網站現在是「輸入信裡的 6 位數驗證碼」開通，所以信裡一定要有驗證碼 `{{ .Token }}`。

左邊 **Authentication** → **Emails**（Templates 分頁）：

**Confirm signup**

- Subject：`你的口袋營養獅驗證碼：{{ .Token }}`
- Message body（整段貼上取代原本的）：

```html
<div style="font-family:sans-serif;max-width:480px;margin:auto;color:#3A3A36">
  <h2 style="color:#066D7B">歡迎登船 ⚓</h2>
  <p>謝謝你開通口袋營養獅的航海護照！請回到網站，輸入下面這組驗證碼：</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#066D7B;margin:24px 0">{{ .Token }}</p>
  <p style="color:#6F6A61;font-size:14px">驗證碼 1 小時內有效。如果你沒有註冊過，忽略這封信就好。</p>
  <p>口袋營養獅 Co-Dare</p>
</div>
```

**Reset password**（Reset Password 分頁）

- Subject：`你的口袋營養獅重設密碼驗證碼：{{ .Token }}`
- Message body：

```html
<div style="font-family:sans-serif;max-width:480px;margin:auto;color:#3A3A36">
  <h2 style="color:#066D7B">重設密碼</h2>
  <p>請回到網站，輸入下面這組驗證碼，就能設定新密碼：</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#066D7B;margin:24px 0">{{ .Token }}</p>
  <p style="color:#6F6A61;font-size:14px">驗證碼 1 小時內有效。如果你沒有要求重設密碼，忽略這封信就好，密碼不會改變。</p>
  <p>口袋營養獅 Co-Dare</p>
</div>
```

每個分頁改完都要按 **Save**。

另外到 **Authentication** → **Sign In / Providers** → **Email**，確認 **Email OTP Length** 是 **6**（預設就是 6）。

## ☐ 6. 自己試一次（做完 1～3 就能試）

1. 在電腦打開預覽 <http://localhost:8765/login/#signup>，用自己的 Email 註冊。
2. 收信，把信裡的 6 位數驗證碼輸入網站 → 進到「我的航海圖」，看到學員編號。
3. 換一張大頭照、編輯資料、登出再登入。
4. 第 4 步做完、改版上線後：打開一篇文章，把題目答完 → 出現「集章成功！」。

有任何一步卡住，截圖給 Claude。

---

## 不用做的

- **在線人數**：用 Supabase Realtime，已經測過可以用，不用設定。
- **大頭照的儲存空間**：第 1 步的 SQL 會自動建立。

## 正式開放前要做的

- **換寄信服務（SMTP）**：Supabase 內建的寄信每小時只能寄很少封，只適合測試。正式開放前要接自己的寄信服務（例如 Resend），在 **Authentication → Emails → SMTP Settings** 設定，到時候 Claude 會帶你做。
- **隱私權政策**：`/privacy/` 是草稿，請懂個資法的人看過。
