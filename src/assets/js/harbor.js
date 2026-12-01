// Ocean page map: nudge port labels apart when they overlap, and keep each dashed
// leader line pointing from its port dot to its label. Re-runs when the map resizes.
(() => {
  const GAP = 8;
  document.querySelectorAll(".harbor-map").forEach((map) => {
    const tags = [...map.querySelectorAll(".harbor-tag")];
    const dots = [...map.querySelectorAll(".harbor-dot")];
    const lines = [...map.querySelectorAll(".harbor-leader")];
    const svg = map.querySelector(".harbor-lines");
    if (!tags.length || !svg) return;
    const [vx, vy, vw, vh] = svg.getAttribute("viewBox").split(" ").map(Number);
    const home = tags.map((t) => ({ x: parseFloat(t.style.getPropertyValue("--x")), y: parseFloat(t.style.getPropertyValue("--y")) }));

    const layout = () => {
      const W = map.clientWidth, H = map.clientHeight;
      const box = tags.map((t, i) => ({ i, w: t.offsetWidth, h: t.offsetHeight, x: (home[i].x / 100) * W, y: (home[i].y / 100) * H }));
      // keep every label inside the map
      const fit = (b) => {
        b.x = Math.min(W - b.w / 2 - GAP, Math.max(b.w / 2 + GAP, b.x));
        b.y = Math.min(H - b.h / 2 - GAP, Math.max(b.h / 2 + GAP, b.y));
      };
      box.forEach(fit);
      // port dots stay put; labels must not cover them
      const fixed = dots.map((d) => ({ w: d.offsetWidth + 6, h: d.offsetHeight + 6, x: d.offsetLeft, y: d.offsetTop }));
      // push overlapping labels apart vertically, a few passes is plenty for a handful of ports
      for (let pass = 0; pass < 40; pass++) {
        let moved = false;
        box.sort((a, b) => a.y - b.y);
        for (let a = 0; a < box.length; a++) for (let b = a + 1; b < box.length; b++) {
          const A = box[a], B = box[b];
          const ox = (A.w + B.w) / 2 + GAP - Math.abs(A.x - B.x);
          const oy = (A.h + B.h) / 2 + GAP - Math.abs(A.y - B.y);
          if (ox > 0 && oy > 0) { A.y -= oy / 2; B.y += oy / 2; fit(A); fit(B); moved = true; }
        }
        box.forEach((B) => fixed.forEach((D) => {
          const ox = (B.w + D.w) / 2 + GAP - Math.abs(B.x - D.x);
          const oy = (B.h + D.h) / 2 + GAP - Math.abs(B.y - D.y);
          if (ox > 0 && oy > 0) {
            const down = B.y >= D.y ? B.y + oy + B.h / 2 < H : B.y - oy - B.h / 2 < 0;
            B.y += down ? oy : -oy; fit(B); moved = true;
          }
        }));
        if (!moved) break;
      }
      box.forEach((b) => {
        tags[b.i].style.left = b.x + "px";
        tags[b.i].style.top = b.y + "px";
        if (lines[b.i]) {
          lines[b.i].setAttribute("x2", vx + (b.x / W) * vw);
          lines[b.i].setAttribute("y2", vy + (b.y / H) * vh);
        }
      });
    };
    // Tap a port: show its preview card under the map instead of leaving right away
    const cards = tags.map((t) => document.getElementById(t.dataset.card));
    const pick = (i) => {
      tags.forEach((t, k) => t.classList.toggle("is-active", k === i));
      cards.forEach((c, k) => { if (c) c.hidden = k !== i; });
    };
    tags.forEach((t, i) => t.addEventListener("click", (e) => {
      if (!cards[i] || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      pick(i);
      const r = cards[i].getBoundingClientRect();
      if (r.bottom > innerHeight) cards[i].scrollIntoView({ behavior: "smooth", block: "nearest" });
    }));
    dots.forEach((d, i) => d.addEventListener("click", () => pick(i)));
    pick(tags.length - 1); // newest port first

    layout();
    if (document.fonts) document.fonts.ready.then(layout);
    new ResizeObserver(layout).observe(map);
  });
})();
