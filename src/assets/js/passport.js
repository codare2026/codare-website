// 航海護照 flip-book: tap the right page (or ›) to turn forward, the left page (or ‹) to go back; swipe works too.
(() => {
  document.querySelectorAll("[data-passport]").forEach((root) => {
    const book = root.querySelector("[data-pp-book]");
    const leaves = [...root.querySelectorAll("[data-pp-leaf]")];
    const prev = root.querySelector("[data-pp-prev]");
    const next = root.querySelector("[data-pp-next]");
    const count = root.querySelector("[data-pp-count]");
    const total = leaves.length;
    let at = 0; // how many leaves are turned

    const render = () => {
      leaves.forEach((leaf, i) => {
        const turned = i < at;
        leaf.classList.toggle("is-flipped", turned);
        // turned leaves stack on the left (latest on top), the rest on the right (next one on top)
        leaf.style.zIndex = turned ? i + 1 : total - i;
      });
      book.classList.toggle("is-closed", at === 0);
      book.classList.toggle("is-end", at === total);
      prev.disabled = at === 0;
      next.disabled = at === total;
      count.textContent = at === 0 ? "點封面翻開" : at === total ? "封底" : `第 ${at} / ${total - 1} 頁`;
    };
    const go = (step) => { at = Math.min(total, Math.max(0, at + step)); render(); };

    leaves.forEach((leaf, i) => leaf.addEventListener("click", () => go(i < at ? -1 : 1)));
    prev.addEventListener("click", () => go(-1));
    next.addEventListener("click", () => go(1));
    root.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    });
    // Full-screen viewer: one page at a time; each page turns like a real page (swipe or ‹ ›).
    // Phones open it by tapping the book.
    const openViewer = () => {
      const faces = leaves.flatMap((leaf) => [...leaf.querySelectorAll(".pp-face")]);
      const N = faces.length;
      const overlay = document.createElement("div");
      overlay.className = "ppv";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", "航海護照");
      overlay.innerHTML = '<div class="ppv-bar"><span class="ppv-count" aria-live="polite"></span><button class="ppv-close" type="button" aria-label="關閉">✕</button></div><div class="ppv-stage"><div class="ppv-stack"></div></div><div class="ppv-nav"><button class="pp-btn" type="button" data-v="-1" aria-label="上一頁">‹</button><button class="pp-btn" type="button" data-v="1" aria-label="下一頁">›</button></div>';
      const stack = overlay.querySelector(".ppv-stack");
      const pages = faces.map((face, i) => {
        const page = document.createElement("div");
        page.className = "ppv-page" + (face.querySelector(".pp-cover") ? " is-cover" : "");
        page.style.zIndex = N - i; // earlier pages lie on top
        page.innerHTML = face.innerHTML;
        stack.append(page);
        return page;
      });
      const countEl = overlay.querySelector(".ppv-count");
      const prevBtn = overlay.querySelector('[data-v="-1"]');
      const nextBtn = overlay.querySelector('[data-v="1"]');
      let cur = 0;
      const update = () => {
        countEl.textContent = `${cur + 1} / ${N}`;
        prevBtn.disabled = cur === 0;
        nextBtn.disabled = cur === N - 1;
      };
      const goTo = (i) => {
        i = Math.max(0, Math.min(N - 1, i));
        // pages before i are turned away, the rest lie flat
        pages.forEach((p, k) => p.classList.toggle("is-turned", k < i));
        cur = i;
        update();
      };
      const close = () => {
        overlay.remove();
        document.documentElement.classList.remove("ppv-open");
        removeEventListener("keydown", onKey);
      };
      const onKey = (e) => {
        if (e.key === "Escape") close();
        if (e.key === "ArrowRight") goTo(cur + 1);
        if (e.key === "ArrowLeft") goTo(cur - 1);
      };
      overlay.querySelector(".ppv-close").addEventListener("click", close);
      prevBtn.addEventListener("click", () => goTo(cur - 1));
      nextBtn.addEventListener("click", () => goTo(cur + 1));
      // swipe left = next page, swipe right = previous page; a tap on the right/left half turns too
      const stage = overlay.querySelector(".ppv-stage");
      let sx = null, sy = null;
      stage.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
      stage.addEventListener("touchend", (e) => {
        if (sx === null) return;
        const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
        sx = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) goTo(cur + (dx < 0 ? 1 : -1));
      });
      stage.addEventListener("click", (e) => {
        const box = stage.getBoundingClientRect();
        goTo(cur + (e.clientX > box.left + box.width / 2 ? 1 : -1));
      });
      addEventListener("keydown", onKey);
      document.body.append(overlay);
      document.documentElement.classList.add("ppv-open");
      // start on the page the book is open at, without animating there
      stack.classList.add("no-anim");
      goTo(at === 0 ? 0 : Math.min(N - 1, 2 * at - 1));
      requestAnimationFrame(() => requestAnimationFrame(() => stack.classList.remove("no-anim")));
      overlay.querySelector(".ppv-close").focus();
    };
    const zoom = root.querySelector("[data-pp-zoom]");
    if (zoom) zoom.addEventListener("click", openViewer);
    const phone = matchMedia("(max-width: 640px)");
    book.addEventListener("click", (e) => {
      if (!phone.matches) return;
      e.stopPropagation();
      openViewer();
    }, true);

    let startX = null;
    book.addEventListener("touchstart", (e) => { startX = e.touches[0].clientX; }, { passive: true });
    book.addEventListener("touchend", (e) => {
      if (startX === null) return;
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
      startX = null;
    });
    render();
  });
})();
