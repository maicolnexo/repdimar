/**
 * Preguntas frecuentes del sitio REPDIMAR + botón flotante de ayuda (todas las páginas con nav-activa).
 */

/** @typedef {{ pregunta: string, respuesta: string }} ItemFaq */
/** @typedef {{ titulo: string, items: ItemFaq[] }} SeccionFaq */

/** @type {SeccionFaq[]} */
export const REPDIMAR_FAQ_SECCIONES = [
  {
    titulo: "Acceso y sesión",
    items: [
      {
        pregunta: "¿Cómo inicio sesión en el sitio?",
        respuesta:
          "La primera vez verás una pantalla de acceso que bloquea el contenido hasta autenticarte. Puedes usar correo y contraseña o el botón de Google si está habilitado. El administrador debe haber autorizado tu identificador como operador en Firestore cuando corresponda.",
      },
      {
        pregunta: "¿Para qué sirve el botón de encendido (power) junto al menú?",
        respuesta:
          "Abre el panel de estado de sesión: ver correo actual, texto de bienvenida y la opción de cerrar sesión de forma segura. Es el mismo comportamiento coherente en todas las páginas del sistema.",
      },
      {
        pregunta: "¿Por qué no veo datos después de iniciar sesión?",
        respuesta:
          "Comprueba conexión a internet. Si la sesión está activa pero no hay datos, revisa las reglas de seguridad de Firestore (lectura a las colecciones que usa cada pantalla). En la consola del navegador pueden aparecer errores \"permission denied\".",
      },
    ],
  },
  {
    titulo: "Navegación y cabecera",
    items: [
      {
        pregunta: "¿Qué es la flecha junto al menú superior?",
        respuesta:
          "Oculta o muestra la cabecera grande (banner con logo) y deja solo la barra de menú pegada arriba, para ganar espacio útil en pantalla. Tu preferencia se recuerda en este navegador.",
      },
      {
        pregunta: "¿Para qué es la campana de alertas?",
        respuesta:
          "Abre un panel con notificaciones leídas desde la colección de alertas en Firestore. Puedes eliminar alertas; eso borra el documento en la base de datos (no solo los oculta). El número en rojo indica alertas sin leer.",
      },
      {
        pregunta: "¿Dónde está la ayuda detallada por módulo?",
        respuesta:
          "Usa el enlace «Ayuda» del menú verde o este botón flotante: ambos enlazan con la misma guía de uso del sitio.",
      },
    ],
  },
  {
    titulo: "Inicio",
    items: [
      {
        pregunta: "¿Qué muestra la página de inicio?",
        respuesta:
          "Suele resumir accesos rápidos o estado general del gestor (según la versión que tengas desplegada). Desde ahí puedes saltar a recolección, bodega, transporte, etc.",
      },
    ],
  },
  {
    titulo: "Recolección y clasificación",
    items: [
      {
        pregunta: "¿Qué hago en Recolección?",
        respuesta:
          "Registras o clasificas material en origen (tipos, cantidades o flujos según los formularios de tu instalación). Guarda siempre con el botón indicado y revisa mensajes de error si Firestore rechaza la escritura.",
      },
      {
        pregunta: "Datos que no se guardan",
        respuesta:
          "Verifica sesión activa, campos obligatorios y reglas de Firestore. Los mensajes en pantalla o en la consola del navegador suelen indicar el motivo.",
      },
    ],
  },
  {
    titulo: "Historial de ingresos",
    items: [
      {
        pregunta: "¿Qué consulto en Historial?",
        respuesta:
          "Listados o detalle de ingresos ya registrados (fechas, referencias). Útil para auditoría y cruce con lo capturado en recolección o bodega.",
      },
    ],
  },
  {
    titulo: "Bodega y pesaje",
    items: [
      {
        pregunta: "¿Cómo uso la bodega?",
        respuesta:
          "Pesaje y gestión por categorías/material en almacén. Selecciona la categoría o lote correspondiente y registra pesos conforme tu proceso. Los valores de referencia económica (si aplica) pueden configurarse en Configuración.",
      },
    ],
  },
  {
    titulo: "Transporte y procesamiento",
    items: [
      {
        pregunta: "¿Qué registro en Transporte?",
        respuesta:
          "Movimientos hacia planta de procesamiento u otros destinos, con datos de conductor, vehículo u operadores según los campos del formulario y los filtros de la pantalla.",
      },
    ],
  },
  {
    titulo: "Usuarios y operadores",
    items: [
      {
        pregunta: "¿Qué colección usa Operadores?",
        respuesta:
          "Los ficheros principales están en Firestore bajo Operadores/operators (lista en la pantalla). Desde ahí creas documentos nuevos con ID establecido, editas datos y gestionas acceso relacionado donde el flujo lo permita.",
      },
      {
        pregunta: "¿Qué aparece el panel dentro de Alertas solo en usuarios?",
        respuesta:
          "En «Usuarios» el panel de alertas puede incluir utilidades extra (restablecer acceso) ligadas al operario seleccionado; en el resto del sitio solo ves la lista de notificaciones y eliminar.",
      },
    ],
  },
  {
    titulo: "Estadísticas",
    items: [
      {
        pregunta: "¿Qué ver en Estadísticas?",
        respuesta:
          "Visualizaciones o totales sobre lo registrado en el sistema (kilos, periodos o categorías, según la implementación cargada). Los datos dependen de lo que ya exista en Firestore.",
      },
    ],
  },
  {
    titulo: "NFC",
    items: [
      {
        pregunta: "¿Cuándo uso la sección NFC?",
        respuesta:
          "Cuando llevas control con etiquetas NFC (lectura/asociación desde el navegador si el dispositivo lo permite). Sigue las indicaciones propias del formulario NFC de tu despliegue.",
      },
    ],
  },
  {
    titulo: "Configuración",
    items: [
      {
        pregunta: "¿Qué guardo en Configuración?",
        respuesta:
          "Ajustes generales del sitio/app (nombre, moneda, zona horaria, mensajes para operadores, enlaces útiles, etc.) y precios por kilo por categoría. Se centralizan en un documento de configuración documentado en esa pantalla; hace falta permiso de escritura en Firestore.",
      },
      {
        pregunta: "¿Las demás páginas leen esa configuración solas?",
        respuesta:
          "La lectura distribuida en todo el sistema es una evolución posible; mientras tanto, esa información queda disponible en Firestore para integrar donde se conecten los formularios.",
      },
    ],
  },
  {
    titulo: "Problemas frecuentes",
    items: [
      {
        pregunta: "Abro desde archivo local (disc) y algo falla",
        respuesta:
          "Este tipo de proyecto web funciona mejor servido por http(s) desde un servidor o emulador de Firebase Hosting. Abrí la carpeta directamente suele dar problemas de módulos o CORS.",
      },
      {
        pregunta: "Script «diagnostico» en algunas páginas",
        respuesta:
          "Si está incluido, sirve sólo como ayuda técnica de depuración. Puede comentarse o quitarse cuando no lo necesites.",
      },
    ],
  },
];

