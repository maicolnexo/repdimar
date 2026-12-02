/**
 * Capas de endurecimiento en el navegador (complemento a Auth + reglas Firebase).
 * No sustituye reglas de Firestore ni restricciones de API key.
 *
 * Debug: ?debug=1 o localStorage.repdimar-debug = "1"
 */
(function () {
  try {
    if (window.top !== window.self) {
      document.documentElement.innerHTML = "";
      try {
        window.top.location = window.location.href;
      } catch (_) {
        /* frame ajeno */
      }
      return;
    }
  } catch (_) {
    /* cross-origin frame */
  }

  function meta(name, content, httpEquiv) {
    try {
      var sel = httpEquiv
        ? 'meta[http-equiv="' + httpEquiv + '"]'
        : 'meta[name="' + name + '"]';
      var el = document.head && document.head.querySelector(sel);
      if (!el) {
        el = document.createElement("meta");
        if (httpEquiv) el.setAttribute("http-equiv", httpEquiv);
        else el.setAttribute("name", name);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    } catch (_) {
      /* sin head aún */
    }
  }

  function aplicarMetas() {
    meta("referrer", "strict-origin-when-cross-origin");
    meta("robots", "noindex, nofollow, noarchive, nosnippet");
    // CSP completa solo vía firebase.json (Hosting). Un meta CSP corto rompería gstatic/jsDelivr.
  }

  if (document.head) aplicarMetas();
  else document.addEventListener("DOMContentLoaded", aplicarMetas);

  var depurar = false;
  try {
    depurar =
      /(?:^|[?&])debug=1(?:&|$)/.test(String(location.search || "")) ||
      localStorage.getItem("repdimar-debug") === "1";
  } catch (_) {
    depurar = false;
  }

  var enProduccion =
    location.protocol === "https:" &&
    location.hostname !== "localhost" &&
    location.hostname !== "127.0.0.1";

  if (enProduccion && !depurar && typeof console !== "undefined") {
    var silencio = function () {};
    try {
      console.log = silencio;
      console.debug = silencio;
      console.info = silencio;
      console.table = silencio;
      console.dir = silencio;
      console.group = silencio;
      console.groupCollapsed = silencio;
      console.groupEnd = silencio;
    } catch (_) {
      /* consola no writable */
    }
  }

  try {
    Object.defineProperty(window, "REPDIMAR_SEGURIDAD", {
      value: Object.freeze({ v: 1, prod: enProduccion, debug: depurar }),
      writable: false,
      configurable: false,
    });
  } catch (_) {
    window.REPDIMAR_SEGURIDAD = { v: 1, prod: enProduccion, debug: depurar };
  }
})();
