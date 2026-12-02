// 口袋營養獅 — small, dependency-free interactions.
// (the "js" class is set inline in <head> so content never flashes)

// Mobile menu
const toggle = document.querySelector(".menu-toggle");
if (toggle) {
  toggle.addEventListener("click", () => {
    const open = document.body.classList.toggle("menu-open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("menu-open")) {
      document.body.classList.remove("menu-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.focus();
    }
  });
}

// Scroll reveal: cards and headings float up as they enter the viewport
const reveals = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
  );
  reveals.forEach((el, i) => {
    el.style.transitionDelay = `${Math.min(i % 6, 5) * 70}ms`;
    io.observe(el);
  });
} else {
  reveals.forEach((el) => el.classList.add("is-visible"));
}

// Event filters (活動花絮)
const filterButtons = document.querySelectorAll("[data-filter]");
const filterList = document.querySelector("[data-filter-list]");
if (filterButtons.length && filterList) {
  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.filter;
      filterButtons.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      filterList.querySelectorAll("[data-kind]").forEach((card) => {
        card.hidden = kind !== "all" && card.dataset.kind !== kind;
      });
    });
  });
}

// Promotion banners / popups (活動宣傳): hide outside the start–end dates.
// Each popup shows at most once a day per visitor, and only one pops per visit
// (the first unseen one in the CMS list order).
const today = new Date();
const inWindow = (el) => {
  const start = el.dataset.start ? new Date(el.dataset.start + "T00:00:00") : null;
  const end = el.dataset.end ? new Date(el.dataset.end + "T23:59:59") : null;
  return (!start || today >= start) && (!end || today <= end);
};
document.querySelectorAll("[data-promo]").forEach((el) => {
  if (!inWindow(el)) el.remove();
});
document.querySelectorAll(".section-promo").forEach((section) => {
  if (!section.querySelector("[data-promo]")) section.remove();
});
const stamp = today.toISOString().slice(0, 10);
const seenToday = (key) => {
  try { return localStorage.getItem(key) === stamp; } catch (e) { return false; /* storage unavailable */ }
};
const pop = [...document.querySelectorAll("[data-promo-pop]")].find((el) => !seenToday("codare-promo-" + el.dataset.key));
if (pop && typeof pop.showModal === "function") {
  // A new promotion (different key) shows again for everyone.
  const key = "codare-promo-" + pop.dataset.key;
  const remember = () => {
    try { localStorage.setItem(key, stamp); } catch (e) { /* storage unavailable */ }
  };
  setTimeout(() => pop.showModal(), 800);
  pop.querySelector("[data-promo-close]").addEventListener("click", () => { pop.close(); remember(); });
  pop.addEventListener("click", (e) => { if (e.target === pop) { pop.close(); remember(); } });
  pop.addEventListener("cancel", remember);
}

// Top announcement bar: drop items outside their dates, then flip through the rest
// vertically. Pauses on hover/focus; with reduced motion it stays on the first item.
const ticker = document.querySelector("[data-ticker]");
if (ticker) {
  let items = [...ticker.querySelectorAll(".ticker-item")];
  items.forEach((el) => { if (!inWindow(el)) el.remove(); });
  items = [...ticker.querySelectorAll(".ticker-item")];
  if (!items.length) {
    ticker.remove();
  } else {
    items.forEach((el, i) => el.classList.toggle("is-active", i === 0));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = Math.max(2, Number(ticker.dataset.speed) || 4) * 1000;
    const SPEED = 45; // px per second while a long line slides
    // A line wider than the bar slides along once so it can be read in full; returns how long that takes.
    const slide = (item) => {
      const box = item.querySelector(".topbar-title");
      const text = box && box.querySelector(".topbar-scroll");
      if (!text) return 0;
      box.classList.remove("is-scrolling");
      const over = text.scrollWidth - box.clientWidth;
      if (still || over <= 4) return 0;
      const ms = (over / SPEED) * 1000 / 0.7 + 600; // the slide uses 70% of the animation; the rest is pauses
      box.style.setProperty("--dist", `${-over - 8}px`);
      box.style.setProperty("--slide", `${ms}ms`);
      void box.offsetWidth; // restart the animation
      box.classList.add("is-scrolling");
      return ms;
    };
    // Checked at each flip, so a missed mouseleave can never leave it stuck.
    const paused = () => ticker.matches(":hover") || ticker.contains(document.activeElement);
    let current = 0;
    const show = () => {
      const wait = Math.max(delay, slide(items[current]) + 1200);
      if (items.length < 2 || still) return;
      setTimeout(function next() {
        if (paused() || document.hidden) return setTimeout(next, 1000);
        const prev = items[current];
        current = (current + 1) % items.length;
        const now = items[current];
        prev.classList.remove("is-active");
        prev.classList.add("is-leaving");
        now.classList.remove("is-leaving");
        now.classList.add("is-active");
        setTimeout(() => prev.classList.remove("is-leaving"), 650);
        show();
      }, wait);
    };
    // wait for the real fonts so the width is measured right
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(show);
  }
}
