/* global matchMedia, document, window, requestAnimationFrame, cancelAnimationFrame */
(() => {
  const enabled = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)");
  const layer = document.createElement("div");
  layer.className = "pointer-light";
  layer.setAttribute("aria-hidden", "true");
  const glow = layer.appendChild(document.createElement("span"));
  let frame = 0;
  let x = 0;
  let y = 0;

  function hide() {
    cancelAnimationFrame(frame);
    frame = 0;
    layer.classList.remove("is-lit");
  }
  function follow(event) {
    if (event.pointerType !== "mouse") return hide();
    const surface = event.target.closest?.("dialog[open]") || document.body;
    if (layer.parentElement !== surface) surface.appendChild(layer);
    x = event.clientX;
    y = event.clientY;
    if (!frame) frame = requestAnimationFrame(() => {
      glow.style.transform = `translate3d(calc(${x}px - 50%), calc(${y}px - 50%), 0)`;
      layer.classList.add("is-lit");
      frame = 0;
    });
  }
  function configure() {
    hide();
    layer.remove();
    const panorama = /^\/(?:track|dispatch)(?:\/|$)/.test(window.location.pathname);
    if (enabled.matches && !panorama) document.addEventListener("pointermove", follow, { passive: true });
    else document.removeEventListener("pointermove", follow);
  }
  document.documentElement.addEventListener("pointerleave", hide);
  window.addEventListener("blur", hide);
  document.addEventListener("visibilitychange", hide);
  document.addEventListener("keydown", hide);
  window.addEventListener("popstate", configure);
  enabled.addEventListener("change", configure);
  configure();
})();
