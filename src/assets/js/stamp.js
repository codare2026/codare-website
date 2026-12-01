// 文章下面的小測驗答完 → 航海護照集章升級。
// 登入中：直接請資料庫集章（claim_port_stamp，資料庫會檢查題目有沒有答完）。
// 沒登入：先記住這次的作答，請他登入／註冊；登入後在「我的航海圖」自動補集章。
(() => {
  const quiz = document.querySelector("[data-quiz][data-port]");
  const cfgEl = document.querySelector("[data-supabase]");
  if (!quiz || !cfgEl) return;
  const cfg = JSON.parse(cfgEl.textContent);
  const T = JSON.parse(quiz.querySelector("[data-stamp-text]").textContent);
  const box = quiz.querySelector("[data-stamp-box]");
  const badge = quiz.querySelector("[data-stamped]");
  const slug = quiz.dataset.port;
  const LEVELS = ["港邊見習生", "初次啟航者", "港灣巡航者", "近海探索者", "外海冒險者", "跨海航行者", "遠洋探險家", "大洋領航家", "極地遠征家", "環洋航行家"];
  const ref = cfg.url.replace("https://", "").split(".")[0];
  // 「保持登入」：勾選時登入狀態存在 localStorage（關掉瀏覽器也還在），沒勾就存在 sessionStorage（關掉就登出）
  const remember = () => { try { return localStorage.getItem("cd_remember") !== "0"; } catch (e) { return true; } };
  const authStorage = {
    getItem: (k) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { (remember() ? localStorage : sessionStorage).setItem(k, v); (remember() ? sessionStorage : localStorage).removeItem(k); } catch (e) {} },
    removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} },
  };
  const signedIn = () => !!authStorage.getItem(`sb-${ref}-auth-token`);

  // Load supabase-js only for signed-in readers
  let client;
  const sb = () => client || (client = new Promise((resolve, reject) => {
    if (window.supabase) return resolve(window.supabase.createClient(cfg.url, cfg.key, { auth: { storage: authStorage } }));
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
    s.onload = () => resolve(window.supabase.createClient(cfg.url, cfg.key, { auth: { storage: authStorage } }));
    s.onerror = reject;
    document.head.append(s);
  }));

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const link = (href, cls, text) => { const a = el("a", cls, text); a.href = href; return a; };
  const show = (...kids) => { box.replaceChildren(...kids); box.hidden = false; };

  const showStamped = (r) => {
    const art = el("div", "quiz-stamp-art");
    art.append(el("b", "", r.port || ""), el("small", "", new Date().toLocaleDateString("zh-TW")));
    const text = el("div", "quiz-stamp-text");
    text.append(
      el("p", "quiz-stamp-title", r.new_stamp ? T.stamp_new : T.stamp_again),
      el("p", "", `${T.stamp_level}：${LEVELS[(r.level || 1) - 1]}・${T.stamp_total} ${r.total} ${T.stamp_unit}`),
      link("/member/", "btn btn-primary", T.stamp_view),
    );
    if (r.new_stamp) art.classList.add("is-new");
    show(art, text);
    badge.hidden = false;
  };

  const showLogin = () => {
    const row = el("div", "btn-row");
    row.append(link("/login/#signup", "btn btn-primary", T.stamp_signup_button), link("/login/", "btn btn-soft", T.stamp_login_button));
    const text = el("div", "quiz-stamp-text");
    text.append(el("p", "quiz-stamp-title", T.stamp_login), row);
    show(text);
  };

  quiz.addEventListener("port:complete", async (e) => {
    const answers = e.detail.answers;
    if (!signedIn()) {
      try { localStorage.setItem("cd_pending_stamp", JSON.stringify({ slug, answers, at: Date.now() })); } catch (err) {}
      showLogin();
      return;
    }
    try {
      const { data, error } = await (await sb()).rpc("claim_port_stamp", { p_slug: slug, p_answers: answers });
      if (error) throw error;
      showStamped(data);
    } catch (err) {
      const m = String(err && err.message);
      if (m.includes("not_signed_in") || m.includes("JWT")) return showLogin();
      show(el("p", "quiz-stamp-title", m.includes("unknown_port") ? T.stamp_not_ready : T.stamp_error));
    }
  });

  // Already stamped this port? Show the badge next to the quiz title
  if (signedIn()) {
    sb().then(async (c) => {
      const { data } = await c.from("stamps").select("id").eq("kind", "port").eq("ref", slug).limit(1);
      if (data && data.length) badge.hidden = false;
    }).catch(() => {});
  }
})();
