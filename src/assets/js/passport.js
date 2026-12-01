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
    // Full-screen viewer: one page at a time, swipe or ‹ › to turn. Phones open it by tapping the book.
    const openViewer = () => {
      const faces = leaves.flatMap((leaf) => [...leaf.querySelectorAll(".pp-face")]);
      const overlay = document.createElement("div");
      overlay.className = "ppv";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", "航海護照");
      overlay.innerHTML = '<div class="ppv-bar"><span class="ppv-count" aria-live="polite"></span><button class="ppv-close" type="button" aria-label="關閉">✕</button></div><div class="ppv-track"></div><div class="ppv-nav"><button class="pp-btn" type="button" data-v="-1" aria-label="上一頁">‹</button><button class="pp-btn" type="button" data-v="1" aria-label="下一頁">›</button></div>';
      const track = overlay.querySelector(".ppv-track");
      faces.forEach((face) => {
        const slide = document.createElement("div");
        slide.className = "ppv-slide";
        const page = document.createElement("div");
        page.className = "ppv-page" + (face.querySelector(".pp-cover") ? " is-cover" : "");
        page.innerHTML = face.innerHTML;
        slide.append(page);
        track.append(slide);
      });
      const countEl = overlay.querySelector(".ppv-count");
      const index = () => Math.round(track.scrollLeft / track.clientWidth);
      const update = () => { countEl.textContent = `${index() + 1} / ${faces.length}`; };
      let cur = 0, settle = null;
      const goTo = (i) => {
        cur = Math.max(0, Math.min(faces.length - 1, i));
        track.scrollTo({ left: cur * track.clientWidth, behavior: "smooth" });
        countEl.textContent = `${cur + 1} / ${faces.length}`;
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
      overlay.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", () => goTo(cur + Number(b.dataset.v))));
      // after a swipe settles, remember where we are
      track.addEventListener("scroll", () => { clearTimeout(settle); settle = setTimeout(() => { cur = index(); update(); }, 140); }, { passive: true });
      addEventListener("keydown", onKey);
      document.body.append(overlay);
      document.documentElement.classList.add("ppv-open");
      // start on the page the book is open at
      const start = at === 0 ? 0 : Math.min(faces.length - 1, 2 * at - 1);
      requestAnimationFrame(() => { cur = start; track.scrollLeft = start * track.clientWidth; update(); });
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
