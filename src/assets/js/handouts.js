// 講義下載：會員限定。
// 沒登入：按鈕寫「登入後下載」，按了先記住要回到哪一份講義，再去登入頁；登入後會自動回來。
// 有登入：PDF 放在不公開的空間，按下去才跟資料庫要一個 5 分鐘有效的下載連結。
(() => {
  const buttons = document.querySelectorAll("[data-handout]");
  const cfgEl = document.querySelector("[data-supabase]");
  if (!buttons.length || !cfgEl) return;
  const cfg = JSON.parse(cfgEl.textContent);
  const T = JSON.parse(document.querySelector("[data-handout-text-json]").textContent);
  const ref = cfg.url.replace("https://", "").split(".")[0];
  const remember = () => { try { return localStorage.getItem("cd_remember") !== "0"; } catch (e) { return true; } };
  const authStorage = {
    getItem: (k) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { (remember() ? localStorage : sessionStorage).setItem(k, v); (remember() ? sessionStorage : localStorage).removeItem(k); } catch (e) {} },
    removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} },
  };
  const signedIn = () => !!authStorage.getItem(`sb-${ref}-auth-token`);
  const toLogin = (btn) => {
    // kept for an hour, so it still works after confirming a new account from the email
    try { localStorage.setItem("cd_after_login", JSON.stringify({ to: location.pathname + "#" + btn.closest("[id]").id, t: Date.now() })); } catch (e) {}
    location.href = "/login/";
  };

  let client;
  const sb = () => client || (client = new Promise((resolve) => {
    const make = () => resolve(window.supabase.createClient(cfg.url, cfg.key, { auth: { storage: authStorage } }));
    if (window.supabase) return make();
    window.addEventListener("load", make, { once: true });
  }));

  const label = (btn, text, arrow) => {
    const t = btn.querySelector("[data-handout-text]");
    t.textContent = text;
    if (arrow) { const a = document.createElement("span"); a.className = "arrow"; a.setAttribute("aria-hidden", "true"); a.textContent = ` ${arrow}`; t.append(a); }
  };
  const ready = (btn) => label(btn, btn.dataset.label, btn.dataset.path ? "↓" : "↗");
  if (signedIn()) buttons.forEach(ready);

  buttons.forEach((btn) => btn.addEventListener("click", async () => {
    if (!signedIn()) return toLogin(btn);
    if (btn.dataset.link) return window.open(btn.dataset.link, "_blank", "noopener");
    // open the tab right away (phones block tabs opened after waiting), then send it to the file
    const win = window.open("", "_blank");
    btn.disabled = true;
    label(btn, T.opening);
    try {
      const client = await sb();
      const { data: s } = await client.auth.getSession();
      if (!s.session) { if (win) win.close(); return toLogin(btn); }
      const { data, error } = await client.storage.from("handouts").createSignedUrl(btn.dataset.path, 300);
      if (error) throw error;
      if (win) win.location = data.signedUrl; else location.href = data.signedUrl;
      ready(btn);
    } catch (e) {
      if (win) win.close();
      label(btn, T.failed);
    }
    btn.disabled = false;
  }));

  // back from signing in: bring the chosen handout into view
  if (location.hash) { const card = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (card) card.scrollIntoView({ block: "center" }); }
})();
