// 航海護照會員：登入／註冊／忘記密碼（/login/）和我的航海圖（/member/）。
// 帳號用 Supabase Auth；會員資料在 public.members，每人只讀得到、改得到自己的（見 supabase/setup.sql）。
(() => {
  const cfgEl = document.querySelector("[data-supabase]");
  if (!cfgEl || !window.supabase) return;
  const cfg = JSON.parse(cfgEl.textContent);
  // An email link that failed (expired, already used…) comes back as #error=…&error_code=…
  const hashInfo = new URLSearchParams(location.hash.slice(1));
  const linkError = hashInfo.get("error_code") || hashInfo.get("error");
  if (linkError && location.pathname.startsWith("/member/")) { location.replace("/login/" + location.hash); return; }
  // 「保持登入」：勾選時登入狀態存在 localStorage（關掉瀏覽器也還在），沒勾就存在 sessionStorage（關掉就登出）
  const remember = () => { try { return localStorage.getItem("cd_remember") !== "0"; } catch (e) { return true; } };
  const authStorage = {
    getItem: (k) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { (remember() ? localStorage : sessionStorage).setItem(k, v); (remember() ? sessionStorage : localStorage).removeItem(k); } catch (e) {} },
    removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} },
  };
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, detectSessionInUrl: true, storage: authStorage } });
  const json = (sel) => { const el = document.querySelector(sel); return el ? JSON.parse(el.textContent) : {}; };

  /* ---------- /login/ ---------- */
  const auth = document.querySelector("[data-auth]");
  if (auth) {
    const T = json("[data-auth-messages]");
    const V = json("[data-auth-verify]");
    const msg = auth.querySelector("[data-auth-msg]");
    const views = [...auth.querySelectorAll("[data-view]")];
    const tabs = [...auth.querySelectorAll("[data-tab]")];
    let recovering = /type=recovery/.test(location.hash);

    const say = (text, kind = "info") => {
      msg.textContent = text || "";
      msg.dataset.kind = kind;
      msg.hidden = !text;
      // Long forms on a phone: bring the message into view
      if (text && msg.getBoundingClientRect().top < 80) {
        window.scrollTo({ top: auth.getBoundingClientRect().top + scrollY - 100, behavior: "smooth" });
      }
    };
    const show = (name) => {
      views.forEach((v) => { v.hidden = v.dataset.view !== name; });
      tabs.forEach((t) => {
        const on = t.dataset.tab === name;
        t.classList.toggle("is-on", on);
        t.setAttribute("aria-selected", on);
      });
      auth.querySelector("[data-auth-tabs]").hidden = ["forgot", "reset", "verify"].includes(name);
      say("");
    };
    tabs.forEach((t) => t.addEventListener("click", () => show(t.dataset.tab)));
    auth.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => show(b.dataset.go)));
    auth.querySelectorAll("[data-pw-toggle]").forEach((b) => b.addEventListener("click", () => {
      const input = b.previousElementSibling;
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      b.textContent = hidden ? auth.dataset.hide : auth.dataset.show;
    }));
    if (location.hash === "#signup") show("signup");

    // Up to three goals
    const goalBoxes = [...auth.querySelectorAll('[data-goals] input[name="goals"]')];
    goalBoxes.forEach((box) => box.addEventListener("change", () => {
      if (goalBoxes.filter((b) => b.checked).length > 3) { box.checked = false; say(T.too_many_goals, "error"); }
    }));

    const errorText = (err) => {
      const m = (err && (err.message || "")).toLowerCase();
      if (err && err.status === 429 || m.includes("rate limit") || m.includes("too many")) return T.rate_limit;
      if (m.includes("invalid login")) return T.bad_login;
      if (m.includes("not confirmed")) return T.not_confirmed;
      if (m.includes("already registered") || m.includes("already been registered")) return T.email_taken;
      if (m.includes("token") || m.includes("otp")) return T.bad_code;
      if (m.includes("password")) return T.weak_password;
      if (m.includes("fetch") || m.includes("network")) return T.network;
      return T.generic;
    };
    const busy = (form, on) => {
      const btn = form.querySelector('[type="submit"]');
      if (on) { btn.dataset.label = btn.textContent; btn.textContent = T.working; }
      else if (btn.dataset.label) btn.textContent = btn.dataset.label;
      btn.disabled = on;
    };
    const handle = (name, fn) => {
      const form = auth.querySelector(`[data-view="${name}"]`);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        say("");
        busy(form, true);
        try { await fn(form, new FormData(form)); }
        catch (err) { say(errorText(err), "error"); }
        finally { busy(form, false); }
      });
    };
    const home = location.origin;

    handle("login", async (form, f) => {
      try { localStorage.setItem("cd_remember", f.get("remember") ? "1" : "0"); } catch (e) {}
      const { error } = await sb.auth.signInWithPassword({ email: f.get("email").trim(), password: f.get("password") });
      if (error && String(error.message).toLowerCase().includes("not confirmed")) return startVerify(f.get("email").trim(), "signup", V.text_unconfirmed);
      if (error) throw error;
      location.href = "/member/";
    });

    handle("signup", async (form, f) => {
      const goals = f.getAll("goals");
      if (!goals.length) return say(T.need_goals, "error");
      if (!f.get("agree")) return say(T.need_agree, "error");
      if ((f.get("password") || "").length < 8) return say(T.weak_password, "error");
      const { data, error } = await sb.auth.signUp({
        email: f.get("email").trim(),
        password: f.get("password"),
        options: {
          emailRedirectTo: home + "/member/",
          data: {
            source: "website",
            nickname: f.get("nickname").trim(),
            goals,
            pledge: f.get("pledge").trim(),
            birth_month: f.get("birth_month") || null,
          },
        },
      });
      if (error) throw error;
      // With email confirmation on, an address that already exists comes back with no identities
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return say(T.email_taken, "error");
      if (data.session) { location.href = "/member/"; return; }
      const email = f.get("email").trim();
      form.reset();
      startVerify(email, "signup", V.text_signup, true);
    });

    handle("forgot", async (form, f) => {
      const email = f.get("email").trim();
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: home + "/login/" });
      if (error) throw error;
      startVerify(email, "recovery", V.text_recovery, true);
    });

    // 驗證碼：註冊開通（signup）或忘記密碼（recovery）
    const verifyForm = auth.querySelector('[data-view="verify"]');
    const resendBtn = verifyForm.querySelector("[data-resend-code]");
    let pending = null;
    let cooldown = 0, timer = null;
    const tick = () => {
      resendBtn.disabled = cooldown > 0;
      resendBtn.textContent = cooldown > 0 ? auth.dataset.resendWait.replace("{s}", cooldown) : auth.dataset.resend;
      if (cooldown-- <= 0) { clearInterval(timer); timer = null; }
    };
    const startCooldown = () => { cooldown = 60; tick(); if (!timer) timer = setInterval(tick, 1000); };
    const startVerify = (email, type, text, justSent) => {
      pending = { email, type };
      show("verify");
      verifyForm.querySelector("[data-verify-text]").textContent = text.replace("{email}", email);
      verifyForm.code.value = "";
      verifyForm.code.focus();
      if (justSent) startCooldown();
    };
    resendBtn.addEventListener("click", async () => {
      if (!pending || cooldown > 0) return;
      say("");
      const { error } = pending.type === "signup"
        ? await sb.auth.resend({ type: "signup", email: pending.email, options: { emailRedirectTo: home + "/member/" } })
        : await sb.auth.resetPasswordForEmail(pending.email, { redirectTo: home + "/login/" });
      if (error) return say(errorText(error), "error");
      startCooldown();
      say(T.resent, "ok");
    });
    handle("verify", async (form, f) => {
      const token = String(f.get("code") || "").replace(/\D/g, "");
      if (!pending || token.length < 6) return say(T.bad_code, "error");
      const { error } = await sb.auth.verifyOtp({ email: pending.email, token, type: pending.type });
      if (error) throw error;
      if (pending.type === "recovery") { recovering = true; show("reset"); return; }
      location.href = "/member/";
    });

    handle("reset", async (form, f) => {
      if ((f.get("password") || "").length < 8) return say(T.weak_password, "error");
      const { error } = await sb.auth.updateUser({ password: f.get("password") });
      if (error) throw error;
      say(T.password_saved, "ok");
      setTimeout(() => { location.href = "/member/"; }, 1200);
    });

    if (linkError) {
      show("login");
      say(T.link_error, "error");
      history.replaceState(null, "", location.pathname);
    }

    sb.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") { recovering = true; show("reset"); }
    });
    if (recovering) show("reset");
    // Already signed in: straight to the sea chart
    sb.auth.getSession().then(({ data }) => {
      if (data.session && !recovering) location.replace("/member/");
    });
  }

  /* ---------- /member/ ---------- */
  const member = document.querySelector("[data-member]");
  if (member) {
    const M = json("[data-member-text]");
    const oceans = json("[data-member-oceans]");
    const body = member.querySelector("[data-member-body]");
    const loading = member.querySelector("[data-member-loading]");
    const view = member.querySelector("[data-member-view]");
    const edit = member.querySelector("[data-member-edit]");
    const actions = member.querySelector("[data-member-actions]");
    const editMsg = member.querySelector("[data-edit-msg]");
    let me = null;
    let userId = null;

    const set = (name, text) => member.querySelectorAll(`[data-f="${name}"]`).forEach((el) => { el.textContent = text; });
    const DEFAULT_AVATAR = "/assets/img/seal.png";
    const avatarUrl = () => (me.avatar_path ? `${cfg.url}/storage/v1/object/public/avatars/${me.avatar_path}` : DEFAULT_AVATAR);
    const fill = () => {
      member.querySelectorAll("[data-avatar]").forEach((img) => { img.src = avatarUrl(); });
      try { localStorage.setItem("cd_avatar", avatarUrl()); } catch (e) {}
      const navImg = document.querySelector("[data-nav-login] img");
      if (navImg) navImg.src = avatarUrl();
      const reset = member.querySelector("[data-avatar-reset]");
      if (reset) reset.hidden = !me.avatar_path;
      set("nickname", me.nickname);
      set("member_no", me.member_no);
      set("first_sea", oceans[me.goals[0]] || "");
      set("goals", me.goals.map((g) => (oceans[g] || "").split("｜")[0]).join("、"));
      set("pledge", me.pledge || M.card.pledge_empty);
      set("birth_month", me.birth_month ? `${me.birth_month} ${M.card.birth_month_unit}` : "—");
      member.querySelectorAll("[data-sea]").forEach((a) => { a.hidden = !me.goals.includes(a.dataset.sea); });
    };

    const load = async () => {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) { location.replace("/login/"); return; }
      // signed in from a page that sent them here (e.g. 講義下載): go back there
      try {
        const back = JSON.parse(localStorage.getItem("cd_after_login") || "null");
        localStorage.removeItem("cd_after_login");
        if (back && Date.now() - back.t < 3600e3 && /^\/[^/]/.test(back.to)) { location.replace(back.to); return; }
      } catch (e) {}
      userId = s.session.user.id;
      const { data, error } = await sb.from("members").select("member_no, nickname, goals, pledge, birth_month, avatar_path").eq("id", userId).maybeSingle();
      if (error || !data) { loading.textContent = M.messages.no_profile; return; }
      me = data;
      fill();
      loading.hidden = true;
      body.hidden = false;
      await passport();
    };

    // Stamps and level come from the database (my_passport); a quiz answered before logging in is stamped now
    const LEVELS = ["港邊見習生", "初次啟航者", "港灣巡航者", "近海探索者", "外海冒險者", "跨海航行者", "遠洋探險家", "大洋領航家", "極地遠征家", "環洋航行家"];
    const pp = member.querySelector("[data-pp-live]");
    const dot = (iso) => { const d = new Date(iso); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`; };
    const passport = async () => {
      let fresh = null;
      try {
        const pending = JSON.parse(localStorage.getItem("cd_pending_stamp") || "null");
        if (pending && Date.now() - pending.at < 7 * 864e5) {
          const { data, error } = await sb.rpc("claim_port_stamp", { p_slug: pending.slug, p_answers: pending.answers });
          if (!error && data && data.new_stamp) {
            fresh = pending.slug;
            const flash = member.querySelector("[data-member-flash]");
            flash.textContent = M.messages.pending_done;
            flash.hidden = false;
          }
        }
        localStorage.removeItem("cd_pending_stamp");
      } catch (e) {}

      const { data: P, error } = await sb.rpc("my_passport");
      if (error || !P) return;
      const level = P.level || 1;
      set("level", LEVELS[level - 1]);
      set("total", String(P.total));
      if (pp) {
        pp.querySelectorAll("[data-lv]").forEach((li, i) => {
          const n = i + 1;
          li.className = n === level ? "is-current" : n < level ? "is-done" : "is-locked";
          li.textContent = n <= level ? li.dataset.lv : "？？？";
        });
        const lectureSlots = [...pp.querySelectorAll("[data-lecture-slot]")];
        P.stamps.forEach((st) => {
          if (st.kind === "port") {
            const slot = pp.querySelector(`[data-ref="${CSS.escape(st.ref)}"]`);
            if (!slot) return;
            slot.classList.remove("is-empty");
            slot.querySelector("small").textContent = dot(st.at);
            if (st.ref === fresh) slot.classList.add("is-fresh");
          } else {
            const slot = lectureSlots.shift();
            if (!slot) return;
            slot.className = "pp-stamp pp-stamp-lecture";
            slot.innerHTML = "<b></b><small></small>";
            slot.querySelector("b").textContent = st.label;
            slot.querySelector("small").textContent = dot(st.at);
          }
        });
      }
      // The home map's boat starts from the last port visited, or the first goal
      const last = [...P.stamps].reverse().find((st) => st.kind === "port");
      try { localStorage.setItem("cd_boat_ocean", (last && last.ocean) || me.goals[0]); } catch (e) {}
    };

    const openEdit = (on) => {
      edit.hidden = !on;
      view.hidden = on;
      actions.hidden = on;
      editMsg.hidden = true;
      if (!on) return;
      edit.nickname.value = me.nickname;
      edit.pledge.value = me.pledge || "";
      edit.birth_month.value = me.birth_month || "";
      edit.querySelectorAll('input[name="goals"]').forEach((b) => { b.checked = me.goals.includes(b.value); });
    };
    member.querySelector("[data-edit-open]").addEventListener("click", () => openEdit(true));
    member.querySelector("[data-edit-cancel]").addEventListener("click", () => openEdit(false));
    const goalBoxes = [...edit.querySelectorAll('input[name="goals"]')];
    goalBoxes.forEach((box) => box.addEventListener("change", () => {
      if (goalBoxes.filter((b) => b.checked).length > 3) box.checked = false;
    }));

    edit.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(edit);
      const goals = f.getAll("goals");
      const say = (t) => { editMsg.textContent = t; editMsg.hidden = false; };
      if (!goals.length) return say(M.messages.need_goals);
      const patch = {
        nickname: (f.get("nickname") || "").trim().slice(0, 20) || me.nickname,
        goals,
        pledge: (f.get("pledge") || "").trim().slice(0, 60) || null,
        birth_month: f.get("birth_month") ? Number(f.get("birth_month")) : null,
      };
      const { error } = await sb.from("members").update(patch).eq("id", userId);
      if (error) return say(M.messages.save_failed);
      Object.assign(me, patch);
      fill();
      openEdit(false);
    });

    // 護照大頭照：縮成 400×400 的正方形 JPG 再上傳到 Storage 的 avatars/<自己的 id>/
    const avatarMsg = member.querySelector("[data-avatar-msg]");
    const avatarSay = (t, kind = "info") => { avatarMsg.textContent = t; avatarMsg.dataset.kind = kind; avatarMsg.hidden = !t; };
    const square = (file) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const c = document.createElement("canvas");
        c.width = c.height = 400;
        c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 400, 400);
        URL.revokeObjectURL(img.src);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/jpeg", 0.85);
      };
      img.onerror = () => reject(new Error("decode"));
      img.src = URL.createObjectURL(file);
    });
    const saveAvatarPath = async (path) => {
      const { error } = await sb.from("members").update({ avatar_path: path }).eq("id", userId);
      if (error) throw error;
      me.avatar_path = path;
      fill();
    };
    const avatarInput = member.querySelector("[data-avatar-input]");
    const avatarPick = member.querySelector("[data-avatar-pick]");
    if (avatarPick) avatarPick.addEventListener("click", () => avatarInput.click());
    if (avatarInput) avatarInput.addEventListener("change", async () => {
      const file = avatarInput.files[0];
      avatarInput.value = "";
      if (!file) return;
      avatarSay(M.avatar.uploading);
      let blob;
      try { blob = await square(file); } catch (e) { return avatarSay(M.avatar.too_big, "error"); }
      try {
        const key = `${userId}/avatar.jpg`;
        const { error } = await sb.storage.from("avatars").upload(key, blob, { upsert: true, contentType: "image/jpeg", cacheControl: "3600" });
        if (error) throw error;
        await saveAvatarPath(`${key}?v=${Date.now()}`);
        avatarSay(M.avatar.done, "ok");
      } catch (e) { console.error("avatar upload", e); avatarSay(M.avatar.failed, "error"); }
    });
    const avatarReset = member.querySelector("[data-avatar-reset]");
    if (avatarReset) avatarReset.addEventListener("click", async () => {
      try {
        await sb.storage.from("avatars").remove([`${userId}/avatar.jpg`]);
        await saveAvatarPath(null);
        avatarSay("");
      } catch (e) { avatarSay(M.avatar.failed, "error"); }
    });

    member.querySelector("[data-logout]").addEventListener("click", async () => {
      try { localStorage.removeItem("cd_boat_ocean"); localStorage.removeItem("cd_avatar"); } catch (e) {}
      await sb.auth.signOut();
      location.href = "/";
    });

    load().catch(() => { loading.textContent = M.messages.no_profile; });
  }
})();
