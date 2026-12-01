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

## ☐ 5. 確認信、重設密碼信改成中文（建議）

左邊 **Authentication** → **Emails**（或 Email Templates）：

**Confirm signup**

- Subject：`歡迎登船！請確認你的口袋營養獅航海護照`
- Body：

```html
<h2>歡迎登船 ⚓</h2>
<p>謝謝你開通口袋營養獅的航海護照！</p>
<p>點下面的按鈕確認 Email，就完成開通了：</p>
<p><a href="{{ .ConfirmationURL }}">確認我的 Email</a></p>
<p>如果你沒有註冊過，忽略這封信就好。</p>
<p>口袋營養獅 Co-Dare</p>
```

**Reset password**

- Subject：`重設你的口袋營養獅航海護照密碼`
- Body：

```html
<h2>重設密碼</h2>
<p>點下面的按鈕，設定一組新的密碼：</p>
<p><a href="{{ .ConfirmationURL }}">設定新密碼</a></p>
<p>如果你沒有要求重設密碼，忽略這封信就好，你的密碼不會改變。</p>
<p>口袋營養獅 Co-Dare</p>
```

## ☐ 6. 自己試一次（做完 1～3 就能試）

1. 在電腦打開預覽 <http://localhost:8765/login/#signup>，用自己的 Email 註冊。
2. 收確認信、點連結 → 會回到「我的航海圖」，看到學員編號 CD-0001。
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
