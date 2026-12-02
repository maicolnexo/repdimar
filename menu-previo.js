(function () {
  try {
    if (!document.querySelector('script[data-repdimar-seguridad]')) {
      var s = document.createElement("script");
      s.src = "repdimar-seguridad.js?v=seg1";
      s.async = false;
      s.setAttribute("data-repdimar-seguridad", "1");
      (document.head || document.documentElement).appendChild(s);
    }
  } catch (e) {}
  var actual = "index.html";
  try {
    actual = (location.pathname.split("/").filter(Boolean).pop() || "index.html").toLowerCase();
  } catch (e) {}
  var appsPagina = {
    "recoleccion.html": "recoleccion",
    "clasificacion.html": "recoleccion",
    "historial.html": "historial",
    "ingresos.html": "historial",
    "bodega.html": "bodega",
    "pesaje.html": "bodega",
    "transporte.html": "transporte",
    "procesamiento.html": "transporte",
    "usuarios.html": "usuarios",
    "operadores.html": "usuarios",
    "estadisticas.html": "estadisticas",
    "recaudos.html": "estadisticas",
    "control-recaudos.html": "estadisticas",
    "tarifas.html": "estadisticas",
    "punto-pago.html": "estadisticas",
    "nfc.html": "nfc",
    "tarjetas.html": "nfc",
    "ayuda.html": "ayuda",
    "ayuda1.html": "ayuda"
  };
  if (actual && actual !== "index.html" && actual !== "oops.html") {
    try {
      var ocultosPrevios = JSON.parse(localStorage.getItem("repdimar-menu-ocultos") || "[]");
      if (Array.isArray(ocultosPrevios) && ocultosPrevios.indexOf(actual) !== -1) {
        location.replace("oops.html");
        return;
      }
    } catch (e) {}
    try {
      var apps = JSON.parse(localStorage.getItem("repdimar-apps-activas") || "null");
      var idApp = appsPagina[actual];
      if (idApp && apps && apps[idApp] === false) {
        location.replace("oops.html");
        return;
      }
    } catch (e) {}
  }
  try {
    if (localStorage.getItem("repdimar-tema") === "claro") {
      document.documentElement.classList.add("repdimar-tema-claro");
    }
  } catch (e) {}
  var ocultos = [];
  try {
    ocultos = JSON.parse(localStorage.getItem("repdimar-menu-ocultos") || "null") || [];
  } catch (e) {
    ocultos = [];
  }
  var css = "";
  if (Array.isArray(ocultos) && ocultos.length) {
    document.documentElement.classList.add("repdimar-menu-listo");
    css = ocultos
      .map(function (archivo) {
        var h = String(archivo || "").replace(/[^a-z0-9._-]/gi, "");
        if (!h) return "";
        return (
          '.repdimar-site-chrome .nav-menu a[href="' + h + '"],' +
          '.repdimar-site-chrome .nav-menu a[href$="/' + h + '"],' +
          'nav.nav-menu a[href="' + h + '"],' +
          'a[href="' + h + '"]:not(:has(img)):not(#oops-inicio){display:none!important}'
        );
      })
      .join("");
  }
  if (!css) return;
  var estilo = document.createElement("style");
  estilo.id = "repdimar-menu-previo";
  estilo.textContent = css;
  document.documentElement.appendChild(estilo);
})();
