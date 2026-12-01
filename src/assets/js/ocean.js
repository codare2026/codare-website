// Sea map: tap a port → the boat sails there along the sea lanes (around land, never over it)
// → docking overlay → open the page.
// Ctrl/⌘-click, middle-click and reduced motion skip the animation and open normally.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DOCK_MS = 900;
  const MIN_SAIL = 700, MAX_SAIL = 1600, SPEED = 1.1; // map px per ms
  const dock = document.querySelector("[data-dock]");
  let busy = false;

  // Shortest way between two lane points (Dijkstra; the network is tiny)
  const route = (sea, from, to) => {
    const dist = (a, b) => Math.hypot(sea.nodes[a][0] - sea.nodes[b][0], sea.nodes[a][1] - sea.nodes[b][1]);
    const next = {};
    sea.edges.forEach(([a, b]) => { (next[a] ||= []).push(b); (next[b] ||= []).push(a); });
    const best = { [from]: 0 }, prev = {}, open = new Set([from]);
    while (open.size) {
      const cur = [...open].reduce((m, n) => (best[n] < best[m] ? n : m));
      open.delete(cur);
      if (cur === to) break;
      (next[cur] || []).forEach((n) => {
        const d = best[cur] + dist(cur, n);
        if (best[n] === undefined || d < best[n]) { best[n] = d; prev[n] = cur; open.add(n); }
      });
    }
    if (best[to] === undefined) return [];
    const path = [to];
    while (path[0] !== from) path.unshift(prev[path[0]]);
    return path.map((n) => sea.nodes[n]);
  };

  document.querySelectorAll("[data-seamap]").forEach((map) => {
    const W = +map.dataset.w, H = +map.dataset.h;
    const sea = JSON.parse(map.querySelector("[data-sea]").textContent);
    const boat = map.querySelector("[data-boat]");
    const scroller = map.closest("[data-seamap-scroll]");
    // Signed-in members: the boat waits where they last docked (or at their first goal) if that sea has ports
    try {
      const keyed = [localStorage, sessionStorage].some((st) => Object.keys(st).some((k) => /^sb-.+-auth-token$/.test(k)));
      const ocean = keyed && localStorage.getItem("cd_boat_ocean");
      const port = ocean && map.querySelector(`.port-main[data-ocean="${ocean}"]:not(.is-building)`);
      if (port && sea.nodes[port.dataset.node]) {
        const [x, y] = sea.nodes[port.dataset.node];
        boat.dataset.node = port.dataset.node;
        boat.style.setProperty("--x", (x / W) * 100 + "%");
        boat.style.setProperty("--y", (y / H) * 100 + "%");
      }
    } catch (e) {}
    const home = { left: boat.style.getPropertyValue("--x"), top: boat.style.getPropertyValue("--y"), node: boat.dataset.node };

    const place = ([x, y]) => {
      boat.style.left = (x / W) * 100 + "%";
      boat.style.top = (y / H) * 100 + "%";
    };
    const follow = (x) => {
      if (scroller.scrollWidth <= scroller.clientWidth) return;
      scroller.scrollLeft = (x / W) * map.offsetWidth - scroller.clientWidth / 2;
    };

    // On narrow screens the world map scrolls sideways: start with the boat (Taiwan) in view
    follow(sea.nodes[boat.dataset.node][0]);
    // Docking at a port remembers it as the boat's next starting point
    map.addEventListener("click", (e) => {
      const link = e.target.closest("[data-sail]");
      if (link && link.dataset.ocean) try { localStorage.setItem("cd_boat_ocean", link.dataset.ocean); } catch (err) {}
    });

    // The boat's last stop is on top of the port's round pin, in map pixels
    const pinPoint = (link) => {
      const box = map.getBoundingClientRect();
      const pin = (link.querySelector(".port-pin") || link).getBoundingClientRect();
      return [((pin.left + pin.width / 2 - box.left) / box.width) * W, ((pin.top + pin.height / 2 - box.top) / box.height) * H];
    };

    const sail = (points, done) => {
      const segs = [];
      let total = 0;
      for (let i = 1; i < points.length; i++) {
        const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        segs.push({ a: points[i - 1], b: points[i], from: total, len });
        total += len;
      }
      const ms = Math.min(MAX_SAIL, Math.max(MIN_SAIL, total / SPEED));
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
      const start = performance.now();
      boat.classList.add("is-sailing");
      const frame = (now) => {
        const t = Math.min(1, (now - start) / ms);
        const at = ease(t) * total;
        const s = segs.find((g) => at <= g.from + g.len) || segs[segs.length - 1];
        const k = s.len ? (at - s.from) / s.len : 1;
        const p = [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k];
        if (Math.abs(s.b[0] - s.a[0]) > 1) boat.classList.toggle("is-facing-left", s.b[0] < s.a[0]);
        place(p);
        follow(p[0]);
        if (t < 1) requestAnimationFrame(frame);
        else done();
      };
      requestAnimationFrame(frame);
    };

    map.addEventListener("click", (e) => {
      const link = e.target.closest("[data-sail]");
      if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || reduce) return;
      e.preventDefault();
      if (busy) return;
      busy = true;
      const lanes = route(sea, boat.dataset.node, link.dataset.node);
      const points = [...lanes, pinPoint(link)];
      link.classList.add("is-arriving");
      sail(points, () => showDock(link.dataset.dockTitle, link.dataset.dockSub, link.href));
    });

    // Coming back with the browser's back button: boat home, overlay down
    window.addEventListener("pageshow", () => {
      busy = false;
      boat.classList.remove("is-sailing", "is-facing-left");
      boat.style.left = home.left;
      boat.style.top = home.top;
      boat.dataset.node = home.node;
      map.querySelectorAll(".is-arriving").forEach((l) => l.classList.remove("is-arriving"));
      if (dock) { dock.classList.remove("is-on"); dock.hidden = true; }
    });
  });

  const go = (url) => { window.location.href = url; };

  const showDock = (title, sub, url) => {
    if (!dock) return go(url);
    dock.querySelector("[data-dock-title]").textContent = title || "";
    dock.querySelector("[data-dock-sub]").textContent = sub || "";
    dock.hidden = false;
    requestAnimationFrame(() => dock.classList.add("is-on"));
    const timer = setTimeout(() => go(url), DOCK_MS);
    dock.querySelector("[data-dock-skip]").onclick = () => { clearTimeout(timer); go(url); };
  };
})();