/** @param {string} texto */
function parrafosSeguros(texto) {
  const partes = String(texto ?? "")
    .split(/\n\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return partes;
}

/**
 * @param {HTMLElement} contenedor
 * @param {{ compacto?: boolean }} [opts]
 */
export function renderFaqEn(contenedor, opts = {}) {
  contenedor.innerHTML = "";
  contenedor.classList.add("repdimar-faq-accordeon-root");
  if (opts.compacto) contenedor.classList.add("repdimar-faq--compacto");

  for (const sec of REPDIMAR_FAQ_SECCIONES) {
    const section = document.createElement("section");
    section.className = "repdimar-faq-seccion";

    const h = document.createElement("h3");
    h.textContent = sec.titulo;
    section.appendChild(h);

    for (const item of sec.items) {
      const details = document.createElement("details");
      details.className = "repdimar-faq-item";

      const sum = document.createElement("summary");
      sum.textContent = item.pregunta;
      details.appendChild(sum);

      const body = document.createElement("div");
      body.className = "repdimar-faq-respuesta";
      for (const pText of parrafosSeguros(item.respuesta)) {
        const p = document.createElement("p");
        p.textContent = pText;
        body.appendChild(p);
      }
      details.appendChild(body);
      section.appendChild(details);
    }

    contenedor.appendChild(section);
  }
}

/** @typedef {{ seccion: string, pregunta: string, respuesta: string }} ItemFaqPlano */

let faqPlanoCache = /** @type {ItemFaqPlano[] | null} */ (null);

function obtenerFaqPlano() {
  if (faqPlanoCache) return faqPlanoCache;
  /** @type {ItemFaqPlano[]} */
  const out = [];
  for (const sec of REPDIMAR_FAQ_SECCIONES) {
    for (const item of sec.items) {
      out.push({
        seccion: sec.titulo,
        pregunta: item.pregunta,
        respuesta: item.respuesta,
      });
    }
  }
  faqPlanoCache = out;
  return out;
}

function normalizarBusqueda(s) {
  try {
    return String(s ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return String(s ?? "")
      .toLowerCase()
      .replace(/[^\w\sáéíóúñü]/gi, " ")
      .trim();
  }
}

/**
 * Respuesta del asistente (local, sin servidor).
 * @param {string} textoUsuario
 */
function responderChatAyuda(textoUsuario) {
  const raw = String(textoUsuario ?? "").trim();
  if (!raw) {
    return "Escribe una pregunta sobre el uso del sitio (sesión, transporte, alertas, configuración…) y pulsa Enviar.";
  }

  const n = normalizarBusqueda(raw);
  if (/^hola|^buenas|^hey\b|^qué tal|^que tal/.test(n)) {
    return "Hola. Pregúntame cómo funciona el menú, acceso, Firestore, Transporte, NFC, etc. También puedes abrir la pestaña «Preguntas» para ver todas las respuestas ordenadas.";
  }
  if (/^gracias|^muchas gracias|^ok$|^vale$|^listo$|^perfecto/.test(n)) {
    return "De nada. Si surge otra duda, escríbela aquí o revisa «Preguntas».";
  }

  const lista = obtenerFaqPlano();
  let best = /** @type {ItemFaqPlano | null} */ (null);
  let bestScore = 0;

  for (const it of lista) {
    const hay = normalizarBusqueda(`${it.seccion} ${it.pregunta} ${it.respuesta}`);
    let score = 0;
    const qTokens = n.split(/\s+/).filter((w) => w.length > 1);
    for (const tok of qTokens) {
      if (hay.includes(tok)) score += tok.length > 3 ? 4 : 2;
    }
    if (n.length > 4 && hay.includes(n)) score += 14;

    const palPreg = normalizarBusqueda(it.pregunta).split(/\s+/).filter((w) => w.length > 2);
    for (const w of palPreg) {
      if (n.includes(w)) score += 3;
    }

    if (score > bestScore) {
      bestScore = score;
      best = it;
    }
  }

  if (!best || bestScore < 5) {
    const temas = REPDIMAR_FAQ_SECCIONES.map((s) => `• ${s.titulo}`).join("\n");
    return `No tengo una respuesta clara para «${raw}». Prueba con otras palabras o abre la pestaña «Preguntas».\n\nResumen de temas:\n${temas}`;
  }

  return `${best.pregunta}\n\n${best.respuesta}\n\n(${best.seccion})`;
}

/** @param {HTMLElement} contenedor */
/** @param {"usuario" | "asistente"} rol */
function agregarBurbujaChat(contenedor, rol, textoCompleto) {
  const div = document.createElement("div");
  div.className = `repdimar-chat-burbuja ${rol}`;
  if (rol === "usuario") {
    const p = document.createElement("p");
    p.textContent = textoCompleto;
    div.appendChild(p);
  } else {
    const lbl = document.createElement("small");
    lbl.textContent = "Asistente REPDIMAR";
    div.appendChild(lbl);
    for (const block of String(textoCompleto).split(/\n\n+/)) {
      const t = block.trim();
      if (!t) continue;
      const p = document.createElement("p");
      p.textContent = t;
      div.appendChild(p);
    }
  }
  contenedor.appendChild(div);
  contenedor.scrollTop = contenedor.scrollHeight;
}

let fabMontado = false;

const STORAGE_AYUDA_FAB_VISIBLE = "repdimar-ayuda-fab-desplegado";

/** Tiempo sin actividad antes de volver al logo en esquina (solo fuera de ayuda.html). */
const AYUDA_INACTIVIDAD_MS = 12000;

function nombreArchivoAyudaPagina() {
  try {
    const p = window.location.pathname || "";
    const base = p.split("/").filter(Boolean).pop() || "";
    return base.toLowerCase();
  } catch {
    return "";
  }
}

export function mountRepdimarAyudaFab() {
  if (fabMontado || document.getElementById("repdimar-ayuda-fab-btn")) return;
  fabMontado = true;

  const archivo = nombreArchivoAyudaPagina();
  const esPaginaAyuda = archivo === "ayuda.html";
  let desdeStorage = false;
  try {
    desdeStorage =
      sessionStorage.getItem(STORAGE_AYUDA_FAB_VISIBLE) === "1";
  } catch {
    desdeStorage = false;
  }

  const root = document.createElement("div");
  root.className = "repdimar-ayuda-fab-root";
  root.setAttribute("data-repdimar-ayuda-fab", "");

  if (esPaginaAyuda) {
    root.classList.add("repdimar-ayuda-fab--ayuda-full");
  } else if (desdeStorage) {
    root.classList.add("repdimar-ayuda-fab--desplegado");
  } else {
    root.classList.add("repdimar-ayuda-fab--solo-esquina");
  }

  const onda = document.createElement("span");
  onda.className = "repdimar-ayuda-fab-honda";
  onda.setAttribute("aria-hidden", "true");

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "repdimar-ayuda-fab-btn";
  btn.className = "repdimar-ayuda-fab-btn";
  btn.setAttribute("aria-label", "Abrir asistente de ayuda del sitio");
  btn.setAttribute("aria-expanded", "false");

  const img = document.createElement("img");
  img.src = "logorep.png";
  img.alt = "";
  img.width = 50;
  img.height = 50;
  img.decoding = "async";
  img.className = "repdimar-ayuda-fab-logo";
  btn.appendChild(img);

  const backdrop = document.createElement("div");
  backdrop.className = "repdimar-ayuda-panel-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("aria-hidden", "true");

  const panel = document.createElement("aside");
  panel.id = "repdimar-ayuda-panel-popover";
  panel.className = "repdimar-ayuda-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Chat de ayuda y uso del sitio REPDIMAR");
  panel.hidden = true;

  panel.innerHTML = `
    <div class="repdimar-ayuda-panel-cab">
      <div class="repdimar-ayuda-panel-titulo-wrap">
        <img src="logorep.png" alt="" width="36" height="36" decoding="async" class="repdimar-ayuda-panel-logo" />
        <div>
          <strong class="repdimar-ayuda-panel-titulo">Ayuda REPDIMAR</strong>
          <span class="repdimar-ayuda-panel-sub">Chat y preguntas frecuentes</span>
        </div>
      </div>
      <button type="button" id="repdimar-ayuda-panel-cerrar" class="repdimar-ayuda-panel-cerrar" aria-label="Cerrar ayuda">&times;</button>
    </div>
    <div class="repdimar-ayuda-panel-cuerpo">
      <div class="repdimar-ayuda-tabs" role="tablist" aria-label="Modo de ayuda">
        <button type="button" id="repdimar-ayuda-tab-chat" role="tab" aria-selected="true" class="repdimar-ayuda-tab-activo">Chat</button>
        <button type="button" id="repdimar-ayuda-tab-faq" role="tab" aria-selected="false">Preguntas</button>
      </div>
      <div class="repdimar-ayuda-tab-panel" id="repdimar-ayuda-panel-chat" role="tabpanel">
        <div id="repdimar-ayuda-chat-log" class="repdimar-ayuda-chat-log" aria-live="polite"></div>
        <form id="repdimar-ayuda-chat-form" class="repdimar-ayuda-chat-form" autocomplete="off">
          <input type="text" id="repdimar-ayuda-chat-input" class="repdimar-ayuda-chat-input" maxlength="480" placeholder="Escribe tu duda sobre el sitio…" />
          <button type="submit">Enviar</button>
        </form>
      </div>
      <div class="repdimar-ayuda-tab-panel" id="repdimar-ayuda-panel-faq-tab" role="tabpanel" hidden>
        <div id="repdimar-ayuda-faq-mount" class="repdimar-ayuda-panel-scroll-inner"></div>
      </div>
    </div>
    <div class="repdimar-ayuda-panel-pie"><a href="ayuda.html" class="repdimar-ayuda-ver-pagina">Ver página Ayuda completa</a></div>
  `;

  root.appendChild(onda);
  root.appendChild(btn);

  if (!esPaginaAyuda) {
    const btnEsquina = document.createElement("button");
    btnEsquina.type = "button";
    btnEsquina.className = "repdimar-ayuda-esquina-logo";
    btnEsquina.setAttribute(
      "aria-label",
      "Mostrar botón de ayuda REPDIMAR pegado a la esquina"
    );
    const imgEsquina = document.createElement("img");
    imgEsquina.src = "logorep.png";
    imgEsquina.alt = "";
    imgEsquina.width = 40;
    imgEsquina.height = 40;
    imgEsquina.decoding = "async";
    btnEsquina.appendChild(imgEsquina);
    btnEsquina.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (root.classList.contains("repdimar-ayuda-fab--solo-esquina")) {
        root.classList.remove("repdimar-ayuda-fab--solo-esquina");
        root.classList.add("repdimar-ayuda-fab--desplegado");
        try {
          sessionStorage.setItem(STORAGE_AYUDA_FAB_VISIBLE, "1");
        } catch {
          /* sin sessionStorage */
        }
        btn.removeAttribute("tabindex");
        reiniciarTemporizadorInactividad();
      }
    });
    root.appendChild(btnEsquina);
  }

  if (root.classList.contains("repdimar-ayuda-fab--solo-esquina")) {
    btn.setAttribute("tabindex", "-1");
  }

  root.appendChild(backdrop);
  root.appendChild(panel);
  document.body.appendChild(root);

  const cerrarBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById("repdimar-ayuda-panel-cerrar")
  );
  const faqMount = /** @type {HTMLDivElement | null} */ (
    panel.querySelector("#repdimar-ayuda-faq-mount")
  );
  const chatLog = /** @type {HTMLDivElement | null} */ (
    panel.querySelector("#repdimar-ayuda-chat-log")
  );
  const chatForm = /** @type {HTMLFormElement | null} */ (
    panel.querySelector("#repdimar-ayuda-chat-form")
  );
  const chatInput = /** @type {HTMLInputElement | null} */ (
    panel.querySelector("#repdimar-ayuda-chat-input")
  );
  const tabChat = /** @type {HTMLButtonElement | null} */ (
    document.getElementById("repdimar-ayuda-tab-chat")
  );
  const tabFaq = /** @type {HTMLButtonElement | null} */ (
    document.getElementById("repdimar-ayuda-tab-faq")
  );
  const panelChatWrap = panel.querySelector("#repdimar-ayuda-panel-chat");
  const panelFaqWrap = panel.querySelector("#repdimar-ayuda-panel-faq-tab");

  let bienvenidaChatHecha = false;
  let faqTabRellenado = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let temporizadorInactividad = null;

  function limpiarTemporizadorInactividad() {
    if (temporizadorInactividad != null) {
      clearTimeout(temporizadorInactividad);
      temporizadorInactividad = null;
    }
  }

  function cerrarPanelInmediato() {
    panel.classList.remove("is-visible");
    backdrop.classList.remove("is-visible");
    btn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
    backdrop.hidden = true;
    panel.hidden = true;
  }

  function volverAEsquinaDesdeFab() {
    if (esPaginaAyuda) return;
    limpiarTemporizadorInactividad();
    if (!root.classList.contains("repdimar-ayuda-fab--desplegado")) return;
    cerrarPanelInmediato();
    root.classList.remove("repdimar-ayuda-fab--desplegado");
    root.classList.add("repdimar-ayuda-fab--solo-esquina");
    try {
      sessionStorage.removeItem(STORAGE_AYUDA_FAB_VISIBLE);
    } catch {
      /* sin sessionStorage */
    }
    btn.setAttribute("tabindex", "-1");
  }

  function reiniciarTemporizadorInactividad() {
    limpiarTemporizadorInactividad();
    if (esPaginaAyuda) return;
    if (!root.classList.contains("repdimar-ayuda-fab--desplegado")) return;
    temporizadorInactividad = setTimeout(() => {
      temporizadorInactividad = null;
      volverAEsquinaDesdeFab();
    }, AYUDA_INACTIVIDAD_MS);
  }

  function asegurarBienvenidaChat() {
    if (!chatLog || bienvenidaChatHecha) return;
    bienvenidaChatHecha = true;
    agregarBurbujaChat(
      chatLog,
      "asistente",
      "¿Qué necesitas?\n\nEscribe en lenguaje natural (por ejemplo: «cómo cierro sesión», «qué es la campana», «configuración de precios»). Respondo con la guía de uso del sitio. También tienes todas las preguntas en la pestaña «Preguntas»."
    );
  }

  function activarTabChat() {
    tabChat?.classList.add("repdimar-ayuda-tab-activo");
    tabFaq?.classList.remove("repdimar-ayuda-tab-activo");
    tabChat?.setAttribute("aria-selected", "true");
    tabFaq?.setAttribute("aria-selected", "false");
    panelChatWrap?.removeAttribute("hidden");
    panelFaqWrap?.setAttribute("hidden", "");
    chatInput?.focus({ preventScroll: true });
    if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
      reiniciarTemporizadorInactividad();
    }
  }

  function activarTabFaq() {
    tabFaq?.classList.add("repdimar-ayuda-tab-activo");
    tabChat?.classList.remove("repdimar-ayuda-tab-activo");
    tabFaq?.setAttribute("aria-selected", "true");
    tabChat?.setAttribute("aria-selected", "false");
    panelFaqWrap?.removeAttribute("hidden");
    panelChatWrap?.setAttribute("hidden", "");

    if (faqMount && !faqTabRellenado && !faqMount.hasChildNodes()) {
      faqTabRellenado = true;
      renderFaqEn(faqMount, { compacto: false });
    }
    if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
      reiniciarTemporizadorInactividad();
    }
  }

  tabChat?.addEventListener("click", () => activarTabChat());
  tabFaq?.addEventListener("click", () => activarTabFaq());

  chatForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!chatLog || !chatInput) return;
    const t = chatInput.value.trim();
    chatInput.value = "";
    agregarBurbujaChat(chatLog, "usuario", t || "…");
    const respuesta = responderChatAyuda(t);
    agregarBurbujaChat(chatLog, "asistente", respuesta);
    reiniciarTemporizadorInactividad();
  });

  function abrirPanel() {
    backdrop.hidden = false;
    panel.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => {
      panel.classList.add("is-visible");
      backdrop.classList.add("is-visible");
    });
    document.body.style.overflow = "hidden";
    activarTabChat();
    asegurarBienvenidaChat();
    requestAnimationFrame(() => chatInput?.focus({ preventScroll: true }));
    reiniciarTemporizadorInactividad();
  }

  function cerrarPanel() {
    panel.classList.remove("is-visible");
    backdrop.classList.remove("is-visible");
    btn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
    const fin = () => {
      backdrop.hidden = true;
      panel.hidden = true;
      if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
        reiniciarTemporizadorInactividad();
      }
    };
    setTimeout(fin, 280);
  }

  panel.addEventListener("pointerdown", () => {
    if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
      reiniciarTemporizadorInactividad();
    }
  });

  chatInput?.addEventListener("input", () => {
    if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
      reiniciarTemporizadorInactividad();
    }
  });

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (root.classList.contains("repdimar-ayuda-fab--solo-esquina")) return;
    if (esPaginaAyuda) {
      if (panel.classList.contains("is-visible")) cerrarPanel();
      else abrirPanel();
      return;
    }
    if (panel.classList.contains("is-visible")) {
      volverAEsquinaDesdeFab();
      return;
    }
    abrirPanel();
  });

  const cerrarConEvento = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    cerrarPanel();
  };
  cerrarBtn?.addEventListener("click", cerrarConEvento);

  backdrop.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    cerrarPanel();
  });

  try {
    const pag = (window.location.pathname || "").split("/").pop() || "";
    const link = panel.querySelector(".repdimar-ayuda-ver-pagina");
    if (link && pag.toLowerCase() === "ayuda.html") {
      link.classList.add("repdimar-ayuda-ver-pagina--oculto");
    }
  } catch {
    /* ignorar */
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (panel.classList.contains("is-visible")) cerrarPanel();
  });

  btn.addEventListener("keydown", (e) => {
    if (root.classList.contains("repdimar-ayuda-fab--solo-esquina")) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    if (esPaginaAyuda) {
      if (!panel.classList.contains("is-visible")) {
        e.preventDefault();
        abrirPanel();
      }
      return;
    }
    e.preventDefault();
    if (panel.classList.contains("is-visible")) {
      volverAEsquinaDesdeFab();
    } else {
      abrirPanel();
    }
  });

  chatLog?.addEventListener("scroll", () => {
    if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
      reiniciarTemporizadorInactividad();
    }
  });

  if (!esPaginaAyuda && root.classList.contains("repdimar-ayuda-fab--desplegado")) {
    reiniciarTemporizadorInactividad();
  }
}
