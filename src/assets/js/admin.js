// 口袋營養獅編輯後台。
// 登入：和航海護照同一套 Supabase 帳號；staff 表裡的人才能進來（supabase/cms.sql）。
// 內容：文章／靠港紀錄／營養師 → cms_entries；跑馬燈／活動／合作夥伴 → cms_docs。
// 存檔後資料庫會請 GitHub 重新部署網站（scripts/content.mjs 會把內容寫成網頁）。
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const cfg = JSON.parse($("[data-supabase]").textContent);
  const TOPICS = JSON.parse($("[data-topics]").textContent);

  // same "保持登入" storage as the public site, so a signed-in dietitian is signed in here too
  const remember = () => { try { return localStorage.getItem("cd_remember") !== "0"; } catch (e) { return true; } };
  const authStorage = {
    getItem: (k) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { (remember() ? localStorage : sessionStorage).setItem(k, v); } catch (e) {} },
    removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} },
  };
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, storage: authStorage } });

  const state = { user: null, role: null, deployReady: false, team: [] };
  const main = $("[data-main]");

  /* ---------- small helpers ---------- */
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((c) => c != null && c !== false && el.append(c.nodeType ? c : document.createTextNode(String(c))));
    return el;
  };
  const add = (el, ...kids) => el.append(...kids.filter((k) => k != null));
  let toastTimer;
  const toast = (text, kind = "ok") => {
    const t = $("[data-toast]");
    t.textContent = text;
    t.dataset.kind = kind;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, kind === "error" ? 6000 : 3500);
  };
  const savedMsg = () => (state.deployReady ? "已儲存！網站約 3 分鐘後更新。" : "已儲存！網站會在一小時內更新。");
  const pad = (n) => String(n).padStart(2, "0");
  const localInput = (iso) => { const d = iso ? new Date(iso) : new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const dateText = (v) => { if (!v) return ""; const d = new Date(v); return isNaN(d) ? String(v) : `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; };
  const newSlug = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
  const errText = (e) => {
    const m = String((e && e.message) || e);
    if (m.includes("row-level security") || m.includes("not_staff")) return "沒有權限：你的帳號還不是營養師。";
    if (m.includes("not_owner")) return "只有管理者可以做這件事。";
    if (m.includes("not_yourself")) return "不能改自己的權限。";
    if (m.includes("JWT") || m.includes("session")) return "登入逾時了，請重新整理後再登入。";
    return "沒有成功：" + m;
  };

  /* ---------- image upload (Supabase Storage bucket "cms") ---------- */
  // Every picture is resized and compressed in the browser before upload, so pages stay fast.
  // w × h = the largest size the site ever shows it at (already 2× for sharp phone screens); kb = target file size.
  const IMG = {
    cover:  { w: 1600, h: 1000, kb: 220, size: "1600 × 1000（橫式 16:10）" },
    inline: { w: 1200, h: 1600, kb: 180, size: "寬 1200" },
    photo:  { w: 1200, h: 1200, kb: 180, size: "長邊 1200" },
    poster: { w: 1080, h: 1350, kb: 220, size: "1080 × 1080（方形）或 1080 × 1350（直式 4:5）" },
    avatar: { w: 600, h: 900, kb: 140, alpha: true, size: "600 × 900（直式 2:3，去背 PNG）" },
    logo:   { w: 400, h: 200, kb: 50, alpha: true, size: "400 × 200（橫式，去背 PNG）" },
  };
  const imgHint = (preset, extra) => `建議 ${IMG[preset].size}。上傳後會自動縮小壓縮到約 ${IMG[preset].kb} KB 內，不用先自己處理。${extra ? " " + extra : ""}`;
  const canWebp = (() => { try { return document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp"); } catch (e) { return false; } })();
  const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
  const loadImg = (file) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("這個檔案打不開，請換成 JPG 或 PNG"));
    img.src = URL.createObjectURL(file);
  });
  const shrink = async (file, preset = "photo") => {
    const P = IMG[preset] || IMG.photo;
    if (file.type === "image/gif") {
      if (file.size > 1.5 * 1024 * 1024) throw new Error("GIF 動圖太大了（要小於 1.5 MB），請換成 JPG／PNG 或縮短動圖");
      return file;
    }
    const img = await loadImg(file);
    URL.revokeObjectURL(img.src);
    let scale = Math.min(1, P.w / img.naturalWidth, P.h / img.naturalHeight);
    // WebP keeps transparency and is small; browsers that can't make WebP get PNG (logos) or JPG (photos)
    const type = canWebp ? "image/webp" : P.alpha ? "image/png" : "image/jpeg";
    let best = null;
    for (let round = 0; round < 4; round++) {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = c.getContext("2d");
      if (!P.alpha) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of type === "image/png" ? [1] : [0.82, 0.74, 0.66]) {
        const b = await toBlob(c, type, q);
        if (!b) continue;
        best = Object.assign(b, { w: c.width, h: c.height });
        if (b.size <= P.kb * 1024) return best;
      }
      scale *= 0.82; // still too heavy: make it a bit smaller and try again
    }
    return best || file;
  };
  const VIDEO_MAX_MB = 50;
  const PDF_MAX_MB = 30;
  const PDF_SHRINK_MB = 10; // bigger PDFs get their pictures compressed before upload
  const storagePath = (folder, ext) => { const d = new Date(); return `${folder}/${d.getFullYear()}-${pad(d.getMonth() + 1)}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`; };
  const putFile = async (blob, folder, ext, bucket = "cms") => {
    const path = storagePath(folder, ext);
    const { error } = await sb.storage.from(bucket).upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
    if (error) throw error;
    if (bucket !== "cms") return path; // private files: the site asks for a short-lived link when a member downloads
    return `${cfg.url}/storage/v1/object/public/cms/${path}`;
  };
  const kbText = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
  // returns { url, note } — note tells the dietitian what size it ended up
  const upload = async (file, folder, preset) => {
    const blob = await shrink(file, preset);
    const ext = { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[blob.type] || "jpg";
    const url = await putFile(blob, folder, ext);
    return { url, note: blob.w ? `已縮成 ${blob.w} × ${blob.h}・${kbText(blob.size)}` : kbText(blob.size) };
  };
  const uploadPdf = async (file, folder, onProgress = () => {}) => {
    if (file.type !== "application/pdf") throw new Error("請上傳 PDF。PPT、Word 可以先「另存為 PDF」，讀者用手機也打得開");
    // over 10 MB: make the pictures inside smaller first (text stays as it is)
    let blob = file, shrunk = "";
    if (file.size > PDF_SHRINK_MB * 1024 * 1024 && window.shrinkPdf) {
      try {
        const small = await window.shrinkPdf(file, { target: PDF_MAX_MB * 0.9 * 1024 * 1024, onProgress });
        if (small) { blob = small; shrunk = `已自動壓縮：${kbText(file.size)} → `; }
      } catch (e) { console.warn(e); }
    }
    if (blob.size > PDF_MAX_MB * 1024 * 1024) throw new Error(`檔案太大了（${shrunk ? "壓縮後還有 " : ""}${kbText(blob.size)}），要小於 ${PDF_MAX_MB} MB。可以把 PDF 拆成兩份，或匯出時選較小的檔案`);
    onProgress(`上傳中（${kbText(blob.size)}），請稍等…`);
    const url = await putFile(blob, folder, "pdf", "handouts");
    return { url, note: shrunk + kbText(blob.size) + (blob.size > PDF_SHRINK_MB * 1024 * 1024 ? "・有點大，手機下載會比較久" : "") };
  };
  const uploadVideo = async (file, folder) => {
    if (!/^video\/(mp4|quicktime|webm)$/.test(file.type)) throw new Error("請上傳 MP4 或 MOV 影片");
    if (file.size > VIDEO_MAX_MB * 1024 * 1024) throw new Error(`影片太大了（${kbText(file.size)}），要小於 ${VIDEO_MAX_MB} MB。比較長的影片請先發在 IG 或 YouTube，再貼連結`);
    const url = await putFile(file, folder, { "video/quicktime": "mov", "video/webm": "webm" }[file.type] || "mp4");
    return { url, note: kbText(file.size) };
  };

  /* ---------- schema-driven forms ---------- */
  // field: { name, label, type, hint, options, fields (for list), required, folder }
  const readField = (f, el) => {
    switch (f.type) {
      case "checkbox": return $("input", el).checked;
      case "number": { const v = $("input", el).value; return v === "" ? null : Number(v); }
      case "datetime": { const v = $("input", el).value; return v ? new Date(v).toISOString() : ""; }
      case "markdown": return el._mde ? el._mde.value() : $("textarea", el).value;
      case "image": case "video": case "file": return $("input[type=hidden]", el).value;
      case "list": return $$(":scope > .ad-list > .ad-item", el).map((item) => readFields(f.fields, item));
      case "strings": return $$(":scope > .ad-list > .ad-item input", el).map((i) => i.value.trim()).filter(Boolean);
      default: { const i = $("input, textarea, select", el); return i ? i.value : ""; }
    }
  };
  const readFields = (fields, root) => {
    const out = {};
    fields.forEach((f) => {
      const el = $(`:scope > [data-field="${f.name}"], :scope > .ad-grid > [data-field="${f.name}"], :scope > details > [data-field="${f.name}"]`, root);
      if (!el) return;
      const v = readField(f, el);
      if (v === "" || v == null || (Array.isArray(v) && !v.length && !f.keepEmpty)) { if (f.type === "checkbox") out[f.name] = false; return; }
      out[f.name] = typeof v === "string" ? v.replace(/\r\n/g, "\n") : v;
    });
    return out;
  };
  const fieldEl = (f, value, ctx) => {
    const wrap = h("div", { class: "ad-field" + (f.wide ? " is-wide" : ""), "data-field": f.name });
    const label = h("span", { class: "ad-label" }, f.label, f.required ? h("b", { class: "ad-req" }, " *") : null);
    const hint = f.hint ? h("small", { class: "ad-hint" }, f.hint) : null;
    const v = value ?? f.default ?? "";
    switch (f.type) {
      case "textarea":
        add(wrap, label, h("textarea", { rows: f.rows || 3, placeholder: f.placeholder }, v), hint); break;
      case "select": {
        const sel = h("select", {}, f.options.map((o) => { const [val, text] = Array.isArray(o) ? o : [o, o]; return h("option", { value: val, selected: String(val) === String(v) }, text); }));
        add(wrap, label, sel, hint); break;
      }
      case "checkbox":
        wrap.classList.add("is-check");
        add(wrap, h("label", {}, h("input", { type: "checkbox", checked: !!v }), " ", f.label), hint); break;
      case "number":
        add(wrap, label, h("input", { type: "number", value: v, min: f.min, max: f.max }), hint); break;
      case "date":
        add(wrap, label, h("input", { type: "date", value: v ? String(v).slice(0, 10) : "" }), hint); break;
      case "datetime":
        add(wrap, label, h("input", { type: "datetime-local", value: localInput(v || null) }), hint); break;
      case "markdown": {
        const ta = h("textarea", {}, v);
        // Puts an Instagram post link on a line of its own; the site shows the post there
        const igButton = {
          name: "instagram", className: "fa fa-instagram", title: "插入 IG 貼文",
          action: (ed) => {
            const url = (prompt("貼上 IG 貼文或 Reels 的網址\n（在 IG 貼文右上角「⋯」→「複製連結」）") || "").trim();
            if (!url) return;
            if (!/instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/[\w-]+/.test(url)) return alert("這不是 IG 貼文或 Reels 的網址，請再確認一次");
            const cm = ed.codemirror;
            cm.replaceSelection(`\n\n${url.split("?")[0]}\n\n`);
            cm.focus();
          },
        };
        // tables: a spreadsheet-like editor instead of typing | and ---
        const tableButton = { name: "table", className: "fa fa-table", title: "表格（插入新表格；游標在表格裡就是編輯它）", action: (ed) => window.CdTable.open(ed.codemirror) };
        wrap.classList.add("is-wide");
        add(wrap, label, hint, ta);
        requestAnimationFrame(() => {
          wrap._mde = new EasyMDE({
            element: ta, spellChecker: false, status: false, autoDownloadFontAwesome: true, minHeight: "320px",
            // preview the same way the site shows it: one Enter = a new paragraph, • ・ = a list
            previewRender: (text) => wrap._mde.markdown(window.cdNormalizeLineBreaks ? window.cdNormalizeLineBreaks(text) : text),
            toolbar: ["heading-2", "heading-3", "bold", "|", "unordered-list", "ordered-list", "quote", "|", "link", "upload-image", igButton, tableButton, "|", "preview", "side-by-side", "guide"],
            uploadImage: true, imageAccept: "image/png, image/jpeg, image/webp, image/gif",
            imageUploadFunction: (file, ok, fail) => upload(file, ctx.folder || "articles", "inline").then((r) => ok(r.url)).catch((e) => fail(errText(e))),
            imageMaxSize: 30 * 1024 * 1024,
            imageTexts: { sbInit: "也可以把圖片拖進來（會自動縮成寬 1200、約 180 KB）", sbOnDragEnter: "放開就上傳", sbOnDrop: "上傳中…", sbProgress: "上傳中 #progress#", sbOnUploaded: "上傳完成" },
          });
          window.CdTable.attach(wrap._mde.codemirror, wrap);
        });
        break;
      }
      case "file": {
        const hidden = h("input", { type: "hidden", value: v });
        const current = h("button", { type: "button", class: "ad-link", hidden: !v, onclick: async () => {
          const w = window.open("", "_blank");
          const { data, error } = await sb.storage.from("handouts").createSignedUrl(hidden.value, 300);
          if (error) { if (w) w.close(); return toast(errText(error), "error"); }
          if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
        } }, "📄 打開目前的檔案 ↗");
        const file = h("input", { type: "file", accept: "application/pdf", class: "ad-hidden" });
        const status = h("span", { class: "ad-small ad-muted" });
        const pick = h("button", { type: "button", class: "ad-btn", onclick: () => file.click() }, v ? "換一個檔案" : "上傳 PDF");
        const clear = h("button", { type: "button", class: "ad-link", hidden: !v, onclick: () => { hidden.value = ""; current.hidden = true; clear.hidden = true; status.textContent = ""; pick.textContent = "上傳 PDF"; } }, "移除");
        file.addEventListener("change", async () => {
          const f0 = file.files[0]; file.value = "";
          if (!f0) return;
          status.textContent = "上傳中，請稍等…";
          pick.disabled = true;
          try {
            const r = await uploadPdf(f0, ctx.folder || "files", (t) => { status.textContent = t; });
            hidden.value = r.url; current.hidden = false; clear.hidden = false; pick.textContent = "換一個檔案"; status.textContent = `${f0.name}・${r.note}`;
          } catch (e) { status.textContent = errText(e); }
          pick.disabled = false;
        });
        add(wrap, label, h("div", { class: "ad-image" }, h("div", {}, pick, " ", current, " ", clear, " ", status), file, hidden), hint);
        break;
      }
      case "image": case "video": {
        const isVideo = f.type === "video";
        const hidden = h("input", { type: "hidden", value: v });
        const preview = isVideo
          ? h("video", { class: "ad-thumb", src: v || null, controls: true, preload: "metadata", muted: true, playsinline: true, hidden: !v })
          : h("img", { class: "ad-thumb", src: v || "", alt: "", hidden: !v });
        const file = h("input", { type: "file", accept: isVideo ? "video/mp4,video/quicktime,video/webm" : "image/png,image/jpeg,image/webp,image/gif", class: "ad-hidden" });
        const status = h("span", { class: "ad-small ad-muted" });
        const pick = h("button", { type: "button", class: "ad-btn", onclick: () => file.click() }, v ? (isVideo ? "換一支" : "換一張") : (isVideo ? "上傳影片" : "上傳圖片"));
        const clear = h("button", { type: "button", class: "ad-link", hidden: !v, onclick: () => { hidden.value = ""; preview.hidden = true; clear.hidden = true; status.textContent = ""; } }, "移除");
        file.addEventListener("change", async () => {
          const f0 = file.files[0]; file.value = "";
          if (!f0) return;
          status.textContent = isVideo ? "影片上傳中，請稍等…" : "壓縮上傳中…";
          pick.disabled = true;
          try {
            const r = isVideo ? await uploadVideo(f0, ctx.folder || "videos") : await upload(f0, ctx.folder || "images", f.img);
            hidden.value = r.url; preview.src = r.url; preview.hidden = false; clear.hidden = false; status.textContent = r.note;
          } catch (e) { status.textContent = errText(e); }
          pick.disabled = false;
        });
        add(wrap, label, h("div", { class: "ad-image" }, preview, h("div", {}, pick, " ", clear, " ", status), file, hidden), hint);
        break;
      }
      case "list": case "strings": {
        const list = h("div", { class: "ad-list" });
        const addItem = (itemValue) => {
          const body = f.type === "strings"
            ? h("input", { type: "text", value: itemValue || "" })
            : formEl(f.fields, itemValue || {}, ctx);
          const item = h("div", { class: "ad-item" + (f.type === "strings" ? " is-inline" : "") },
            h("div", { class: "ad-item-bar" },
              h("span", { class: "ad-item-no" }),
              h("button", { type: "button", class: "ad-icon", title: "往上", onclick: () => { item.previousElementSibling && list.insertBefore(item, item.previousElementSibling); number(); } }, "↑"),
              h("button", { type: "button", class: "ad-icon", title: "往下", onclick: () => { item.nextElementSibling && list.insertBefore(item.nextElementSibling, item); number(); } }, "↓"),
              h("button", { type: "button", class: "ad-icon is-danger", title: "刪除", onclick: () => { if (confirm(`刪除這${f.item || "項"}？`)) { item.remove(); number(); } } }, "✕")),
            body);
          list.append(item);
          number();
        };
        const number = () => $$(":scope > .ad-item", list).forEach((it, i) => { $(".ad-item-no", it).textContent = `${f.item || ""} ${i + 1}`; });
        (Array.isArray(v) ? v : f.type === "strings" && typeof v === "string" && v.trim() ? v.split(/[、\n]/).map((x) => x.trim()).filter(Boolean) : []).forEach(addItem);
        wrap.classList.add("is-wide");
        const bulkBtn = f.bulk ? h("button", { type: "button", class: "ad-btn ad-btn-primary", onclick: () => bulkPaste(list, addItem, number) }, "📋 一次貼上整份") : null;
        add(wrap, label, hint, list, h("div", { class: "ad-actions" }, bulkBtn, h("button", { type: "button", class: "ad-btn", onclick: () => addItem(f.type === "strings" ? "" : { ...(f.newItem || {}) }) }, `＋ 新增${f.item || ""}`)));
        break;
      }
      default:
        add(wrap, label, h("input", { type: f.type === "url" ? "url" : "text", value: v, placeholder: f.placeholder, maxlength: f.max }), hint);
    }
    return wrap;
  };
  // 參考資料：把整份清單（每行一筆，可以有編號和 [閱讀資料](網址)）拆成一筆一筆
  const parseRefs = (text) => text.split(/\r?\n/).map((line) => {
    let t = line.trim().replace(/^(\d+\s*[.、．)）]|[（(\[]\d+[)）\]]|[-*•‧・])\s*/, "").trim();
    if (!t) return null;
    let url = "";
    const md = t.match(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/);
    if (md) {
      url = md[2];
      t = t.replace(md[0], "").trim() || md[1];
    } else {
      const bare = t.match(/<?(https?:\/\/[^\s<>]+)>?/);
      if (bare) { url = bare[1].replace(/[。，、）)]+$/, ""); t = t.replace(bare[0], "").trim(); }
    }
    t = t.replace(/[\s:：、，,]+$/, "").replace(/^[\s:：]+/, "");
    if (!url && t.length < 20 && /^(參考(文獻|資料)|文獻|延伸閱讀|references?|資料來源)/i.test(t)) return null;
    if (!t && !url) return null;
    return { title: t || url, url };
  }).filter(Boolean);
  const bulkPaste = (list, addItem, number) => {
    const items = () => $$(":scope > .ad-item", list);
    const existing = items().length;
    const ta = h("textarea", { rows: 10, class: "bp-text", placeholder: "1. 衛生福利部國民健康署。國人膳食營養素參考攝取量。[閱讀資料](https://www.hpa.gov.tw/...)\n2. National Institutes of Health. Folate: Fact Sheet. https://ods.od.nih.gov/..." });
    const preview = h("ol", { class: "bp-preview" });
    const count = h("p", { class: "ad-small ad-muted" });
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
    const go = (replace) => {
      const refs = parseRefs(ta.value);
      if (!refs.length) return toast("沒有讀到任何一筆，請確認有貼上內容", "error");
      if (replace) items().forEach((it) => list.removeChild(it));
      refs.forEach((r) => addItem(r));
      number();
      close();
      toast(`已${replace ? "換成" : "加入"} ${refs.length} 筆參考資料，記得按「儲存」`);
    };
    const btnAdd = h("button", { type: "button", class: "ad-btn ad-btn-primary", disabled: true, onclick: () => go(false) }, existing ? "加在原本的後面" : "放進去");
    const btnReplace = existing ? h("button", { type: "button", class: "ad-btn", disabled: true, onclick: () => go(true) }, `取代原本的 ${existing} 筆`) : null;
    const draw = () => {
      const refs = parseRefs(ta.value);
      preview.replaceChildren(...refs.map((r) => h("li", {}, r.title, r.url ? h("small", {}, r.url) : h("small", { class: "is-warn" }, "（沒有網址）"))));
      const noUrl = refs.filter((r) => !r.url).length;
      count.textContent = refs.length ? `會變成 ${refs.length} 筆${noUrl ? `，其中 ${noUrl} 筆沒有網址` : ""}：` : "";
      btnAdd.disabled = !refs.length;
      if (btnReplace) btnReplace.disabled = !refs.length;
    };
    ta.addEventListener("input", draw);
    const overlay = h("div", { class: "tb-overlay", onmousedown: (e) => { if (e.target === overlay) close(); } },
      h("div", { class: "tb-card", role: "dialog", "aria-modal": "true", "aria-label": "一次貼上整份參考資料" },
        h("div", { class: "tb-head" }, h("h2", {}, "一次貼上整份參考資料"), h("button", { type: "button", class: "tb-x", title: "關閉", onclick: close }, "✕")),
        h("p", { class: "tb-help" }, "把整份參考資料複製貼到下面，一行一筆。前面的編號、「參考文獻」這類標題會自動拿掉，網址會自動抓出來（[閱讀資料](網址) 或直接貼網址都可以）。下面可以先看拆好的樣子。"),
        ta,
        h("div", { class: "bp-scroll" }, count, preview),
        h("div", { class: "tb-foot" }, h("span"), h("div", { class: "tb-foot-r" }, h("button", { type: "button", class: "ad-btn", onclick: close }, "取消"), btnReplace, btnAdd))));
    document.body.append(overlay);
    document.addEventListener("keydown", onKey);
    ta.focus();
  };
  const formEl = (fields, data, ctx) => {
    const grid = h("div", { class: "ad-grid" });
    fields.forEach((f) => grid.append(fieldEl(f, data[f.name], ctx)));
    return grid;
  };

  /* ---------- schemas ---------- */
  const topicOptions = () => TOPICS.map((t) => [t.slug, `${t.ocean}｜${t.name}`]);
  const teamOptions = () => [["", "（口袋營養獅營養師團隊）"], ...state.team.map((m) => [m.slug, m.data.name || m.slug])];
  const QUESTION = [
    { name: "type", label: "題型", type: "select", options: [["single", "單選題"], ["tf", "是非題（選項自動是「對／錯」）"]], default: "single" },
    { name: "question", label: "題目", wide: true },
    { name: "options", label: "選項", type: "strings", item: "選項", hint: "單選題才需要，建議 3～4 個；是非題不用填" },
    { name: "answer", label: "正確答案是第幾個", type: "number", min: 1, default: 1, hint: "單選題填第幾個選項；是非題 1＝對、2＝錯" },
    { name: "explanation", label: "解說", type: "textarea", wide: true, hint: "作答後顯示，答對答錯都會看到" },
  ];
  const ARTICLE = () => [
    { name: "title", label: "標題", required: true, wide: true },
    { name: "topic", label: "屬於哪一洋", type: "select", options: topicOptions(), required: true },
    { name: "port_name", label: "港口名稱", hint: "地圖上的港口大字，2～5 個字，例如「份數港」" },
    { name: "author", label: "作者", type: "select", options: teamOptions() },
    { name: "date", label: "發布時間", type: "datetime", hint: "設成未來的時間就會排程，到時間自動上架（最晚延遲約 1 小時）" },
    { name: "excerpt", label: "摘要", type: "textarea", wide: true, hint: "顯示在文章列表與首頁，約 50 字" },
    { name: "cover", label: "封面照片", type: "image", img: "cover", hint: imgHint("cover", "重點放中間，列表的小卡會裁切兩側。") },
    { name: "cover_alt", label: "照片說明（替代文字）", hint: "一句話描述照片內容" },
    { name: "youtube", label: "YouTube 影片網址", wide: true, hint: "會顯示在文章最上方" },
    { name: "body", label: "內文", type: "markdown", hint: "可以從 Google 文件複製貼上；工具列可插入圖片、表格和 IG 貼文（IG 按鈕，或把貼文網址單獨放一行）。表格用工具列的 ▦ 按鈕，像試算表一樣點格子打字；從 Excel／Google 試算表複製的表格直接貼上也會自動轉好" },
    { name: "questions", label: "靠港小測驗", type: "list", item: "題", fields: QUESTION, newItem: { type: "single", answer: 1 }, hint: "讀者答完全部題目（不用全對）就能集章，建議 3 題" },
    { name: "references", label: "參考資料", type: "list", item: "筆", bulk: true, hint: "整份寫好的參考資料，按「📋 一次貼上整份」就會自動拆成一筆一筆", fields: [{ name: "title", label: "名稱", wide: true }, { name: "url", label: "網址", wide: true }] },
    { name: "featured", label: "設為首頁精選", type: "checkbox" },
    { name: "draft", label: "先隱藏（不在網站顯示）", type: "checkbox", hint: "還沒寫完，或想暫時下架時打開" },
    { name: "url_slug", label: "網址代稱", hint: "小寫英文、數字和連字號，例如 smart-carb-choice。上架後請不要再改" },
    { name: "type", label: "類型", type: "select", options: ["SEO 文", "衛教文"], default: "SEO 文" },
    { name: "seo_title", label: "SEO 搜尋標題", hint: "30 字內；留空會用文章標題" },
    { name: "seo_description", label: "SEO 描述", type: "textarea", hint: "80 字內；留空會用摘要" },
    { name: "keywords", label: "關鍵字", hint: "用頓號或逗號分隔" },
    { name: "editor_note", label: "備註（不會顯示在網站）", type: "textarea", wide: true },
  ];
  const EVENT = [
    { name: "title", label: "活動名稱", required: true, wide: true },
    { name: "kind", label: "類型", type: "select", options: ["講座", "活動", "品牌合作"], default: "講座" },
    { name: "date", label: "活動日期", type: "date" },
    { name: "location", label: "地點" },
    { name: "partner", label: "合作單位" },
    { name: "cover", label: "封面照片", type: "image", img: "cover", hint: imgHint("cover") },
    { name: "cover_caption", label: "封面照片說明", wide: true, hint: "顯示在封面照片下方的小字，可以不填" },
    { name: "body", label: "活動紀錄", type: "markdown", hint: "內文裡也可以插入照片" },
    { name: "gallery", label: "更多照片", type: "list", item: "張", hint: "照片會排在活動紀錄下方，每張都可以加一行說明小字", fields: [
      { name: "image", label: "照片", type: "image", img: "photo", hint: imgHint("photo") },
      { name: "caption", label: "照片說明", type: "textarea", rows: 2, hint: "顯示在這張照片下方的小字，例如「現場學員一起練習看營養標示」" },
    ] },
    { name: "media", label: "影片與 IG 貼文", type: "list", item: "則", hint: "每一則選一種：貼 IG 貼文／Reels 或 YouTube 的網址，或直接上傳短影片", fields: [
      { name: "link", label: "IG 或 YouTube 網址", wide: true, hint: "例如 https://www.instagram.com/p/xxxx/ 或 https://youtu.be/xxxx。IG 帳號要是公開的才看得到" },
      { name: "video", label: "或上傳影片", type: "video", wide: true, hint: `MP4／MOV，${VIDEO_MAX_MB} MB 以下，建議 1 分鐘內。影片很吃流量，長的影片請發在 IG 或 YouTube 再貼連結` },
      { name: "caption", label: "說明", type: "textarea", rows: 2, wide: true, hint: "顯示在下方的小字，可以不填" },
    ] },
    { name: "draft", label: "先隱藏（不在網站顯示）", type: "checkbox" },
  ];
  const RESOURCE = [
    { name: "title", label: "講義名稱", required: true, wide: true, hint: "例如「外食族的聰明點餐術｜講座講義」" },
    { name: "kind", label: "類型", type: "select", options: ["講座講義", "圖卡", "紀錄表", "其他"], default: "講座講義" },
    { name: "date", label: "上架日期", type: "date", hint: "新的排前面；填未來的日期會到那天才出現" },
    { name: "file", label: "PDF 檔案", type: "file", wide: true, hint: `只有登入的航海護照會員下載得到。超過 10 MB 會自動壓縮圖片（文字不變），壓縮後要在 ${PDF_MAX_MB} MB 以下。PPT、Word 請先「另存為 PDF」` },
    { name: "link", label: "或貼連結", wide: true, hint: "檔案放在 Google 雲端硬碟也可以（共用設定改成「知道連結的任何人」）。網站上一樣要登入才看得到按鈕，但連結本身是公開的，被轉傳就擋不住；想確實限會員，請用上傳 PDF。有上傳 PDF 的話這格空著" },
    { name: "cover", label: "封面圖", type: "image", img: "inline", hint: imgHint("inline", "可以用講義第一頁的截圖，網站會顯示上半部。不放的話會顯示小海獅") },
    { name: "description", label: "一句話介紹", type: "textarea", rows: 2, wide: true, hint: "例如「整理了便利商店、自助餐、早餐店的搭配方式」" },
    { name: "related", label: "相關內容連結", wide: true, hint: "可以不填。例如這場講座的靠港紀錄 /events/網址代稱/，或相關文章 /articles/網址代稱/" },
    { name: "draft", label: "先隱藏（不在網站顯示）", type: "checkbox" },
  ];
  const TEAM = [
    { name: "name", label: "名字", required: true, hint: "例如 海獅營養師" },
    { name: "role", label: "職稱", default: "營養師" },
    { name: "avatar", label: "插畫或照片", type: "image", img: "avatar", hint: imgHint("avatar", "腳底貼齊下緣。") },
    { name: "order", label: "排列順序", type: "number", default: 9 },
    { name: "education", label: "學歷", type: "strings", item: "筆", hint: "一行一筆，例如「臺灣師範大學 營養科學碩士學位學程」" },
    { name: "experience", label: "經歷", type: "strings", item: "筆", hint: "一行一筆，例如「○○醫院 臨床營養師（2019–2023）」" },
    { name: "licenses", label: "證照", type: "strings", item: "張", hint: "一行一張，例如「中華民國營養師證書」「糖尿病衛教師」" },
    { name: "specialty", label: "專長", hint: "用「、」分隔" },
    { name: "greeting", label: "一句招呼語", wide: true, hint: "顯示在插畫旁的對話框" },
    { name: "body", label: "自我介紹", type: "markdown" },
  ];
  const ANNOUNCEMENTS = [
    { name: "enabled", label: "顯示最上方公告列", type: "checkbox", default: true },
    { name: "speed", label: "每則停留秒數", type: "number", min: 2, max: 15, default: 4 },
    { name: "items", label: "公告", type: "list", item: "則", keepEmpty: true, hint: "會依照順序輪流顯示", fields: [
      { name: "label", label: "小標籤", hint: "例如 近期活動、Podcast、新文章" },
      { name: "text", label: "公告文字", wide: true, hint: "約 25 字內，手機上太長會被截掉" },
      { name: "link", label: "連結", hint: "站內文章可以只填 /articles/網址代稱/" },
      { name: "link_text", label: "連結文字", default: "看看" },
      { name: "start", label: "開始顯示日期", type: "date", hint: "留空就是馬上開始" },
      { name: "end", label: "結束顯示日期", type: "date", hint: "過了這天自動下架；留空就一直顯示" },
    ] },
  ];
  const PROMO = [
    { name: "items", label: "活動", type: "list", item: "個活動", keepEmpty: true, hint: "首頁橫幅依照順序由上往下排；彈窗每次只跳一個，越上面越優先", newItem: { enabled: true, banner: true, label: "近期活動", button_text: "了解活動詳情" }, fields: [
      { name: "enabled", label: "開啟這個活動", type: "checkbox", default: true },
      { name: "title", label: "活動名稱", wide: true },
      { name: "label", label: "小標籤", default: "近期活動" },
      { name: "date_text", label: "時間地點", hint: "例如 11/5（四）14:00–16:00・台北" },
      { name: "text", label: "活動說明", type: "textarea", wide: true, hint: "按 Enter 換行，網站上也會換行" },
      { name: "image", label: "活動圖片", type: "image", img: "poster", hint: imgHint("poster", "海報會完整顯示不裁切。") },
      { name: "button_text", label: "按鈕文字", default: "了解活動詳情" },
      { name: "link", label: "按鈕連結", wide: true },
      { name: "banner", label: "顯示首頁橫幅", type: "checkbox", default: true },
      { name: "popup", label: "跳出彈窗", type: "checkbox" },
      { name: "start", label: "開始日期", type: "date", hint: "留空就是馬上開始" },
      { name: "end", label: "結束日期", type: "date", hint: "過了這天自動下架" },
    ] },
  ];
  const PARTNERS = [
    { name: "partners", label: "合作夥伴", type: "list", item: "個夥伴", keepEmpty: true, fields: [
      { name: "name", label: "名稱" },
      { name: "url", label: "網址" },
      { name: "logo", label: "Logo", type: "image", img: "logo", hint: imgHint("logo", "放上前請先取得對方同意。") },
    ] },
  ];

  /* ---------- views ---------- */
  const header = (title, ...actions) => h("div", { class: "ad-head" }, h("h1", {}, title), h("div", { class: "ad-actions" }, actions));
  const statusOf = (d) => {
    if (d.draft) return ["草稿／隱藏", "is-draft"];
    if (d.date && new Date(d.date) > new Date()) return [`排程 ${dateText(d.date)}`, "is-scheduled"];
    return ["已上線", "is-live"];
  };

  // Articles / events / team share one list + editor
  const COLLECTIONS = {
    articles: { title: "文章", item: "文章", schema: ARTICLE, folder: "articles", sort: (a, b) => String(b.data.date || "").localeCompare(String(a.data.date || "")),
      row: (e) => { const t = TOPICS.find((x) => x.slug === e.data.topic); const [s, c] = statusOf(e.data); return [e.data.title || "（沒有標題）", `${t ? t.ocean : "—"}・${e.data.port_name || "—"}`, dateText(e.data.date), h("span", { class: `ad-chip ${c}` }, s), (e.data.questions || []).length ? `${e.data.questions.length} 題` : h("span", { class: "ad-chip is-warn" }, "沒有題目")]; },
      cols: ["標題", "海域・港口", "發布時間", "狀態", "小測驗"] },
    events: { title: "靠港紀錄（活動花絮）", item: "花絮", schema: () => EVENT, folder: "events", sort: (a, b) => String(b.data.date || "").localeCompare(String(a.data.date || "")),
      row: (e) => [e.data.title || "（沒有標題）", e.data.kind || "", dateText(e.data.date), h("span", { class: `ad-chip ${e.data.draft ? "is-draft" : "is-live"}` }, e.data.draft ? "隱藏" : "已上線")],
      cols: ["活動", "類型", "日期", "狀態"] },
    resources: { title: "講義下載", item: "講義", schema: () => RESOURCE, folder: "resources", sort: (a, b) => String(b.data.date || "").localeCompare(String(a.data.date || "")),
      row: (e) => { const [s, c] = statusOf(e.data); return [e.data.title || "（沒有標題）", e.data.kind || "", dateText(e.data.date), h("span", { class: `ad-chip ${c}` }, s), e.data.file ? "PDF" : e.data.link ? "連結" : h("span", { class: "ad-chip is-warn" }, "還沒放檔案")]; },
      cols: ["講義", "類型", "上架日期", "狀態", "檔案"] },
    team: { title: "營養師團隊", item: "營養師", schema: () => TEAM, folder: "team", sort: (a, b) => (a.data.order ?? 99) - (b.data.order ?? 99),
      row: (e) => [h("span", { class: "ad-who" }, e.data.avatar ? h("img", { src: e.data.avatar, alt: "" }) : null, e.data.name || e.slug), e.data.role || "", String(e.data.order ?? "")],
      cols: ["名字", "職稱", "順序"] },
  };

  const loadTeam = async () => {
    const { data } = await sb.from("cms_entries").select("slug,data").eq("collection", "team");
    state.team = (data || []).sort((a, b) => (a.data.order ?? 99) - (b.data.order ?? 99));
  };

  const listView = async (col) => {
    const C = COLLECTIONS[col];
    main.replaceChildren(header(C.title, h("button", { class: "ad-btn ad-btn-primary", onclick: () => editView(col, null) }, `＋ 新增${C.item}`)), h("p", { class: "ad-muted" }, "讀取中…"));
    const { data, error } = await sb.from("cms_entries").select("slug,data,updated_at").eq("collection", col);
    if (error) return main.replaceChildren(header(C.title), h("p", { class: "ad-msg is-error" }, errText(error)));
    const rows = (data || []).sort(C.sort);
    const search = h("input", { type: "search", class: "ad-search", placeholder: `搜尋${C.item}…` });
    const tbody = h("tbody");
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      tbody.replaceChildren(...rows.filter((e) => !q || JSON.stringify(e.data).toLowerCase().includes(q)).map((e) =>
        h("tr", { onclick: () => editView(col, e.slug) }, C.row(e).map((cell, i) => h("td", { "data-label": C.cols[i] }, cell)))));
      if (!tbody.children.length) tbody.append(h("tr", {}, h("td", { colspan: C.cols.length, class: "ad-muted" }, rows.length ? "找不到符合的項目" : `還沒有${C.item}，按右上角新增`)));
    };
    search.addEventListener("input", draw);
    draw();
    main.replaceChildren(
      header(C.title, h("button", { class: "ad-btn ad-btn-primary", onclick: () => editView(col, null) }, `＋ 新增${C.item}`)),
      search,
      h("table", { class: "ad-table is-clickable" }, h("thead", {}, h("tr", {}, C.cols.map((c) => h("th", {}, c)))), tbody),
    );
  };

  const editView = async (col, slug) => {
    const C = COLLECTIONS[col];
    if (col === "articles") await loadTeam();
    let entry = { slug: null, data: {}, body: "" };
    if (slug) {
      const { data, error } = await sb.from("cms_entries").select("slug,data,body").eq("collection", col).eq("slug", slug).maybeSingle();
      if (error || !data) return toast(errText(error || "找不到這一筆"), "error");
      entry = data;
    } else if (col === "articles") {
      entry.data = { date: new Date().toISOString(), type: "SEO 文", questions: [] };
    } else if (col === "resources") {
      entry.data = { date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" }), kind: "講座講義" };
    }
    const schema = C.schema();
    const values = { ...entry.data, body: entry.body };
    const form = h("form", { class: "ad-form", novalidate: true });
    if (col === "team") {
      form.append(fieldEl({ name: "__slug", label: "英文代稱", hint: "用在個人頁網址，例如 sealion。建立後不能再改", required: true }, entry.slug || "", C));
      if (entry.slug) $("input", form).disabled = true;
    }
    form.append(formEl(schema, values, C));
    // what saving will do right now: publish, schedule, or keep hidden
    const mode = () => {
      const d = $("[data-field=draft] input", form);
      if (d && d.checked) return "hidden";
      const t = col === "articles" && $("[data-field=date] input", form);
      if (t && t.value && new Date(t.value) > new Date()) return "scheduled";
      return "live";
    };
    const LABEL = { hidden: "儲存（先不公開）", scheduled: "排程發布", live: entry.slug ? "儲存並更新網站" : "發布" };
    const syncLabel = () => $$("[data-save]", main).forEach((b) => { b.textContent = LABEL[mode()]; });
    form.addEventListener("input", syncLabel);
    form.addEventListener("change", syncLabel);
    const save = async (e) => {
      e && e.preventDefault();
      const out = readFields(schema, form);
      const missing = schema.filter((f) => f.required && !out[f.name]);
      if (missing.length) return toast(`請填寫：${missing.map((f) => f.label).join("、")}`, "error");
      if (out.url_slug && !/^[a-z0-9-]+$/.test(out.url_slug)) return toast("網址代稱只能用小寫英文、數字和連字號", "error");
      let key = entry.slug;
      if (!key) {
        key = col === "team" ? ($("[data-field=__slug] input", form).value || "").trim() : newSlug();
        if (!/^[a-z0-9-]+$/.test(key)) return toast("英文代稱只能用小寫英文、數字和連字號", "error");
      }
      const body = out.body || "";
      delete out.body;
      if (col === "team") out.id = key;
      if (col === "articles" && entry.slug) out.updated = today();
      // keep fields this form doesn't show (so nothing written by older tools gets lost)
      const data = { ...entry.data, ...out };
      schema.forEach((f) => { if (!(f.name in out) && f.name !== "body") delete data[f.name]; });
      const btns = $$("[data-save]", main);
      btns.forEach((b) => { b.disabled = true; });
      const { error } = await sb.from("cms_entries").upsert({ collection: col, slug: key, data, body }, { onConflict: "collection,slug" });
      btns.forEach((b) => { b.disabled = false; });
      if (error) return toast(errText(error), "error");
      entry = { slug: key, data, body };
      const m = mode();
      toast(m === "hidden" ? "已儲存，網站上看不到（勾掉「先隱藏」再存就會上線）。"
        : m === "scheduled" ? `已排程！${dateText(data.date)} 會自動上架。`
        : savedMsg().replace("已儲存！", "已發布！"));
      LABEL.live = "儲存並更新網站";
      syncLabel();
      history.replaceState(null, "", `#${col}/${key}`);
    };
    const remove = async () => {
      if (!confirm(`確定要刪除這${C.item}嗎？刪除後網站上也會消失，沒辦法復原。`)) return;
      const { error } = await sb.from("cms_entries").delete().eq("collection", col).eq("slug", entry.slug);
      if (error) return toast(errText(error), "error");
      toast(`已刪除。${savedMsg().replace("已儲存！", "")}`);
      location.hash = col;
    };
    form.addEventListener("submit", save);
    const live = col === "articles" && entry.slug && !entry.data.draft ? `/articles/${entry.data.url_slug || entry.slug}/` : col === "team" && entry.slug ? `/team/${entry.slug}/` : null;
    main.replaceChildren(
      header(entry.slug ? `編輯${C.item}` : `新增${C.item}`,
        h("a", { class: "ad-btn", href: `#${col}` }, "← 回列表"),
        live ? h("a", { class: "ad-btn", href: live, target: "_blank", rel: "noopener" }, "看網站上的樣子") : null,
        entry.slug ? h("button", { class: "ad-btn is-danger", type: "button", onclick: remove }, "刪除") : null,
        h("button", { class: "ad-btn ad-btn-primary", type: "button", "data-save": true, onclick: save }, "儲存")),
      col === "team" ? null : h("p", { class: "ad-note" }, "按下發布就會直接上線（約 3 分鐘內網站更新）。還沒寫完就勾「先隱藏」；文章把發布時間設在未來就是排程。"),
      form,
      h("div", { class: "ad-savebar" }, h("button", { class: "ad-btn ad-btn-primary", type: "button", "data-save": true, onclick: save }, "儲存")),
    );
    syncLabel();
  };

  // Single settings documents
  const DOCS = {
    announcements: { title: "跑馬燈（最上方公告列）", schema: ANNOUNCEMENTS, folder: "announcements" },
    promo: { title: "首頁活動橫幅與彈窗", schema: PROMO, folder: "promo" },
    partners: { title: "合作夥伴", schema: PARTNERS, folder: "partners" },
  };
  const docView = async (key) => {
    const D = DOCS[key];
    main.replaceChildren(header(D.title), h("p", { class: "ad-muted" }, "讀取中…"));
    const { data, error } = await sb.from("cms_docs").select("data").eq("key", key).maybeSingle();
    if (error) return main.replaceChildren(header(D.title), h("p", { class: "ad-msg is-error" }, errText(error)));
    const current = (data && data.data) || {};
    const form = h("form", { class: "ad-form", novalidate: true }, formEl(D.schema, current, D));
    const save = async (e) => {
      e && e.preventDefault();
      const out = { ...current, ...readFields(D.schema, form) };
      const { error: err } = await sb.from("cms_docs").upsert({ key, data: out });
      if (err) return toast(errText(err), "error");
      toast(savedMsg());
    };
    form.addEventListener("submit", save);
    main.replaceChildren(header(D.title, h("a", { class: "ad-btn", href: key === "partners" ? "/partners/" : "/", target: "_blank", rel: "noopener" }, "看網站"), h("button", { class: "ad-btn ad-btn-primary", type: "button", onclick: save }, "儲存")), form,
      h("div", { class: "ad-savebar" }, h("button", { class: "ad-btn ad-btn-primary", type: "button", onclick: save }, "儲存")));
  };

  const LEVELS = ["港邊見習生", "初次啟航者", "港灣巡航者", "近海探索者", "外海冒險者", "跨海航行者", "遠洋探險家", "大洋領航家", "極地遠征家", "環洋航行家"];
  const membersView = async () => {
    main.replaceChildren(header("會員管理"), h("p", { class: "ad-muted" }, "讀取中…"));
    const { data, error } = await sb.rpc("admin_members");
    if (error) return main.replaceChildren(header("會員管理"), h("p", { class: "ad-msg is-error" }, errText(error)));
    const owner = state.role === "owner";
    const search = h("input", { type: "search", class: "ad-search", placeholder: "搜尋暱稱、Email、學員編號…" });
    const tbody = h("tbody");
    const roleCell = (m) => {
      if (!owner || m.id === state.user.id) return m.staff_role === "owner" ? "管理者" : m.staff_role === "editor" ? "營養師" : "會員";
      const sel = h("select", {}, [["", "會員"], ["editor", "營養師"], ["owner", "管理者"]].map(([v, t]) => h("option", { value: v, selected: (m.staff_role || "") === v }, t)));
      sel.addEventListener("change", async () => {
        const label = sel.options[sel.selectedIndex].text;
        if (!confirm(`把 ${m.nickname}（${m.email}）設成「${label}」？`)) { sel.value = m.staff_role || ""; return; }
        const { error: err } = await sb.rpc("set_staff_role", { p_user: m.id, p_role: sel.value });
        if (err) { sel.value = m.staff_role || ""; return toast(errText(err), "error"); }
        m.staff_role = sel.value || null;
        toast(`已把 ${m.nickname} 設成「${label}」`);
      });
      return sel;
    };
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      tbody.replaceChildren(...data.filter((m) => !q || `${m.nickname} ${m.email} ${m.member_no}`.toLowerCase().includes(q)).map((m) =>
        h("tr", {},
          h("td", { "data-label": "學員編號" }, m.member_no),
          h("td", { "data-label": "暱稱" }, m.nickname),
          h("td", { "data-label": "Email" }, m.email),
          h("td", { "data-label": "學習目標" }, (m.goals || []).map((g) => (TOPICS.find((t) => t.slug === g) || {}).ocean || g).join("、")),
          h("td", { "data-label": "章／等級" }, `${m.stamps} 章・${LEVELS[(m.level || 1) - 1]}`),
          h("td", { "data-label": "註冊" }, dateText(m.created_at)),
          h("td", { "data-label": "權限" }, roleCell(m)))));
    };
    search.addEventListener("input", draw);
    draw();
    main.replaceChildren(
      header(`會員管理（${data.length} 人）`),
      h("p", { class: "ad-muted" }, owner ? "要讓其他營養師進後台：請他先到官網註冊航海護照，再在這裡把他的權限改成「營養師」。" : "只有管理者可以修改權限。"),
      search,
      h("table", { class: "ad-table" }, h("thead", {}, h("tr", {}, ["學員編號", "暱稱", "Email", "學習目標", "章／等級", "註冊", "權限"].map((c) => h("th", {}, c)))), tbody),
    );
  };

  /* ---------- dashboard ---------- */
  const ago = (iso) => {
    if (!iso) return "";
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return "剛剛";
    if (m < 60) return `${m} 分鐘前`;
    if (m < 24 * 60) return `${Math.round(m / 60)} 小時前`;
    return `${Math.round(m / 1440)} 天前`;
  };
  const dayOnly = (v) => (v ? String(v).slice(0, 10) : "");
  const showingNow = (x) => { const t = today(); return (!x.start || dayOnly(x.start) <= t) && (!x.end || dayOnly(x.end) >= t); };
  const expired = (x) => x.end && dayOnly(x.end) < today();
  const COL_NAME = { articles: "文章", events: "靠港紀錄", team: "營養師" };

  const dashboardView = async () => {
    main.replaceChildren(header("總覽"), h("p", { class: "ad-muted" }, "讀取中…"));
    const [ent, docs, mem] = await Promise.all([
      sb.from("cms_entries").select("collection,slug,data,updated_at,updated_by"),
      sb.from("cms_docs").select("key,data,updated_at,updated_by"),
      sb.rpc("admin_members"),
    ]);
    if (ent.error) return main.replaceChildren(header("總覽"), h("p", { class: "ad-msg" }, errText(ent.error)));
    const entries = ent.data || [];
    const D = Object.fromEntries((docs.data || []).map((d) => [d.key, d.data || {}]));
    const members = mem.data || [];
    const who = Object.fromEntries(members.map((m) => [m.id, m.nickname || "營養師"]));
    const of = (c) => entries.filter((e) => e.collection === c);
    const arts = of("articles"), events = of("events"), team = of("team");
    const now = new Date();
    const live = arts.filter((a) => !a.data.draft && !(a.data.date && new Date(a.data.date) > now));
    const scheduled = arts.filter((a) => !a.data.draft && a.data.date && new Date(a.data.date) > now)
      .sort((a, b) => String(a.data.date).localeCompare(String(b.data.date)));
    const drafts = arts.filter((a) => a.data.draft);
    const weekAgo = Date.now() - 7 * 86400000;
    const newMembers = members.filter((m) => new Date(m.created_at) > weekAgo).length;
    const stampsTotal = members.reduce((n, m) => n + (m.stamps || 0), 0);
    const ann = D.announcements || {}, annItems = ann.items || [];
    const annOn = ann.enabled === false ? [] : annItems.filter(showingNow);
    const promos = (D.promo && D.promo.items) || [];
    const promoOn = promos.filter((p) => p.enabled && showingNow(p));
    const partners = (D.partners && D.partners.partners) || [];

    // things worth doing, most useful first
    const todo = [];
    const pushTodo = (text, href, list) => { if (list.length) todo.push({ text: text(list.length), href, names: list.map((e) => e.data ? (e.data.title || e.data.name || e.slug) : (e.title || e.text || e.name || "")).slice(0, 4) }); };
    pushTodo((n) => `${n} 篇文章還沒有小測驗，讀者沒辦法集章`, "#articles", live.filter((a) => !(a.data.questions || []).length));
    pushTodo((n) => `${n} 篇文章沒有封面照片`, "#articles", live.filter((a) => !a.data.cover));
    pushTodo((n) => `${n} 篇文章沒有摘要（列表和分享時會不好看）`, "#articles", live.filter((a) => !a.data.excerpt));
    pushTodo((n) => `${n} 篇文章沒有港口名稱，地圖上會用標題代替`, "#articles", live.filter((a) => !a.data.port_name));
    pushTodo((n) => `${n} 篇草稿還沒發布`, "#articles", drafts);
    pushTodo((n) => `${n} 位營養師的介紹還沒寫完（招呼語、學歷、經歷或證照）`, "#team",
      team.filter((t) => !t.data.greeting || !(t.data.education || "").length || !(t.data.experience || []).length || !(t.data.licenses || []).length));
    pushTodo((n) => `${n} 則跑馬燈已經過期，可以刪掉或換新的`, "#announcements", annItems.filter(expired));
    pushTodo((n) => `${n} 個活動已經結束，記得關掉或寫一篇靠港紀錄`, "#promo", promos.filter((p) => p.enabled && expired(p)));
    pushTodo((n) => `${n} 個合作夥伴沒有 Logo`, "#partners", partners.filter((p) => !p.logo));
    const lastEvent = events.filter((e) => !e.data.draft).map((e) => e.data.date).sort().pop();
    if (!lastEvent || new Date(lastEvent) < Date.now() - 60 * 86400000)
      todo.push({ text: lastEvent ? `靠港紀錄上一次是 ${dateText(lastEvent)}，最近有講座或活動可以分享嗎？` : "還沒有靠港紀錄，辦完講座或活動記得放照片", href: "#events/new", names: [] });
    if (!annOn.length) todo.push({ text: "現在沒有正在顯示的跑馬燈", href: "#announcements", names: [] });

    const recent = [...entries.map((e) => ({ t: e.updated_at, by: e.updated_by, text: `${COL_NAME[e.collection]}「${e.data.title || e.data.name || e.slug}」`, href: `#${e.collection}/${e.slug}` })),
      ...(docs.data || []).map((d) => ({ t: d.updated_at, by: d.updated_by, text: { announcements: "跑馬燈", promo: "活動橫幅／彈窗", partners: "合作夥伴" }[d.key], href: `#${d.key}` }))]
      .filter((r) => r.t).sort((a, b) => String(b.t).localeCompare(String(a.t))).slice(0, 6);

    const stat = (num, label, sub, href) => h("a", { class: "ad-stat", href }, h("b", {}, String(num)), h("span", {}, label), sub ? h("small", {}, sub) : null);
    const site = h("div", { class: "ad-site" }, h("span", { class: "ad-dot" }), h("span", { "data-site-status": true }, "正在檢查網站狀態…"));
    const card = (title, ...kids) => h("section", { class: "ad-card" }, h("h2", {}, title), ...kids);

    main.replaceChildren(
      header(`${state.nickname ? state.nickname + "，" : ""}歡迎回來 👋`,
        h("a", { class: "ad-btn", href: "/", target: "_blank", rel: "noopener" }, "看官網 ↗"),
        h("a", { class: "ad-btn ad-btn-primary", href: "#articles/new" }, "＋ 寫新文章")),
      site,
      h("div", { class: "ad-stats" },
        stat(live.length, "篇文章上線中", scheduled.length || drafts.length ? `排程 ${scheduled.length}・草稿 ${drafts.length}` : null, "#articles"),
        stat(members.length, "位航海護照會員", newMembers ? `這週新加入 ${newMembers} 位` : "這週還沒有新會員", "#members"),
        stat(stampsTotal, "個章被集走", members.length ? `平均每人 ${(stampsTotal / members.length).toFixed(1)} 個` : null, "#members"),
        stat(annOn.length + promoOn.length, "則宣傳正在顯示", `跑馬燈 ${annOn.length}・活動 ${promoOn.length}`, "#promo")),
      h("div", { class: "ad-cols" },
        card(`可以做的事${todo.length ? `（${todo.length}）` : ""}`,
          todo.length
            ? h("ul", { class: "ad-todo" }, todo.map((t) => h("li", {}, h("a", { href: t.href }, t.text, " →"), t.names.length ? h("small", {}, t.names.join("、")) : null)))
            : h("p", { class: "ad-muted" }, "都處理好了，太棒了 🎉")),
        h("div", { class: "ad-stack" },
          card("即將上架",
            scheduled.length
              ? h("ul", { class: "ad-plain" }, scheduled.slice(0, 5).map((a) => h("li", {}, h("a", { href: `#articles/${a.slug}` }, a.data.title || a.slug), h("small", {}, dateText(a.data.date)))))
              : h("p", { class: "ad-muted" }, "目前沒有排程的文章。把發布時間設在未來，就能先寫好、到時間自動上架。")),
          card("最近的修改",
            recent.length
              ? h("ul", { class: "ad-plain" }, recent.map((r) => h("li", {}, h("a", { href: r.href }, r.text), h("small", {}, `${who[r.by] || ""} ${ago(r.t)}`.trim()))))
              : h("p", { class: "ad-muted" }, "還沒有修改紀錄")))),
      h("p", { class: "ad-muted ad-small" }, "首頁標語、按鈕文字這些固定文字，請跟 Claude 說要改什麼。"),
    );
    checkSite($("[data-site-status]", main));
  };

  // Last site update, from the public GitHub Actions list (no key needed)
  const checkSite = async (el) => {
    const dot = el.previousElementSibling;
    try {
      const r = await fetch("https://api.github.com/repos/codare2026/codare-website/actions/workflows/deploy.yml/runs?per_page=10", { headers: { Accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error(r.status);
      // Saving a few things in a row queues several updates; GitHub cancels the extra ones because
      // a newer update already covers them. A cancelled run is not a failure, so skip it.
      const run = ((await r.json()).workflow_runs || []).find((x) => x.conclusion !== "cancelled");
      if (!run) throw new Error("none");
      if (run.status !== "completed") { dot.dataset.s = "busy"; el.textContent = `網站正在更新中（${ago(run.created_at)}開始，大約 2～3 分鐘）`; return; }
      if (run.conclusion === "success") { dot.dataset.s = "ok"; el.textContent = `網站正常運作中・上次更新 ${ago(run.updated_at)}`; return; }
      dot.dataset.s = "bad";
      el.textContent = `上次更新沒有成功（${ago(run.updated_at)}），網站還是顯示前一版。請跟 Claude 說一聲。`;
    } catch (e) {
      dot.dataset.s = "";
      el.textContent = "暫時查不到網站更新狀態（不影響編輯）";
    }
  };

  /* ---------- routing ---------- */
  const route = () => {
    const [tab, slug] = (location.hash.slice(1) || "home").split("/");
    $$("[data-tab]").forEach((a) => a.classList.toggle("is-on", a.dataset.tab === tab));
    window.scrollTo(0, 0);
    if (COLLECTIONS[tab]) return slug ? editView(tab, slug === "new" ? null : slug) : listView(tab);
    if (DOCS[tab]) return docView(tab);
    if (tab === "members") return membersView();
    if (tab === "home") return dashboardView();
    location.hash = "home";
  };

  /* ---------- sign in ---------- */
  const showLogin = (msg) => {
    $("[data-boot]").hidden = true;
    $("[data-app]").hidden = true;
    $("[data-login]").hidden = false;
    const m = $("[data-login-msg]");
    m.textContent = msg || "";
    m.hidden = !msg;
  };
  const start = async () => {
    const { data: s } = await sb.auth.getSession();
    if (!s.session) return showLogin();
    state.user = s.session.user;
    const { data: me } = await sb.from("staff").select("role").eq("user_id", state.user.id).maybeSingle();
    if (!me) return showLogin(`${state.user.email} 還不是營養師帳號。請管理者在「會員管理」把你設成營養師後，再重新整理這一頁。`);
    state.role = me.role;
    sb.from("members").select("nickname").eq("id", state.user.id).maybeSingle().then(({ data: m }) => {
      if (m && m.nickname) { state.nickname = m.nickname; if ((location.hash.slice(1) || "home") === "home") { const t = $(".ad-head h1", main); if (t) t.textContent = `${m.nickname}，歡迎回來 👋`; } }
    });
    const { data: ready } = await sb.rpc("cms_deploy_ready");
    state.deployReady = !!ready;
    $("[data-me]").textContent = `${state.user.email}（${me.role === "owner" ? "管理者" : "營養師"}）`;
    $$("[data-owner-only]").forEach((el) => { el.hidden = me.role !== "owner"; });
    $("[data-boot]").hidden = true;
    $("[data-login]").hidden = true;
    $("[data-app]").hidden = false;
    route();
  };
  $("[data-login-form]").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await sb.auth.signInWithPassword({ email: String(f.get("email")).trim(), password: f.get("password") });
    if (error) return showLogin(String(error.message).includes("Invalid login") ? "Email 或密碼不正確" : String(error.message).includes("not confirmed") ? "這個 Email 還沒完成驗證，請先到官網登入頁輸入驗證碼。" : errText(error));
    start();
  });
  $("[data-logout]").addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
  addEventListener("hashchange", () => { if (!$("[data-app]").hidden) route(); });
  start().catch((e) => showLogin(errText(e)));
})();
