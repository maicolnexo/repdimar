import {
  EmailAuthProvider,
  auth,
  collection,
  db,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onAuthStateChanged,
  reauthenticateWithCredential,
  serverTimestamp,
  setDoc,
  waitForPendingWrites,
} from "./firebase-init.js?v=actualiza2";
import { estaRepdimarOnline, REPDIMAR_ONLINE_EVENT } from "./repdimar-online.js?v=actualiza1";
import {
  COLECCION_CONFIGURACION,
  DOC_ACCESO_SITIO,
  SUFIJO_EMAIL_ID_OPERARIO,
  claveRol,
  esRolAdministrador,
  idOperarioDesdeEmail,
} from "./auth-shared.js?v=acceso11";

const GRUPOS = [
  ["operacion", "Operación"],
  ["reportes", "Reportes"],
  ["personal", "Personal"],
  ["sistema", "Sistema"],
  ["app_movil", "App móvil"],
  ["secundaria", "Secundarias"],
];

/** Pantallas que el menú usa hoy. El estado activo y los roles salen de Firestore. */
const CATALOGO_PANTALLAS = [
  { id: "inicio", nombre: "Inicio", ruta: "index.html", grupo: "sistema", orden: 1, emoji: "🏠", descripcion: "Página de inicio del sitio", menuSitio: true },
  { id: "recoleccion", nombre: "Recolección", ruta: "recoleccion.html", grupo: "operacion", orden: 10, emoji: "♻️", descripcion: "Ingreso de material", menuSitio: true },
  { id: "clasificacion", nombre: "Clasificación", ruta: "clasificacion.html", grupo: "operacion", orden: 20, emoji: "🗂️", descripcion: "Clasificación de material" },
  { id: "bodega", nombre: "Bodega", ruta: "bodega.html", grupo: "operacion", orden: 30, emoji: "📦", descripcion: "Inventario de bodega", menuSitio: true },
  { id: "pesaje", nombre: "Pesaje", ruta: "pesaje.html", grupo: "operacion", orden: 40, emoji: "⚖️", descripcion: "Pesaje" },
  { id: "transporte", nombre: "Transporte", ruta: "transporte.html", grupo: "operacion", orden: 50, emoji: "🚛", descripcion: "Rutas y transporte", menuSitio: true },
  { id: "procesamiento", nombre: "Procesamiento", ruta: "procesamiento.html", grupo: "operacion", orden: 60, emoji: "⚙️", descripcion: "Procesamiento" },
  { id: "historial", nombre: "Historial", ruta: "historial.html", grupo: "reportes", orden: 10, emoji: "📋", descripcion: "Consulta del historial", menuSitio: true },
  { id: "ingresos", nombre: "Ingresos", ruta: "ingresos.html", grupo: "reportes", orden: 20, emoji: "📥", descripcion: "Ingresos de material" },
  { id: "estadisticas", nombre: "Estadísticas", ruta: "estadisticas.html", grupo: "reportes", orden: 30, emoji: "📊", descripcion: "Informes", menuSitio: true },
  { id: "estadisticas_recaudos", nombre: "Recaudos", ruta: "recaudos.html", grupo: "reportes", orden: 40, emoji: "💰", descripcion: "Recaudos y control" },
  { id: "estadisticas_tarifas", nombre: "Tarifas", ruta: "tarifas.html", grupo: "reportes", orden: 50, emoji: "🏷️", descripcion: "Tarifas de materiales" },
  { id: "punto_pago", nombre: "Punto de pago", ruta: "punto-pago.html", grupo: "reportes", orden: 60, emoji: "💳", descripcion: "Movimientos de pago" },
  { id: "operadores", nombre: "Usuarios y operadores", ruta: "usuarios.html", grupo: "personal", orden: 10, emoji: "👤", descripcion: "Fichas y accesos", menuSitio: true },
  { id: "nfc", nombre: "NFC y tarjetas", ruta: "nfc.html", grupo: "personal", orden: 20, emoji: "📡", descripcion: "Lector, gafetes y tarjetas", menuSitio: true },
  { id: "tarjetas", nombre: "Tarjetas", ruta: "tarjetas.html", grupo: "personal", orden: 21, emoji: "🪪", descripcion: "Tarjetas del menú", menuSitio: true },
  { id: "configuracion", nombre: "Configuración", ruta: "configuracion.html", grupo: "sistema", orden: 10, emoji: "⚙️", descripcion: "Ajustes del sitio", menuSitio: true },
  { id: "ayuda", nombre: "Ayuda", ruta: "ayuda.html", grupo: "sistema", orden: 30, emoji: "❓", descripcion: "Ayuda del sitio", menuSitio: true },
  { id: "pantallas", nombre: "Ajuste globales", ruta: "ajustes-globales.html", grupo: "sistema", orden: 20, emoji: "📘", descripcion: "Pantallas activas por rol" },
  { id: "limpiar_todo", nombre: "Limpieza de suaurios", ruta: "limpiar_todo", grupo: "sistema", orden: 27, emoji: "🧹", descripcion: "Botón Limpiar todo del diálogo de sesión", permiso: "boton", enMenu: false, enDrawer: false },
];

/** @type {Array<Record<string, any>>} */
let pantallas = [];
/** @type {Array<{ id: string, etiqueta: string, pantallas: string[] | null }>} */
let roles = [];
let rolAbierto = "";
let hoja = "";
/** @type {"todos" | "menu" | "cajon" | "ambos" | "ninguno"} */
let filtroLugar = "todos";
/** @type {"todas" | "activas" | "menu" | "cajon" | "ambos"} */
let filtroRol = "todas";
let ultimaVista = "";
let aperturaCarpeta = 0;
let guardando = false;
/** @type {Array<Record<string, any>>} */
let basePantallas = [];
/** @type {Array<{ id: string, etiqueta: string, pantallas: string[] }>} */
let baseRoles = [];
/** @type {string[]} */
let accesoRoles = [];
/** @type {string[]} */
let baseAcceso = [];

function $(id) {
  return document.getElementById(id);
}

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

function setEstado(msg) {
  const el = $("ag-estado");
  if (el) el.textContent = msg || "";
}

