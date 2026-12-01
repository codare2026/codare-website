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
