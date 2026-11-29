import { renderFaqEn } from "./repdimar-ayuda-faq.js";

function init() {
  const r = document.getElementById("ayuda-faq-root");
  if (r) renderFaqEn(r, { compacto: false });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
