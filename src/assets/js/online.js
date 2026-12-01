// 右上角「● N 人在線上」：每個開著網站的分頁加入同一個 Supabase Realtime 頻道（Presence），
// 數頻道裡有幾個人。不存任何資料、不記錄是誰，關掉分頁就離開。
// 等頁面載入完、瀏覽器有空時才連線，不拖慢開頁速度。
(() => {
  const badge = document.querySelector("[data-online]");
  const cfgEl = document.querySelector("[data-supabase-public]");
  if (!badge || !cfgEl || !("WebSocket" in window)) return;
  const cfg = JSON.parse(cfgEl.textContent);
  const count = badge.querySelector("b");

  const start = () => {
    const ready = window.supabase
      ? Promise.resolve()
      : new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
          s.onload = resolve;
          s.onerror = reject;
          document.head.append(s);
        });
    ready.then(() => {
      const client = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const me = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const channel = client.channel(`site-online:${location.hostname}`, { config: { presence: { key: me } } });
      const update = () => {
        const n = Object.keys(channel.presenceState()).length;
        if (!n) return;
        count.textContent = n;
        badge.hidden = false;
      };
      channel
        .on("presence", { event: "sync" }, update)
        .subscribe((status) => {
          if (status === "SUBSCRIBED") channel.track({ at: Date.now() });
        });
    }).catch(() => {});
  };

  const later = () => ("requestIdleCallback" in window ? requestIdleCallback(start, { timeout: 3000 }) : setTimeout(start, 1500));
  if (document.readyState === "complete") later();
  else addEventListener("load", later, { once: true });
})();