function setError(msg) {
  const el = $("ag-error");
  if (!el) return;
  if (msg) {
    el.style.display = "block";
    el.textContent = msg;
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

function tituloGrupo(id) {
  return GRUPOS.find((g) => g[0] === id)?.[1] || id || "Otras";
}

function ordenGrupo(id) {
  const i = GRUPOS.findIndex((g) => g[0] === id);
  return i === -1 ? GRUPOS.length : i;
}

function deDoc(id, data) {
  const d = data || {};
  return {
    id,
    nombre: String(d.nombre || id),
    descripcion: String(d.descripcion || ""),
    ruta: String(d.ruta || ""),
    grupo: String(d.grupo || ""),
    orden: Number(d.orden) || 0,
    permiso: String(d.permiso || ""),
    emoji: String(d.emoji || ""),
    visible: d.visible !== false,
    enMenu: d.enMenu === true,
    enDrawer: d.enDrawer === true,
    roles: Array.isArray(d.roles) ? d.roles.map((x) => String(x)) : null,
  };
}

function idsRolCoincidentes(lista) {
  if (!Array.isArray(lista)) return [];
  const ids = [];
  for (const valor of lista) {
    const rol = roles.find((r) => claveRol(r.id) === claveRol(valor) || claveRol(r.etiqueta) === claveRol(valor));
    const id = rol ? rol.id : String(valor || "").trim();
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function listaRolesComparable(lista) {
  const ids = lista == null ? roles.map((r) => r.id) : idsRolCoincidentes(lista);
  return ids.slice().sort();
}

function rolesMarcados(p) {
  return new Set(listaRolesComparable(p.roles));
}

function clonarPantalla(p) {
  return { ...p, roles: p.roles == null ? null : p.roles.slice() };
}

function listasIguales(a, b) {
  const sa = (Array.isArray(a) ? a : []).map((x) => String(x)).filter(Boolean).sort();
  const sb = (Array.isArray(b) ? b : []).map((x) => String(x)).filter(Boolean).sort();
  return sa.length === sb.length && sa.every((valor, i) => valor === sb[i]);
}

function pantallasDeRol(rolId) {
  return pantallas
    .filter((p) => rolesMarcados(p).has(rolId))
    .map((p) => p.id)
    .sort();
}

function tiposDeRol(rolId) {
  const ids = new Set(pantallasDeRol(rolId));
  return [...new Set(pantallas.filter((p) => ids.has(p.id)).map((p) => p.grupo).filter(Boolean))].sort(
    (a, b) => ordenGrupo(a) - ordenGrupo(b) || String(a).localeCompare(String(b), "es")
  );
}

function rolIncluyePantalla(rol, pantallaId) {
  if (!Array.isArray(rol.pantallas)) return false;
  return rol.pantallas.some((id) => id === pantallaId || claveRol(id) === claveRol(pantallaId));
}

/** La lista guardada en el rol manda sobre la copia que tiene cada pantalla. */
function proyectarPantallasDeRoles() {
  const conLista = roles.filter((r) => Array.isArray(r.pantallas));
  if (!conLista.length) return;
  for (const p of pantallas) {
    let ids = p.roles == null ? roles.map((r) => r.id) : idsRolCoincidentes(p.roles);
    let cambio = false;
    for (const rol of conLista) {
      const debe = rolIncluyePantalla(rol, p.id);
      const tiene = ids.includes(rol.id);
      if (debe === tiene) continue;
      cambio = true;
      ids = debe ? [...ids, rol.id] : ids.filter((id) => id !== rol.id);
    }
    if (!cambio) continue;
    p.roles = roles.map((r) => r.id).filter((id) => ids.includes(id));
  }
}

function tomarBase() {
  basePantallas = pantallas.map(clonarPantalla);
  baseRoles = roles.map((r) => ({ id: r.id, etiqueta: r.etiqueta, pantallas: pantallasDeRol(r.id) }));
  baseAcceso = accesoRoles.slice();
}

function esAdministradorDeLista(id) {
  const rol = roles.find((r) => r.id === id);
  return esRolAdministrador(id) || esRolAdministrador(rol?.etiqueta);
}

function accesoPorDefecto() {
  return roles.filter((r) => esAdministradorDeLista(r.id)).map((r) => r.id);
}

function accesoDesdeGuardado(lista) {
  const permitidos = new Set((Array.isArray(lista) ? lista : []).map((id) => claveRol(id)));
  return roles
    .filter(
      (r) =>
        esAdministradorDeLista(r.id) ||
        permitidos.has(claveRol(r.id)) ||
        permitidos.has(claveRol(r.etiqueta))
    )
    .map((r) => r.id);
}

function accesoCambio() {
  return !mismosRoles(accesoRoles, baseAcceso);
}

function mismosRoles(a, b) {
  const sa = listaRolesComparable(a);
  const sb = listaRolesComparable(b);
  return sa.length === sb.length && sa.every((valor, i) => valor === sb[i]);
}

function esPantallaNueva(p) {
  return !basePantallas.some((item) => item.id === p.id);
}

function parcialDe(p) {
  const base = basePantallas.find((item) => item.id === p.id);
  if (!base) return { nueva: true };
  const parcial = {};
  for (const campo of ["nombre", "descripcion", "ruta", "grupo", "orden", "permiso", "emoji", "visible", "enMenu", "enDrawer"]) {
    if (p[campo] !== base[campo]) parcial[campo] = p[campo];
  }
  if (!mismosRoles(p.roles, base.roles)) {
    parcial.roles = p.roles == null ? roles.map((r) => r.id) : idsRolCoincidentes(p.roles);
  }
  return Object.keys(parcial).length ? parcial : null;
}

function rolesNuevos() {
  const ids = new Set(baseRoles.map((r) => r.id));
  return roles.filter((r) => !ids.has(r.id));
}

function rolesQuitados() {
  const ids = new Set(roles.map((r) => r.id));
  return baseRoles.filter((r) => !ids.has(r.id));
}

function rolesConPantallasCambiadas() {
  return roles.filter((rol) => {
    const base = baseRoles.find((r) => r.id === rol.id);
    if (!base) return true;
    return !listasIguales(pantallasDeRol(rol.id), base.pantallas);
  });
}

function hayPendientes() {
  return (
    pantallas.some((p) => parcialDe(p)) ||
    rolesNuevos().length > 0 ||
    rolesQuitados().length > 0 ||
    rolesConPantallasCambiadas().length > 0 ||
    accesoCambio()
  );
}

function textoPendiente() {
  const n =
    pantallas.filter((p) => parcialDe(p)).length +
    rolesNuevos().length +
    rolesQuitados().length +
    (accesoCambio() ? 1 : 0);
  return `${n} cambio${n === 1 ? "" : "s"} sin conservar. La clave se pide una sola vez.`;
}

function pintarBotonGuardar() {
  const hay = hayPendientes();
  document.querySelectorAll(".ag-guardar").forEach((btn) => {
    if (!(btn instanceof HTMLButtonElement)) return;
    btn.hidden = false;
    btn.disabled = guardando || !hay;
    btn.textContent = guardando ? "Guardando…" : "Guardar cambios";
  });
}

function avisarPendiente() {
  pintarBotonGuardar();
  if (guardando) return;
  setEstado(hayPendientes() ? textoPendiente() : `${pantallas.length} pantallas en uso. Activa, inactiva o cambia los roles y pulsa Guardar cambios.`);
}

/** Todos los documentos de `pantallas`, y además las del menú que todavía no tienen documento. */
function fusionarPantallas(docs) {
  const guardadas = docs
    .map((item) => deDoc(item.id, item.data()))
    .filter((item) => claveRol(item.id) !== "limpiar");
  const cubiertas = new Set();
  const lista = guardadas.map((item) => {
    const base = CATALOGO_PANTALLAS.find(
      (c) =>
        c.id === item.id ||
        claveRol(c.id) === claveRol(item.id) ||
        (item.ruta && claveRol(c.ruta) === claveRol(item.ruta))
    );
    if (base) cubiertas.add(base.id);
    const claveNombre = claveRol(item.nombre);
    const sinNombre =
      !item.nombre ||
      item.nombre === item.id ||
      claveNombre === "limpiar" ||
      claveNombre === "limpiartodo";
    const descripcionVieja = item.descripcion === "Botón Limpiar de la app móvil";
    const nombre = sinNombre && base ? base.nombre : item.nombre;
    const descripcion = descripcionVieja && base ? base.descripcion : item.descripcion || base?.descripcion || "";
    return {
      ...item,
      nombre,
      descripcion,
      nombrePrevio: nombre !== item.nombre ? item.nombre : "",
      descripcionPrevia: descripcion !== item.descripcion && descripcionVieja ? item.descripcion : "",
      ruta: item.ruta || base?.ruta || "",
      grupo: item.grupo || base?.grupo || "secundaria",
      orden: item.orden || base?.orden || 0,
      permiso: item.permiso || base?.permiso || "",
      emoji: item.emoji || base?.emoji || "",
      menuSitio: Boolean(base?.menuSitio),
      roles: Array.isArray(item.roles) ? idsRolCoincidentes(item.roles) : null,
    };
  });
  for (const base of CATALOGO_PANTALLAS) {
    if (cubiertas.has(base.id)) continue;
    lista.push({
      ...base,
      permiso: base.permiso || "",
      visible: true,
      enMenu: base.enMenu !== false,
      enDrawer: base.enDrawer === true,
      menuSitio: base.menuSitio === true,
      roles: null,
    });
  }
  return lista;
}

function textoRolesPantalla(p) {
  if (p.roles == null) return "Todos los roles";
  if (!p.roles.length) return "Ningún rol";
  return p.roles.map((id) => roles.find((r) => r.id === id)?.etiqueta || id).join(", ");
}

function idDesdeEtiqueta(texto) {
  const base = String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ñ/g, "n")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  let id = base || "rol";
  let n = 2;
  while (roles.some((r) => r.id === id)) {
    id = `${base || "rol"}_${n}`;
    n += 1;
  }
  return id;
}

function gruposOrdenados() {
  return [...new Set(pantallas.map((p) => p.grupo))].sort(
    (a, b) => ordenGrupo(a) - ordenGrupo(b) || String(a).localeCompare(String(b), "es")
  );
}

function lugarDe(p) {
  if (p.enMenu && p.enDrawer) return "ambos";
  if (p.enMenu) return "menu";
  if (p.enDrawer) return "cajon";
  return "ninguno";
}

function textoLugar(lugar) {
  if (lugar === "menu") return "Menú";
  if (lugar === "cajon") return "Cajón";
  if (lugar === "ambos") return "Menú y cajón";
  return "Sin ubicar";
}

function coincideLugar(p) {
  return filtroLugar === "todos" || lugarDe(p) === filtroLugar;
}

function pantallasDeHoja() {
  const base = hoja === "ubicacion" ? pantallas.slice() : pantallas.filter((p) => p.grupo === hoja);
  return base.filter(coincideLugar).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"));
}

function htmlFiltroLugar() {
  const filtros = [
    ["todos", "Todas"],
    ["menu", "Menú"],
    ["cajon", "Cajón"],
    ["ambos", "Menú y cajón"],
    ["ninguno", "Sin ubicar"],
  ];
  const botones = filtros
    .map(
      ([id, etiqueta]) =>
        `<button type="button" class="ag-mini ${filtroLugar === id ? "is-on" : ""}" data-filtro="${id}">${etiqueta}</button>`
    )
    .join("");
  return `<div class="ag-filtro"><div class="ag-filtro-botones">${botones}</div><button type="button" class="ag-mini" data-accion="reorganizar">Reorganizar orden</button></div>`;
}

function htmlTarjeta(p) {
  const lugar = lugarDe(p);
  const nueva = esPantallaNueva(p);
  return `
    <article class="ag-card ${p.visible ? "is-on" : "is-off"}${parcialDe(p) ? " is-pendiente" : ""}" data-id="${esc(p.id)}">
      <div class="ag-card-top">
        <div class="ag-card-id">
          <span class="ag-emoji" aria-hidden="true">${esc(p.emoji || "•")}</span>
          <span>
            <strong>${esc(p.nombre)}</strong>
            <span class="ag-sub">${esc(p.descripcion)} · ${esc(p.ruta || p.id)}</span>
            <span class="ag-sub">Roles: ${esc(textoRolesPantalla(p))}</span>
          </span>
        </div>
        <button type="button" class="ag-estado-btn" data-accion="visible" aria-pressed="${p.visible ? "true" : "false"}">${p.permiso === "boton" ? (p.visible ? "Visible" : "Oculto") : p.visible ? "Activa" : "Inactiva"}</button>
      </div>
      <div class="ag-orden">
        <button type="button" class="ag-mini" data-accion="subir" aria-label="Subir">↑</button>
        <label>Orden<input data-orden type="number" value="${esc(p.orden)}" /></label>
        <button type="button" class="ag-mini" data-accion="bajar" aria-label="Bajar">↓</button>
        <span class="ag-badge ag-badge-${lugar}">${textoLugar(lugar)}</span>
      </div>
      <div class="ag-lugar">
        <button type="button" class="ag-mini ${lugar === "menu" ? "is-on" : ""}" data-accion="lugar-menu">Solo menú</button>
        <button type="button" class="ag-mini ${lugar === "cajon" ? "is-on" : ""}" data-accion="lugar-cajon">Solo cajón</button>
        <button type="button" class="ag-mini ${lugar === "ambos" ? "is-on" : ""}" data-accion="lugar-ambos">Menú y cajón</button>
        <button type="button" class="ag-mini ${lugar === "ninguno" ? "is-on" : ""}" data-accion="lugar-ninguno">Quitar ubicación</button>
      </div>
      <div class="ag-lugar">
        <button type="button" class="ag-mini" data-accion="duplicar-menu">Duplicar al menú</button>
        <button type="button" class="ag-mini" data-accion="duplicar-cajon">Duplicar al cajón</button>
        <button type="button" class="ag-mini" data-accion="duplicar-ambos">Duplicar en ambos</button>
        ${nueva ? `<button type="button" class="ag-mini" data-accion="quitar-copia">Descartar copia</button>` : ""}
      </div>
      <div class="ag-flags">
        <button type="button" class="ag-mini" data-accion="editar">Editar</button>
        <label><span>En el menú</span><input type="checkbox" data-flag="enMenu" ${p.enMenu ? "checked" : ""} /></label>
        <label><span>En el cajón</span><input type="checkbox" data-flag="enDrawer" ${p.enDrawer ? "checked" : ""} /></label>
      </div>
      <form class="ag-form" hidden>
        <label>Nombre<input name="nombre" value="${esc(p.nombre)}" maxlength="80" /></label>
        <label>Ruta<input name="ruta" value="${esc(p.ruta)}" maxlength="80" /></label>
        <label class="ag-ancho">Descripción<input name="descripcion" value="${esc(p.descripcion)}" maxlength="180" /></label>
        <label>Grupo<input name="grupo" value="${esc(p.grupo)}" maxlength="40" list="ag-grupos" /></label>
        <label>Orden<input name="orden" type="number" value="${esc(p.orden)}" /></label>
        <label>Permiso<input name="permiso" value="${esc(p.permiso)}" maxlength="60" /></label>
        <label>Emoji<input name="emoji" value="${esc(p.emoji)}" maxlength="8" /></label>
        <div class="ag-ancho"><button type="submit" class="ag-mini">Aplicar</button></div>
      </form>
    </article>`;
}

function coincideFiltroRol(p) {
  if (filtroRol === "activas") return p.visible !== false;
  if (filtroRol === "menu") return p.enMenu === true;
  if (filtroRol === "cajon") return p.enDrawer === true;
  if (filtroRol === "ambos") return p.enMenu === true && p.enDrawer === true;
  return true;
}

function htmlFiltroRol() {
  const filtros = [
    ["todas", "Todas"],
    ["activas", "Activas"],
    ["menu", "Menú"],
    ["cajon", "Cajón"],
    ["ambos", "Menú y cajón"],
  ];
  return `<div class="ag-filtro"><div class="ag-filtro-botones">${filtros
    .map(
      ([id, etiqueta]) =>
        `<button type="button" class="ag-mini ${filtroRol === id ? "is-on" : ""}" data-filtro-rol="${id}">${etiqueta}</button>`
    )
    .join("")}</div></div>`;
}

function htmlSeleccionRol(rol) {
  const visibles = pantallas.filter(coincideFiltroRol);
  const bloques = gruposOrdenados()
    .map((grupo) => {
      const items = visibles
        .filter((p) => p.grupo === grupo)
        .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"));
      if (!items.length) return "";
      return `<h3 class="ag-grupo">${esc(tituloGrupo(grupo))}</h3><ul class="ag-lista">${items
        .map((p) => {
          const on = rolesMarcados(p).has(rol.id);
          const estado = `${p.visible ? "Activa" : "Inactiva"} · ${textoLugar(lugarDe(p))}`;
          return `<li><label><span>${esc(p.emoji || "")} ${esc(p.nombre)}<span class="ag-sub">${esc(estado)}</span></span><input type="checkbox" data-pantalla="${esc(p.id)}" ${on ? "checked" : ""} /></label></li>`;
        })
        .join("")}</ul>`;
    })
    .join("");
  const tipos = tiposDeRol(rol.id).map((id) => tituloGrupo(id));
  const resumen = tipos.length ? `Tipos que ve: ${tipos.join(", ")}.` : "Este rol no ve ninguna pantalla.";
  const vacio = bloques ? "" : `<p class="ag-sub">No hay pantallas con este filtro.</p>`;
  return `<button type="button" class="ag-mini" data-cerrar-rol="1">Volver a las carpetas</button><h2>${esc(rol.etiqueta)}</h2><p class="ag-sub">Filtra por activas, menú o cajón y marca las que ve este rol. ${esc(resumen)} ${visibles.length} en esta vista.</p>${htmlFiltroRol()}${bloques}${vacio}`;
}

function pantallasMenuSitio() {
  const orden = ["inicio", "recoleccion", "historial", "bodega", "transporte", "operadores", "estadisticas", "nfc", "tarjetas", "configuracion", "ayuda"];
  return pantallas
    .filter((p) => p.menuSitio)
    .sort((a, b) => orden.indexOf(a.id) - orden.indexOf(b.id) || a.nombre.localeCompare(b.nombre, "es"));
}

function htmlHojaAcceso() {
  if (!roles.length) {
    return `<h2>Acceso</h2><p class="ag-sub">No hay roles. Créalos en la hoja Roles.</p>`;
  }
  const menu = pantallasMenuSitio();
  const filas = roles
    .map((r) => {
      const fijo = esAdministradorDeLista(r.id);
      const activo = fijo || accesoRoles.includes(r.id);
      const n = menu.filter((p) => rolesMarcados(p).has(r.id)).length;
      return `<button type="button" class="ag-acceso-rol" data-abrir-acceso="${esc(r.id)}"><strong>${esc(r.etiqueta)}</strong><span class="ag-sub">${activo ? "Activo" : "Inactivo"} · ${n} de ${menu.length} pantallas del menú</span></button>`;
    })
    .join("");
  return `<h2>Acceso</h2><p class="ag-sub">Toca un rol. El diálogo define si puede entrar y qué pantallas del menú del sitio verá.</p><div class="ag-acceso-lista">${filas}</div>`;
}

function abrirDialogoAcceso(rolId) {
  const rol = roles.find((r) => r.id === rolId);
  const dlg = $("ag-acceso-dialog");
  if (!rol || !(dlg instanceof HTMLDialogElement)) return;
  dlg.dataset.rol = rol.id;
  const titulo = $("ag-acceso-titulo");
  if (titulo) titulo.textContent = rol.etiqueta;
  const activo = $("ag-acceso-activo");
  const fijo = esAdministradorDeLista(rol.id);
  if (activo instanceof HTMLInputElement) {
    activo.checked = fijo || accesoRoles.includes(rol.id);
    activo.disabled = fijo;
  }
  const nota = $("ag-acceso-nota");
  if (nota) {
    nota.textContent = fijo
      ? "El administrador siempre entra y ve todo el menú."
      : "Activo permite iniciar sesión. Marca las pantallas del menú que verá en el sitio.";
  }
  const caja = $("ag-acceso-pantallas");
  const menu = pantallasMenuSitio();
  const marcadas = menu.filter((p) => rolesMarcados(p).has(rol.id)).length;
  const cuenta = $("ag-acceso-cuenta");
  if (cuenta) cuenta.textContent = `${marcadas} de ${menu.length}`;
  if (caja) {
    caja.innerHTML = menu
      .map((p) => {
        const on = rolesMarcados(p).has(rol.id);
        const ruta = String(p.ruta || "").replace(/\.html$/i, "");
        const inicial = String(p.nombre || "•").trim().charAt(0).toUpperCase() || "•";
        return `<label class="ag-acceso-item"><span class="ag-acceso-marca" aria-hidden="true">${esc(inicial)}</span><span class="ag-acceso-texto"><strong>${esc(p.nombre)}</strong><span>${esc(ruta)}</span></span><input type="checkbox" data-menu-pantalla="${esc(p.id)}" ${on ? "checked" : ""} ${fijo ? "disabled" : ""} /></label>`;
      })
      .join("");
  }
  if (!dlg.open) dlg.showModal();
}

function htmlHojaRoles() {
  const rol = roles.find((r) => r.id === rolAbierto);
  if (rol) return htmlSeleccionRol(rol);
  const carpetas = roles
    .map(
      (r) => `
      <div class="ag-carpeta-wrap">
        <button type="button" class="ag-carpeta" data-abrir-rol="${esc(r.id)}">
          <span class="ag-carpeta-pestaña">${esc(r.etiqueta)}</span>
          <span class="ag-carpeta-cuerpo">
            <span class="ag-carpeta-hoja"></span>
            <span class="ag-carpeta-hoja ag-carpeta-hoja-2"></span>
            <span class="ag-carpeta-solapa"><span class="ag-carpeta-boca">${pantallasDeRol(r.id).length} pantallas</span></span>
          </span>
        </button>
        <button type="button" class="ag-mini" data-quitar-rol="${esc(r.id)}">Quitar</button>
      </div>`
    )
    .join("");
  return `
    <h2>Roles</h2>
    <p class="ag-sub">Cada carpeta es un rol. Al tocarla se abre su selección de pantallas.</p>
    <div class="ag-carpetas">${carpetas}</div>
    <form class="ag-alta" id="ag-form-rol">
      <input name="etiqueta" maxlength="60" placeholder="Nombre del rol" required />
      <button type="submit" class="ag-mini">Añadir</button>
    </form>`;
}

function pintarPestanas() {
  const barra = $("ag-subnav");
  if (!barra) return;
  const hojas = [
    ...gruposOrdenados().map((id) => ({ id, etiqueta: tituloGrupo(id) })),
    { id: "ubicacion", etiqueta: "Menú y cajón" },
    { id: "roles", etiqueta: "Roles" },
    { id: "acceso", etiqueta: "Acceso" },
  ];
  barra.innerHTML = hojas
    .map(
      (item) =>
        `<button type="button" role="tab" data-hoja="${esc(item.id)}" class="${hoja === item.id ? "is-on" : ""}" aria-selected="${hoja === item.id ? "true" : "false"}">${esc(item.etiqueta)}</button>`
    )
    .join("");
}

function pintar() {
  pintarPestanas();
  const page = $("ag-hoja");
  const libro = $("ag-libro");
  if (libro) libro.classList.toggle("is-abierto", Boolean(hoja));
  if (page) {
    if (!hoja) {
      page.innerHTML = `<div class="ag-tapa"><span class="ag-tapa-pestaña">REPDIMAR</span><strong>Pantallas</strong><p>Toca una hoja del libro. Esa carpeta se abre y muestra su selección.</p></div>`;
    } else if (hoja === "roles") {
      page.innerHTML = htmlHojaRoles();
    } else if (hoja === "acceso") {
      page.innerHTML = htmlHojaAcceso();
    } else {
      const lista = pantallasDeHoja();
      const titulo = hoja === "ubicacion" ? "Menú y cajón" : tituloGrupo(hoja);
      const vacio = lista.length ? "" : `<p class="ag-sub">No hay pantallas con este filtro.</p>`;
      page.innerHTML = `<h2>${esc(titulo)}</h2><p class="ag-sub">Filtra por dónde se ve, cambia el orden con las flechas y duplica si hace falta una copia en el menú, en el cajón o en los dos.</p>${htmlFiltroLugar()}<div class="ag-menu">${lista.map(htmlTarjeta).join("")}</div>${vacio}`;
    }
    const vista = `${hoja}|${rolAbierto}`;
    if (vista !== ultimaVista) {
      page.classList.toggle("is-desde-carpeta", hoja === "roles" && Boolean(rolAbierto));
      page.classList.remove("is-vuelta");
      void page.offsetWidth;
      page.classList.add("is-vuelta");
      ultimaVista = vista;
    }
  }
  if (!document.getElementById("ag-grupos")) {
    const lista = document.createElement("datalist");
    lista.id = "ag-grupos";
    for (const [id, nombre] of GRUPOS) {
      const op = document.createElement("option");
      op.value = id;
      op.label = nombre;
      lista.appendChild(op);
    }
    document.body.appendChild(lista);
  }
}

function leerClaveOperador(data) {
  if (!data || typeof data !== "object") return "";
  for (const [nombre, valor] of Object.entries(data)) {
    const n = String(nombre)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    if (n === "contrasena" || n === "password" || n === "clave") return String(valor ?? "");
  }
  return "";
}

function variantesClave(clave) {
  const cruda = String(clave ?? "");
  const limpia = cruda.trim();
  const lista = [];
  for (const candidata of [cruda, limpia]) {
    if (candidata && !lista.includes(candidata)) lista.push(candidata);
  }
  const paraAuth = limpia.length >= 6 ? limpia : (limpia + "000000").slice(0, 6);
  if (paraAuth && !lista.includes(paraAuth)) lista.push(paraAuth);
  return lista;
}

async function operadorDeSesionActual(u) {
  const email = String(u?.email || "").trim().toLowerCase();
  const snap = await getDocs(collection(db, "operators"));
  const idLocal = idOperarioDesdeEmail(email);
  if (idLocal) {
    const porId = snap.docs.find((item) => item.id.toLowerCase() === idLocal);
    if (porId) return { id: porId.id, data: porId.data() || {} };
  }
  if (email.endsWith(SUFIJO_EMAIL_ID_OPERARIO)) return null;
  const porCorreo = snap.docs.find((item) => String(item.data()?.email || "").trim().toLowerCase() === email);
  return porCorreo ? { id: porCorreo.id, data: porCorreo.data() || {} } : null;
}

async function claveEsDelOperario(u, op, clave) {
  const guardada = leerClaveOperador(op?.data);
  if (guardada && guardada.trim() === String(clave).trim()) return true;
  for (const candidata of variantesClave(clave)) {
    try {
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, candidata));
      return true;
    } catch (e) {
      const code = String(e?.code || "");
      if (
        code.includes("wrong-password") ||
        code.includes("invalid-credential") ||
        code.includes("invalid-login") ||
        code.includes("weak-password")
      ) {
        continue;
      }
      throw e;
    }
  }
  return false;
}

function pedirClaveValidada(validar) {
  const caja = $("ag-clave");
  const form = $("ag-clave-form");
  const error = $("ag-clave-error");
  const cancelar = $("ag-clave-cancelar");
  if (!caja || !form || !cancelar) return Promise.resolve(false);
  caja.hidden = false;
  if (error) error.textContent = "";
  const input = form.querySelector("input");
  const enviarBtn = form.querySelector("button[type='submit']");
  if (input) {
    input.value = "";
    input.focus();
  }
  return new Promise((resolve) => {
    let cerrado = false;
    const cerrar = (valor) => {
      if (cerrado) return;
      cerrado = true;
      caja.hidden = true;
      form.removeEventListener("submit", alEnviar);
      cancelar.removeEventListener("click", alCancelar);
      if (enviarBtn) enviarBtn.disabled = false;
      resolve(valor);
    };
    const alEnviar = async (ev) => {
      ev.preventDefault();
      if (cerrado) return;
      const clave = String(new FormData(form).get("clave") || "");
      if (!clave) {
        if (error) error.textContent = "Escribe la clave.";
        return;
      }
      if (enviarBtn) enviarBtn.disabled = true;
      if (error) error.textContent = "Comprobando clave…";
      try {
        const ok = await validar(clave);
        if (cerrado) return;
        if (!ok) {
          if (error) error.textContent = "La clave no coincide con la del operario. Los cambios siguen sin conservar.";
          if (input) input.focus();
          return;
        }
        cerrar(true);
      } catch (e) {
        if (!cerrado && error) error.textContent = e?.message || "No se pudo confirmar la clave.";
      } finally {
        if (enviarBtn && !cerrado) enviarBtn.disabled = false;
      }
    };
    const alCancelar = () => cerrar(false);
    form.addEventListener("submit", alEnviar);
    cancelar.addEventListener("click", alCancelar);
  });
}

async function confirmarClaveUsuario() {
  const u = auth.currentUser;
  if (!u || u.isAnonymous || !u.email) {
    throw new Error("Inicia sesión para confirmar el cambio con tu clave.");
  }
  const op = await operadorDeSesionActual(u);
  return pedirClaveValidada((clave) => claveEsDelOperario(u, op, clave));
}

async function guardar(p, parcial) {
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para guardar las pantallas.");
  const rolesGuardados = Object.prototype.hasOwnProperty.call(parcial, "roles")
    ? parcial.roles
    : p.roles == null
      ? roles.map((r) => r.id)
      : idsRolCoincidentes(p.roles);
  await setDoc(
    doc(db, "pantallas", p.id),
    {
      nombre: p.nombre,
      descripcion: p.descripcion,
      ruta: p.ruta,
      grupo: p.grupo,
      orden: p.orden,
      permiso: p.permiso || "",
      emoji: p.emoji || "",
      visible: p.visible !== false,
      enMenu: p.enMenu === true,
      enDrawer: p.enDrawer === true,
      roles: rolesGuardados,
      actualizadoEn: serverTimestamp(),
    },
    { merge: true }
  );
}

function pantallaPorId(id) {
  return pantallas.find((p) => p.id === id) || null;
}

function cambiarBandera(id, campo, valor) {
  const p = pantallaPorId(id);
  if (!p || guardando) return;
  p[campo] = valor;
  pintar();
  avisarPendiente();
}

function guardarRoles(id, marcados) {
  const p = pantallaPorId(id);
  if (!p || guardando) return;
  p.roles = idsRolCoincidentes(marcados);
  pintar();
  avisarPendiente();
}

function guardarFormulario(form) {
  const card = form.closest("[data-id]");
  const id = card?.getAttribute("data-id") || "";
  const p = pantallaPorId(id);
  if (!p || guardando) return;
  const leer = (nombre) => String(new FormData(form).get(nombre) || "").trim();
  Object.assign(p, {
    nombre: leer("nombre") || p.id,
    descripcion: leer("descripcion"),
    ruta: leer("ruta"),
    grupo: leer("grupo"),
    orden: Number(leer("orden")) || 0,
    permiso: leer("permiso"),
    emoji: leer("emoji"),
  });
  pintar();
  avisarPendiente();
}

function fijarLugar(id, lugar) {
  const p = pantallaPorId(id);
  if (!p || guardando) return;
  p.enMenu = lugar === "menu" || lugar === "ambos";
  p.enDrawer = lugar === "cajon" || lugar === "ambos";
  pintar();
  avisarPendiente();
}

function aplicarOrdenVisible(lista) {
  lista.forEach((p, idx) => {
    p.orden = (idx + 1) * 10;
  });
}

function moverPantalla(id, delta) {
  if (guardando) return;
  const lista = pantallasDeHoja();
  const i = lista.findIndex((p) => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= lista.length) return;
  const [item] = lista.splice(i, 1);
  lista.splice(j, 0, item);
  aplicarOrdenVisible(lista);
  pintar();
  avisarPendiente();
}

function reorganizarVisibles() {
  if (guardando) return;
  const lista = pantallasDeHoja();
  if (lista.length < 2) return;
  aplicarOrdenVisible(lista);
  pintar();
  avisarPendiente();
}

function idCopia(baseId, destino) {
  const raiz = `${baseId}_${destino}`;
  let id = raiz;
  let n = 2;
  while (pantallas.some((p) => p.id === id)) {
    id = `${raiz}_${n}`;
    n += 1;
  }
  return id;
}

function duplicarPantalla(id, destino) {
  const p = pantallaPorId(id);
  if (!p || guardando) return;
  const copia = clonarPantalla(p);
  const sufijo = destino === "cajon" ? "cajón" : destino === "ambos" ? "menú y cajón" : "menú";
  copia.id = idCopia(p.id, destino);
  copia.nombre = `${p.nombre} (${sufijo})`;
  copia.enMenu = destino === "menu" || destino === "ambos";
  copia.enDrawer = destino === "cajon" || destino === "ambos";
  const delGrupo = pantallas.filter((item) => item.grupo === p.grupo);
  copia.orden = delGrupo.reduce((max, item) => Math.max(max, Number(item.orden) || 0), 0) + 10;
  pantallas.push(copia);
  filtroLugar = destino === "cajon" ? "cajon" : destino === "ambos" ? "ambos" : "menu";
  if (!hoja || hoja === "roles" || hoja === "acceso") hoja = "ubicacion";
  pintar();
  avisarPendiente();
}

function quitarCopia(id) {
  const p = pantallaPorId(id);
  if (!p || guardando || !esPantallaNueva(p)) return;
  pantallas = pantallas.filter((item) => item.id !== id);
  pintar();
  avisarPendiente();
}

function fijarVisibles(valor) {
  if (!pantallas.length || guardando) return;
  if (!valor) {
    const ok = window.confirm("¿Desactivar todas las pantallas?");
    if (!ok) return;
  }
  for (const p of pantallas) p.visible = valor;
  pintar();
  avisarPendiente();
}

async function conservar() {
  if (guardando || !hayPendientes()) return;
  if (!estaRepdimarOnline()) {
    setError("Pasa a Online para conservar los cambios.");
    return;
  }
  guardando = true;
  pintarBotonGuardar();
  setError("");
  setEstado("Escribe tu clave una vez para conservar todos los cambios.");
  try {
    const ok = await confirmarClaveUsuario();
    if (!ok) {
      setEstado(textoPendiente());
      return;
    }
    setEstado("Guardando…");
    const tareas = [];
    const idsNuevos = new Set(rolesNuevos().map((rol) => rol.id));
    for (const rol of roles) {
      const esNuevo = idsNuevos.has(rol.id);
      if (!esNuevo && !rolesConPantallasCambiadas().some((item) => item.id === rol.id)) continue;
      const datos = {
        etiqueta: rol.etiqueta,
        activo: true,
        pantallas: pantallasDeRol(rol.id),
        tipos: tiposDeRol(rol.id),
        actualizadoEn: serverTimestamp(),
      };
      if (esNuevo) datos.descripcion = "";
      tareas.push(setDoc(doc(db, "roles", rol.id), datos, { merge: true }));
    }
    for (const p of pantallas) {
      const parcial = parcialDe(p);
      if (parcial) tareas.push(guardar(p, parcial));
    }
    for (const rol of rolesQuitados()) {
      tareas.push(deleteDoc(doc(db, "roles", rol.id)));
    }
    if (accesoCambio()) {
      tareas.push(
        setDoc(
          doc(db, COLECCION_CONFIGURACION, DOC_ACCESO_SITIO),
          { roles: accesoRoles.slice(), actualizadoEn: serverTimestamp() },
          { merge: true }
        )
      );
    }
    await Promise.all(tareas);
    await waitForPendingWrites(db);
    await cargar(true);
    setEstado("Cambios conservados.");
  } catch (e) {
    setError(e?.message || "No se pudieron conservar los cambios.");
    setEstado(textoPendiente());
  } finally {
    guardando = false;
    pintarBotonGuardar();
  }
}

async function cargar(forzar) {
  if (hayPendientes() && !forzar) return;
  if (!estaRepdimarOnline()) {
    setEstado("Pasa a Online para cargar las pantallas.");
    return;
  }
  setEstado("Cargando pantallas…");
  setError("");
  try {
    const [snapPantallas, snapRoles, snapAcceso] = await Promise.all([
      getDocs(collection(db, "pantallas")),
      getDocs(collection(db, "roles")),
      getDoc(doc(db, COLECCION_CONFIGURACION, DOC_ACCESO_SITIO)),
    ]);
    roles = [];
    snapRoles.forEach((item) => {
      const d = item.data() || {};
      if (d.activo === false) return;
      roles.push({
        id: item.id,
        etiqueta: String(d.etiqueta || d.nombre || item.id),
        pantallas: Array.isArray(d.pantallas) ? d.pantallas.map((x) => String(x)) : null,
      });
    });
    roles.sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
    pantallas = fusionarPantallas(snapPantallas.docs);
    const rolesEnPantallas = pantallas.map((p) => ({ id: p.id, roles: p.roles == null ? null : p.roles.slice() }));
    proyectarPantallasDeRoles();
    const guardados = snapAcceso.exists() ? snapAcceso.data()?.roles : null;
    accesoRoles = Array.isArray(guardados) ? accesoDesdeGuardado(guardados) : accesoPorDefecto();
    tomarBase();
    for (const p of pantallas) {
      const base = basePantallas.find((item) => item.id === p.id);
      if (base && p.nombrePrevio) base.nombre = p.nombrePrevio;
      if (base && p.descripcionPrevia) base.descripcion = p.descripcionPrevia;
      delete p.nombrePrevio;
      delete p.descripcionPrevia;
    }
    for (const base of basePantallas) {
      const prev = rolesEnPantallas.find((item) => item.id === base.id);
      const actual = pantallas.find((p) => p.id === base.id);
      if (!prev || !actual || mismosRoles(actual.roles, prev.roles)) continue;
      base.roles = prev.roles == null ? null : prev.roles.slice();
    }
    pintar();
    pintarBotonGuardar();
    if (hayPendientes()) {
      setEstado(textoPendiente());
    } else {
      setEstado(
        pantallas.length
          ? `${pantallas.filter((p) => p.visible).length} activas de ${pantallas.length} pantallas de la colección.`
          : "No hay pantallas en uso."
      );
    }
  } catch (e) {
    console.warn(e);
    setError(e?.message || "No se pudieron leer las pantallas.");
    setEstado("");
  }
}

function añadirRol(etiqueta) {
  const nombre = String(etiqueta || "").trim();
  if (!nombre || guardando) return;
  const id = idDesdeEtiqueta(nombre);
  roles.push({ id, etiqueta: nombre, pantallas: null });
  roles.sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
  hoja = "roles";
  rolAbierto = id;
  pintar();
  avisarPendiente();
}

function quitarRol(id) {
  const rol = roles.find((r) => r.id === id);
  if (!rol || guardando) return;
  roles = roles.filter((r) => r.id !== id);
  if (rolAbierto === id) rolAbierto = "";
  accesoRoles = accesoRoles.filter((rid) => rid !== id);
  const restantes = roles.map((r) => r.id);
  for (const p of pantallas) {
    if (!Array.isArray(p.roles) || !p.roles.includes(id)) continue;
    const marcados = p.roles.filter((rid) => rid !== id);
    const todos = restantes.length > 0 && marcados.length === restantes.length;
    p.roles = todos ? null : marcados;
  }
  pintar();
  avisarPendiente();
}

function init() {
  $("ag-subnav")?.addEventListener("click", (ev) => {
    const t = ev.target instanceof Element ? ev.target : null;
    const id = t?.closest("[data-hoja]")?.getAttribute("data-hoja") || "";
    if (!id) return;
    aperturaCarpeta += 1;
    hoja = hoja === id ? "" : id;
    if (hoja !== "roles") rolAbierto = "";
    pintar();
  });
  document.addEventListener("click", (ev) => {
    const t = ev.target instanceof Element ? ev.target : null;
    const quitar = t?.closest("[data-quitar-rol]")?.getAttribute("data-quitar-rol") || "";
    if (quitar) quitarRol(quitar);
  });
  document.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement) || form.id !== "ag-form-rol") return;
    ev.preventDefault();
    const etiqueta = String(new FormData(form).get("etiqueta") || "");
    añadirRol(etiqueta);
  });
  $("ag-hoja")?.addEventListener("click", (ev) => {
    const t = ev.target instanceof Element ? ev.target : null;
    const abrirAcceso = t?.closest("[data-abrir-acceso]")?.getAttribute("data-abrir-acceso") || "";
    if (abrirAcceso) {
      abrirDialogoAcceso(abrirAcceso);
      return;
    }
    const abrir = t?.closest("[data-abrir-rol]")?.getAttribute("data-abrir-rol") || "";
    if (abrir) {
      const carpeta = t.closest(".ag-carpeta");
      if (!carpeta || carpeta.classList.contains("is-abriendo")) return;
      const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      carpeta.classList.add("is-abriendo");
      const turno = ++aperturaCarpeta;
      window.setTimeout(() => {
        if (turno !== aperturaCarpeta) return;
        rolAbierto = abrir;
        pintar();
      }, reducir ? 0 : 460);
      return;
    }
    if (t?.closest("[data-cerrar-rol]")) {
      rolAbierto = "";
      pintar();
      return;
    }
    const filtroRolId = t?.closest("[data-filtro-rol]")?.getAttribute("data-filtro-rol") || "";
    if (filtroRolId === "todas" || filtroRolId === "activas" || filtroRolId === "menu" || filtroRolId === "cajon" || filtroRolId === "ambos") {
      filtroRol = filtroRolId;
      pintar();
      return;
    }
    const filtro = t?.closest("[data-filtro]")?.getAttribute("data-filtro") || "";
    if (filtro === "todos" || filtro === "menu" || filtro === "cajon" || filtro === "ambos" || filtro === "ninguno") {
      filtroLugar = filtro;
      pintar();
      return;
    }
    const accionGlobal = t?.closest("[data-accion]")?.getAttribute("data-accion") || "";
    if (accionGlobal === "reorganizar") {
      reorganizarVisibles();
      return;
    }
    const card = t?.closest("[data-id]");
    if (!card) return;
    const id = card.getAttribute("data-id") || "";
    const accion = t.closest("[data-accion]")?.getAttribute("data-accion");
    if (accion === "subir") {
      moverPantalla(id, -1);
      return;
    }
    if (accion === "bajar") {
      moverPantalla(id, 1);
      return;
    }
    if (accion === "lugar-menu" || accion === "lugar-cajon" || accion === "lugar-ambos" || accion === "lugar-ninguno") {
      fijarLugar(id, accion.slice("lugar-".length));
      return;
    }
    if (accion === "duplicar-menu" || accion === "duplicar-cajon" || accion === "duplicar-ambos") {
      duplicarPantalla(id, accion.slice("duplicar-".length));
      return;
    }
    if (accion === "quitar-copia") {
      quitarCopia(id);
      return;
    }
    if (accion === "visible") {
      const p = pantallaPorId(id);
      if (p) cambiarBandera(id, "visible", !p.visible);
      return;
    }
    if (accion === "editar") {
      const form = card.querySelector(".ag-form");
      if (form) form.hidden = !form.hidden;
    }
  });
  document.addEventListener("change", (ev) => {
    const input = ev.target;
    if (!(input instanceof HTMLInputElement)) return;
    const id = input.closest("[data-id]")?.getAttribute("data-id") || "";
    const accesoId = input.dataset.accesoRol || "";
    if (accesoId) {
      if (esAdministradorDeLista(accesoId)) return;
      const set = new Set(accesoRoles);
      if (input.checked) set.add(accesoId);
      else set.delete(accesoId);
      accesoRoles = roles.map((r) => r.id).filter((rid) => set.has(rid) || esAdministradorDeLista(rid));
      pintar();
      avisarPendiente();
      return;
    }
    if (input.id === "ag-acceso-activo") {
      const rolId = $("ag-acceso-dialog")?.dataset.rol || "";
      if (!rolId || esAdministradorDeLista(rolId)) return;
      const set = new Set(accesoRoles);
      if (input.checked) set.add(rolId);
      else set.delete(rolId);
      accesoRoles = roles.map((r) => r.id).filter((rid) => set.has(rid) || esAdministradorDeLista(rid));
      pintar();
      avisarPendiente();
      return;
    }
    if (input.dataset.menuPantalla) {
      const rolId = $("ag-acceso-dialog")?.dataset.rol || "";
      const p = pantallaPorId(input.dataset.menuPantalla);
      if (!rolId || !p || esAdministradorDeLista(rolId)) return;
      const marcados = roles.map((r) => r.id).filter((rid) => rolesMarcados(p).has(rid));
      const queda = input.checked ? [...new Set([...marcados, rolId])] : marcados.filter((rid) => rid !== rolId);
      guardarRoles(p.id, queda);
      const menu = pantallasMenuSitio();
      const n = menu.filter((item) => rolesMarcados(item).has(rolId)).length;
      const cuenta = $("ag-acceso-cuenta");
      if (cuenta) cuenta.textContent = `${n} de ${menu.length}`;
      return;
    }
    if (input.dataset.pantalla) {
      const rolId = rolAbierto;
      const p = pantallaPorId(input.dataset.pantalla);
      if (!rolId || !p) return;
      const marcados = roles.map((r) => r.id).filter((rid) => rolesMarcados(p).has(rid));
      const queda = input.checked ? [...new Set([...marcados, rolId])] : marcados.filter((rid) => rid !== rolId);
      guardarRoles(p.id, queda);
      return;
    }
    if (input.dataset.orden != null && input.closest("[data-id]")) {
      const p = pantallaPorId(id);
      if (!p || guardando) return;
      p.orden = Number(input.value) || 0;
      pintar();
      avisarPendiente();
      return;
    }
    if (!input.dataset.flag) return;
    cambiarBandera(id, input.dataset.flag, input.checked);
  });
  $("ag-hoja")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (ev.target instanceof HTMLFormElement) guardarFormulario(ev.target);
  });
  $("ag-acceso-cerrar")?.addEventListener("click", () => {
    const dlg = $("ag-acceso-dialog");
    if (dlg instanceof HTMLDialogElement && dlg.open) dlg.close();
  });
  $("ag-todas-off")?.addEventListener("click", () => fijarVisibles(false));
  document.querySelectorAll(".ag-guardar").forEach((btn) => {
    btn.addEventListener("click", () => void conservar());
  });
  onAuthStateChanged(auth, () => {
    if (estaRepdimarOnline()) void cargar();
  });
  window.addEventListener(REPDIMAR_ONLINE_EVENT, () => void cargar());
  void cargar();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
