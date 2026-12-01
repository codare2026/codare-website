// Sea map & harbor: tap a port → the boat sails there → docking overlay → open the page.
// Ctrl/⌘-click, middle-click and reduced motion skip the animation and open normally.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SAIL_MS = 900;
  const DOCK_MS = 1100;
  const dock = document.querySelector("[data-dock]");
  let busy = false;

  // On narrow screens the world map scrolls sideways: start with the boat (Taiwan) in view
  document.querySelectorAll("[data-seamap-scroll]").forEach((scroller) => {
    const boat = scroller.querySelector("[data-boat]");
    if (!boat || scroller.scrollWidth <= scroller.clientWidth) return;
    const x = boat.offsetLeft - scroller.clientWidth / 2;
    scroller.scrollLeft = Math.max(0, x);
  });

  // Harbor boats wait at the harbor entrance (top left)
  document.querySelectorAll("[data-harbor]").forEach((harbor) => {
    const boat = harbor.querySelector("[data-boat]");
    if (boat) { boat.style.left = "6px"; boat.style.top = "6px"; }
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

  // Where to put the boat so it sits on the port's pin
  const target = (link, boat) => {
    const box = boat.offsetParent.getBoundingClientRect();
    const pin = (link.querySelector(".port-pin, .port-flag") || link).getBoundingClientRect();
    return {
      x: pin.left + pin.width / 2 - box.left - boat.offsetWidth / 2,
      y: pin.top + pin.height / 2 - box.top - boat.offsetHeight * 0.75,
    };
  };

  document.addEventListener("click", (e) => {
    const link = e.target.closest("[data-sail]");
    if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const area = link.closest("[data-seamap], [data-harbor]");
    const boat = area && area.querySelector("[data-boat]");
    if (!boat || reduce) return; // plain navigation
    e.preventDefault();
    if (busy) return;
    busy = true;

    const to = target(link, boat);
    boat.classList.toggle("is-facing-left", to.x < boat.offsetLeft);
    boat.classList.add("is-sailing");
    boat.style.left = to.x + "px";
    boat.style.top = to.y + "px";
    link.classList.add("is-arriving");
    setTimeout(() => showDock(link.dataset.dockTitle, link.dataset.dockSub, link.href), SAIL_MS);
  });

  // Coming back with the browser's back button: don't leave the overlay up
  window.addEventListener("pageshow", () => {
    busy = false;
    if (dock) { dock.classList.remove("is-on"); dock.hidden = true; }
  });
})();
