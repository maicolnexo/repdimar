// usuarios.js — CRUD de operarios en Firestore (colección: operators)
import {
  auth,
  collection,
  createUserWithEmailAndPassword,
  db,
  deleteDoc,
  doc,
  fetchSignInMethodsForEmail,
  GoogleAuthProvider,
  getDoc,
  getDocs,
  getDocFromServer,
  getDownloadURL,
  onAuthStateChanged,
  onSnapshot,
  setDoc,
  query,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  deleteObject,
  listAll,
  storage,
  storageRef,
  Timestamp,
  updateDoc,
  uploadBytes,
  where,
  waitForPendingWrites,
} from "./firebase-init.js?v=actualiza2";
import {
  anunciarRolOperador,
  authPortalMarcarSesionPersistida,
  claveRol,
  COLECCION_CONFIGURACION,
  leerRolDocumento,
  mensajeErrorFirebaseAuth,
  parcheRolDocumento,
  resolverEmailParaAuth,
  SUFIJO_EMAIL_ID_OPERARIO,
} from "./auth-shared.js?v=acceso12";
import { abrirCampos, cerrarCampos } from "./repdimar-cifrado.js?v=cifrado1";
import {
  clavesSolicitud,
  depurarAlertasRevisadas,
  ignorarSolicitudesRepetidas,
  parcheCardSolicitud,
  selloAlertaRevisada,
  cerrarTelefonoChat,
  pintarPanelAlertas,
  solicitudesVisibles,
  toggleVentanaListaChats,
} from "./alertas-nav.js?v=alerta118";
import { activarOnline, estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";

const COLECCION = "operators";
const DOC_VIGENCIA_USUARIOS = "vigencia_usuarios";
/** @type {"general" | "usuarios"} */
let pestanaUsuarios = "general";
let vistaGeneral = "individual";
let filtroGeneral = { rol: "", estado: "", tarjeta: "", orden: "nombre" };
let listaGeneralTicket = 0;
let vigenciaCache = { cantidad: 24, unidad: "horas" };
const perfilesEnBorrado = new Set();
let listaUsuariosTicket = 0;
/** Sigue marcado toda la sesión para que un guardado tardío no recree el documento. */
const operariosDescartados = new Set();

/** Perfil que todo operario tiene desde que se crea. */
const SECCIONES_OPERARIO = ["identidad", "lugar", "acceso", "sistema", "otros"];

const ETIQUETAS_CAMPO_OPERARIO = {
  nombre: "Nombre",
  apellido: "Apellido",
  cedula: "Cédula",
  email: "Correo",
  telefono: "Teléfono",
  fotoUrl: "Foto",
  empresa: "Empresa",
  licencia: "Licencia",
  direccion: "Dirección",
  ciudad: "Ciudad",
  sede: "Sede",
  turno: "Turno",
  rol: "Rol",
  estado: "Estado",
  documentoOperador: "ID operario",
  numeroTarjeta: "Número de tarjeta",
  tarjetaBloqueada: "Tarjeta bloqueada",
  contraseña: "Contraseña",
  fechaRegistro: "Fecha de registro",
  fechaUltimaActividad: "Última actividad",
};

/** Recuerda qué operario estaba seleccionado al recargar la página (solo esta pestaña). */
const STORAGE_OPERARIO_ID = "repdimar-usuarios-operario-id";
const STORAGE_DESDE_FICHA = "repdimar-usuarios-desde-ficha";
/** Solo se llena al entrar desde Mi ficha. Las demás entradas abren el formulario en limpio. */
let fichaAlEntrar = "";
const COLECCION_ALERTAS = "alertas";
const COLECCION_ROLES = "roles";
const CLOUDINARY_CLOUD_NAME = "k055u5wv";
const CLOUDINARY_UPLOAD_PRESET_KEY = "repdimar-cloudinary-upload-preset";
/** Preset unsigned en la cuenta Cloudinary (otras apps leen fotoUrl de Firestore). */
const CLOUDINARY_UPLOAD_PRESET_DEFAULT = "repdimar_unsigned";
let migracionFotosCloudinaryEnCurso = false;

/** Máximo lado en px del avatar subido; JPEG con buena compresión para app y Storage. */
const FOTO_PERFIL_MAX_LADO = 1024;
const FOTO_PERFIL_CALIDAD_JPEG = 0.82;

/** Catálogo desde Firestore `roles/{idDoc}`; si está vacío se usa lista local de respaldo. */
/** @type {{ id: string; label: string }[]} */
let catalogoRolesFirestore = [];

/** Vista previa temporal del JPEG generado (`blob:`); revocar al cambiar foto u operario. */
let fotoCardBlobUrl = null;

/** @type {import("firebase/firestore").QueryDocumentSnapshot[]} */
let operadoresDocs = [];
/** @type {import("firebase/firestore").QueryDocumentSnapshot[]} */
let alertasDocs = [];
const solicitudesEnCurso = new Set();
/** Lista ordenada para el buscador: { id, label } */
let operadoresOpciones = [];
let comboUsuarioEnfocado = false;
/** @type {ReturnType<typeof setTimeout> | null} */
let comboUsuarioBlurTimer = null;
let comboUsuarioIndiceActivo = -1;

let idSeleccionado = null;
/** «Nuevo» sin documento Firestore hasta pulsar crear/guardar. */
let borradorNuevoOperario = false;

const TEXTO_BOTON_GUARDAR_DEFAULT = "Guardar (reemplazar)";
const TEXTO_BOTON_GUARDAR_CREAR = "Crear operario";
const CLASE_FILA_LICENCIA_ID_DOC = "usuarios-fila-licencia-id-doc";
/** Prefijo del ID propuesto en borrador antes de las iniciales y los dígitos. */
const PREFIJO_ID_AUTOGENERADO_OPERARIO = "Op";

/** @type {Record<string, unknown> | null} */
let dataOriginal = null;
/** @type {string[]} */
let clavesOriginales = [];

function $(id) {
  return document.getElementById(id);
}

/** Campos de acceso: barra usuarios y/o pantalla global auth-portal. */
function elAuthEmail() {
  return /** @type {HTMLInputElement | null} */ ($("usuarios-auth-email") || $("auth-portal-email"));
}
function elAuthPassword() {
  return /** @type {HTMLInputElement | null} */ ($("usuarios-auth-password") || $("auth-portal-password"));
}

function setTexto(el, s) {
  if (!el) return;
  el.textContent = s == null ? "" : String(s);
}

function textoNormBusqueda(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Primer rol con texto. Un campo `rol` vacío no tapa `Rol` u otro alias. */
function leerRolOperador(d) {
  return leerRolDocumento(d);
}

function esRolUsuario(data) {
  return claveRol(leerRolOperador(data)) === "usuario";
}

function perfilEstaBloqueado(data) {
  const estado = String(data?.estado ?? data?.Estado ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
  return estado === "bloqueado" || estado === "inactivo";
}

function millisCampo(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "number" && Number.isFinite(ts)) return ts;
  if (typeof ts === "object" && ts != null && "seconds" in ts) {
    const s = Number(ts.seconds);
    if (Number.isFinite(s)) return s * 1000;
  }
  return 0;
}

function msVigencia(cantidad, unidad) {
  const n = Math.max(1, Number(cantidad) || 1);
  const factores = {
    minutos: 60000,
    horas: 3600000,
    dias: 86400000,
    meses: 30 * 86400000,
    anos: 365 * 86400000,
  };
  return n * (factores[unidad] || factores.horas);
}

function etiquetaUnidadVigencia(unidad) {
  return (
    {
      minutos: "minutos",
      horas: "horas",
      dias: "días",
      meses: "meses",
      anos: "años",
    }[unidad] || "horas"
  );
}

function textoRestante(hastaMs) {
  if (!hastaMs) return "Sin vigencia";
  const diff = hastaMs - Date.now();
  if (diff <= 0) return "Vencido";
  let resto = Math.floor(diff / 1000);
  const tabla = [
    [365 * 24 * 3600, "año", "años"],
    [24 * 3600, "día", "días"],
    [3600, "hora", "horas"],
    [60, "minuto", "minutos"],
    [1, "segundo", "segundos"],
  ];
  const partes = [];
  for (const [tam, uno, varios] of tabla) {
    const n = Math.floor(resto / tam);
    resto %= tam;
    if (!n) continue;
    if (tam === 1 && diff >= 3600000) continue;
    partes.push(`${n} ${n === 1 ? uno : varios}`);
  }
  return partes.length ? `Vence en ${partes.join(", ")}` : "Vence en 1 segundo";
}

function marcarVigencia(el, hastaMs) {
  if (!el) return;
  if (!hastaMs) {
    delete el.dataset.vigente;
    el.textContent = "Sin vigencia";
    return;
  }
  el.dataset.vigente = String(hastaMs);
  el.textContent = textoRestante(hastaMs);
}

function cuentaVigencia(data, prevista) {
  const el = document.createElement("small");
  el.dataset.rolVigencia = "";
  const hasta = millisCampo(data?.vigenteHasta);
  if (hasta) {
    marcarVigencia(el, hasta);
    return el;
  }
  if (prevista) {
    const n = Math.max(1, Number(vigenciaCache.cantidad) || 24);
    el.textContent = `Vigencia: ${n} ${etiquetaUnidadVigencia(vigenciaCache.unidad)}`;
    return el;
  }
  marcarVigencia(el, 0);
  return el;
}

function copiarVigencia(destino, origen) {
  const nueva = origen.querySelector("[data-rol-vigencia]");
  let vieja = destino.querySelector("[data-rol-vigencia]");
  if (!nueva) {
    vieja?.remove();
    return;
  }
  if (!vieja) {
    vieja = document.createElement("small");
    vieja.dataset.rolVigencia = "";
    const ancla = destino.querySelector(".usuarios-espera-acciones, .usuarios-lista-opciones");
    if (ancla) ancla.before(vieja);
    else destino.appendChild(vieja);
  }
  vieja.textContent = nueva.textContent;
  if (nueva.dataset.vigente) vieja.dataset.vigente = nueva.dataset.vigente;
  else delete vieja.dataset.vigente;
}

function refrescarContadoresVigencia() {
  for (const el of document.querySelectorAll("[data-vigente]")) {
    el.textContent = textoRestante(Number(el.dataset.vigente));
  }
}

setInterval(refrescarContadoresVigencia, 1000);

function conVigenciaSiUsuario(data, anterior) {
  const base = { ...(anterior || {}), ...(data || {}) };
  if (!data || !esRolUsuario(base)) return data;
  const previo = data.vigenteHasta || anterior?.vigenteHasta;
  if (millisCampo(previo)) return { ...data, vigenteHasta: previo };
  return {
    ...data,
    vigenteHasta: Timestamp.fromMillis(
      Date.now() + msVigencia(vigenciaCache.cantidad, vigenciaCache.unidad)
    ),
  };
}

function enEsperaAprobacion(data) {
  const estado = claveRol(String(data?.estado ?? ""));
  return (
    estado === "pendiente" ||
    estado === "espera" ||
    estado === "enespera" ||
    estado === "poraprobar" ||
    estado === "programada"
  );
}

function alertaEnEspera(data) {
  if (String(data?.tipo || "") !== "acceso_desconocido") return false;
  const estado = String(data?.estado || "")
    .trim()
    .toLowerCase();
  return !estado || estado === "pendiente" || estado === "programada";
}

function textoCuando(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function idDesdeSolicitud(idAlerta, data) {
  const candidatos = [data?.operadorId, data?.documentoOperador, data?.idOperario, data?.usuario];
  for (const candidato of candidatos) {
    const texto = String(candidato ?? "").trim();
    if (idDocumentoOperatorsValido(texto) && !texto.includes("@")) return texto;
  }
  const limpio = String(idAlerta || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 24);
  return `Op${limpio || "usr"}`;
}

async function aprobarAlerta(snap) {
  if (!auth.currentUser || solicitudesEnCurso.has(snap.id)) return;
  solicitudesEnCurso.add(snap.id);
  const estado = $("usuarios-vigencia-estado");
  try {
    const data = snap.data() || {};
    const idOp = idDesdeSolicitud(snap.id, data);
    const perfil = conVigenciaSiUsuario(
      completarPerfilOperario(
        {
          nombre: String(data.nombre || data.usuario || "").trim(),
          apellido: String(data.apellido || "").trim(),
          email: String(data.email || data.correo || "").trim(),
          cedula: String(data.cedula || data.documento || data.cedulaDocumento || "").trim(),
          telefono: String(data.telefono || data.celular || "").trim(),
          rol: "usuario",
          estado: "activo",
          documentoOperador: idOp,
        },
        idOp
      ),
      null
    );
    const refOp = doc(db, COLECCION, idOp);
    const ya = await getDoc(refOp);
    if (ya.exists()) {
      const parche = parcheRolDocumento(ya.data() || {}, "usuario");
      await setDoc(
        refOp,
        await cerrarCampos({ ...parche, estado: "activo", aprobarEn: null }),
        { merge: true }
      );
    } else {
      await setDoc(refOp, await cerrarCampos(perfil));
    }
    await updateDoc(doc(db, COLECCION_ALERTAS, snap.id), selloAlertaRevisada({ estado: "aprobada", operadorId: idOp }));
    await waitForPendingWrites(db);
    if (estado) estado.textContent = `Solicitud aprobada. Perfil ${idOp} con rol usuario.`;
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  } finally {
    solicitudesEnCurso.delete(snap.id);
  }
}

async function rechazarAlerta(snap) {
  if (!requiereSesionParaEscribir()) return;
  const nombre = String(snap.data()?.nombre || snap.data()?.correo || snap.id);
  if (!confirm(`¿Rechazar la solicitud de ${nombre}?`)) return;
  const estado = $("usuarios-vigencia-estado");
  try {
    await updateDoc(doc(db, COLECCION_ALERTAS, snap.id), selloAlertaRevisada({ estado: "rechazada" }));
    if (estado) estado.textContent = "Solicitud rechazada.";
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  }
}

async function programarAlerta(snap, valorFecha) {
  if (!requiereSesionParaEscribir()) return;
  const fecha = new Date(valorFecha);
  const estado = $("usuarios-vigencia-estado");
  if (Number.isNaN(fecha.getTime()) || fecha.getTime() <= Date.now()) {
    if (estado) estado.textContent = "Elige una fecha y hora posteriores a este momento.";
    return;
  }
  try {
    await updateDoc(doc(db, COLECCION_ALERTAS, snap.id), {
      estado: "programada",
      aprobarEn: Timestamp.fromDate(fecha),
      leida: false,
    });
    if (estado) estado.textContent = `Aprobación programada para ${textoCuando(fecha.getTime())}.`;
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  }
}

async function resolverOperadorEnEspera(snap, accion, valorFecha) {
  if (!requiereSesionParaEscribir()) return;
  const estado = $("usuarios-vigencia-estado");
  const id = snap.id;
  try {
    if (accion === "rechazar") {
      if (!confirm(`¿Rechazar el perfil ${id}?`)) return;
      await updateDoc(doc(db, COLECCION, id), { estado: "rechazado" });
      if (estado) estado.textContent = `Perfil ${id} rechazado.`;
      return;
    }
    if (accion === "programar") {
      const fecha = new Date(valorFecha);
      if (Number.isNaN(fecha.getTime()) || fecha.getTime() <= Date.now()) {
        if (estado) estado.textContent = "Elige una fecha y hora posteriores a este momento.";
        return;
      }
      await updateDoc(doc(db, COLECCION, id), {
        estado: "programada",
        aprobarEn: Timestamp.fromDate(fecha),
      });
      if (estado) estado.textContent = `Aprobación de ${id} programada para ${textoCuando(fecha.getTime())}.`;
      return;
    }
    const parche = parcheRolDocumento(snap.data() || {}, "usuario");
    const perfil = conVigenciaSiUsuario({ ...(snap.data() || {}), ...parche, estado: "activo" }, null);
    await setDoc(doc(db, COLECCION, id), await cerrarCampos(perfil), { merge: true });
    await waitForPendingWrites(db);
    if (estado) estado.textContent = `Perfil ${id} aprobado con rol usuario.`;
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  }
}

function controlesEspera(onAprobar, onRechazar, onProgramar) {
  const caja = document.createElement("div");
  caja.className = "usuarios-espera-acciones";
  const aprobar = document.createElement("button");
  aprobar.type = "button";
  aprobar.textContent = "Aprobar";
  aprobar.addEventListener("click", () => void onAprobar());
  const rechazar = document.createElement("button");
  rechazar.type = "button";
  rechazar.className = "is-no";
  rechazar.textContent = "Rechazar";
  rechazar.addEventListener("click", () => void onRechazar());
  const programar = document.createElement("button");
  programar.type = "button";
  programar.className = "is-cuando";
  programar.textContent = "Aprobación programada";
  const cuando = document.createElement("div");
  cuando.className = "usuarios-espera-programar";
  cuando.hidden = true;
  const input = document.createElement("input");
  input.type = "datetime-local";
  const base = new Date(Date.now() + 3600000);
  base.setMinutes(0, 0, 0);
  input.value = fechaADatetimeLocal(base).slice(0, 16);
  const ok = document.createElement("button");
  ok.type = "button";
  ok.textContent = "Programar";
  ok.addEventListener("click", () => void onProgramar(input.value));
  cuando.append(input, ok);
  programar.addEventListener("click", () => {
    cuando.hidden = !cuando.hidden;
  });
  caja.append(aprobar, rechazar, programar, cuando);
  return caja;
}

function filaEsperaAlerta(snap) {
  const data = snap.data() || {};
  const fila = document.createElement("article");
  fila.className = "is-espera";
  fila.dataset.card = `alerta:${snap.id}`;
  const datos = document.createElement("div");
  datos.className = "usuarios-lista-datos";
  const titulo = document.createElement("strong");
  titulo.textContent = String(data.nombre || data.usuario || data.correo || data.email || snap.id);
  datos.appendChild(titulo);
  const partes = [
    ["Correo", String(data.email || data.correo || "").trim()],
    ["Cédula", String(data.cedula || data.documento || "").trim()],
    ["Teléfono", String(data.telefono || data.celular || "").trim()],
  ];
  for (const [etiqueta, valor] of partes) {
    if (!valor) continue;
    const span = document.createElement("span");
    span.textContent = `${etiqueta}: ${valor}`;
    datos.appendChild(span);
  }
  const nota = document.createElement("span");
  const cuando = millisCampo(data.aprobarEn);
  nota.textContent =
    String(data.estado || "").toLowerCase() === "programada" && cuando
      ? `Aprobación programada · ${textoCuando(cuando)}`
      : "Espera de aprobación";
  datos.appendChild(nota);
  fila.append(
    datos,
    cuentaVigencia(data, true),
    controlesEspera(
      () => aprobarAlerta(snap),
      () => rechazarAlerta(snap),
      (valor) => programarAlerta(snap, valor)
    )
  );
  return fila;
}

function filaEsperaOperador(snap, abierto) {
  const data = abierto || snap.data() || {};
  const fila = document.createElement("article");
  fila.className = "is-espera";
  fila.dataset.card = `op:${snap.id}`;
  const datos = document.createElement("div");
  datos.className = "usuarios-lista-datos";
  const titulo = document.createElement("strong");
  titulo.textContent = nombreCompletoOperario(data).trim() || snap.id;
  datos.appendChild(titulo);
  const nota = document.createElement("span");
  const cuando = millisCampo(data.aprobarEn);
  nota.textContent =
    claveRol(String(data.estado || "")) === "programada" && cuando
      ? `Aprobación programada · ${textoCuando(cuando)}`
      : "Espera de aprobación";
  datos.appendChild(nota);
  fila.append(
    datos,
    cuentaVigencia(data, true),
    controlesEspera(
      () => resolverOperadorEnEspera(snap, "aprobar"),
      () => resolverOperadorEnEspera(snap, "rechazar"),
      (valor) => resolverOperadorEnEspera(snap, "programar", valor)
    )
  );
  return fila;
}

async function fundirSolicitudEnProceso(docs) {
  if (!auth.currentUser) return;
  for (const snap of docs) {
    const data = snap.data() || {};
    if (!alertaEnEspera(data) || solicitudesEnCurso.has(`fundir:${snap.id}`)) continue;
    const buscadas = new Set(clavesSolicitud(data, ""));
    const op = operadoresDocs.find((item) => {
      if (!enEsperaAprobacion(item.data() || {})) return false;
      return clavesSolicitud(item.data() || {}, item.id).some((clave) => buscadas.has(clave));
    });
    if (!op) continue;
    solicitudesEnCurso.add(`fundir:${snap.id}`);
    try {
      const plano = await abrirCampos(op.data() || {});
      await setDoc(doc(db, COLECCION, op.id), await cerrarCampos({ ...plano, ...parcheCardSolicitud(data) }), {
        merge: true,
      });
      await deleteDoc(doc(db, COLECCION_ALERTAS, snap.id));
    } catch (e) {
      console.warn("actualizar card:", e);
    } finally {
      solicitudesEnCurso.delete(`fundir:${snap.id}`);
    }
  }
}

function sincronizarCards(cont, filas) {
  const claves = new Set(filas.map((fila) => fila.dataset.card));
  for (const fila of filas) {
    const previa = cont.querySelector(`[data-card="${CSS.escape(fila.dataset.card)}"]`);
    if (!previa) {
      cont.appendChild(fila);
      continue;
    }
    const nuevos = fila.querySelector(".usuarios-lista-datos");
    const viejos = previa.querySelector(".usuarios-lista-datos");
    const misma =
      Boolean(previa.querySelector(".usuarios-espera-acciones")) ===
      Boolean(fila.querySelector(".usuarios-espera-acciones"));
    if (!misma) {
      previa.replaceWith(fila);
      continue;
    }
    if (nuevos && viejos) viejos.replaceWith(nuevos);
    const imgNueva = fila.querySelector("img");
    const imgVieja = previa.querySelector("img");
    if (imgNueva && imgVieja && imgNueva.src !== imgVieja.src) imgVieja.src = imgNueva.src;
    previa.className = fila.className;
    copiarVigencia(previa, fila);
  }
  for (const hijo of [...cont.children]) {
    if (!hijo.dataset.card || !claves.has(hijo.dataset.card)) hijo.remove();
  }
  let anterior = null;
  for (const fila of filas) {
    const nodo = cont.querySelector(`[data-card="${CSS.escape(fila.dataset.card)}"]`);
    if (!nodo) continue;
    if (anterior) anterior.after(nodo);
    else cont.prepend(nodo);
    anterior = nodo;
  }
}

async function filasEnEspera() {
  const alertas = solicitudesVisibles(alertasDocs).filter((d) => alertaEnEspera(d.data() || {}));
  const operadores = operadoresDocs.filter((d) => enEsperaAprobacion(d.data() || {}));
  const filasOp = await Promise.all(
    operadores.map(async (d) => filaEsperaOperador(d, await abrirCampos(d.data() || {})))
  );
  return [...alertas.map(filaEsperaAlerta), ...filasOp];
}

async function ejecutarAprobacionesProgramadas() {
  if (!auth.currentUser) return;
  const ahora = Date.now();
  for (const snap of alertasDocs) {
    const data = snap.data() || {};
    if (String(data.estado || "").toLowerCase() !== "programada") continue;
    const cuando = millisCampo(data.aprobarEn);
    if (cuando && cuando <= ahora) await aprobarAlerta(snap);
  }
  for (const snap of operadoresDocs) {
    const data = snap.data() || {};
    if (claveRol(String(data.estado || "")) !== "programada") continue;
    const cuando = millisCampo(data.aprobarEn);
    if (cuando && cuando <= ahora) await resolverOperadorEnEspera(snap, "aprobar");
  }
}

function docsRolUsuario() {
  return operadoresDocs.filter((d) => esRolUsuario(d.data()) && !enEsperaAprobacion(d.data()));
}

function pintarListaUsuariosRol() {
  const cont = $("usuarios-lista-rol");
  if (!cont) return;
  const ticket = ++listaUsuariosTicket;
  if (pestanaUsuarios !== "usuarios") {
    cont.replaceChildren();
    return;
  }
  const lista = docsRolUsuario().slice().sort((a, b) =>
    etiquetaOperador(a.data(), a.id).localeCompare(etiquetaOperador(b.data(), b.id), "es", {
      sensitivity: "base",
    })
  );
  void Promise.all([
    filasEnEspera(),
    Promise.all(lista.map(async (d) => filaUsuarioRol(d, await abrirCampos(d.data() || {})))),
  ]).then(([esperas, filas]) => {
    if (ticket !== listaUsuariosTicket || pestanaUsuarios !== "usuarios") return;
    const todas = [...esperas, ...filas];
    if (!todas.length) {
      cont.replaceChildren();
      const p = document.createElement("p");
      p.className = "usuarios-lista-vacia";
      p.textContent = "No hay perfiles con rol usuario.";
      cont.appendChild(p);
      return;
    }
    sincronizarCards(cont, todas);
  });
}

function textoCampoPerfil(data, claves) {
  const d = data || {};
  for (const clave of claves) {
    const valor = String(d[clave] ?? "").trim();
    if (valor) return valor;
  }
  return "";
}

function filaUsuarioRol(d, data) {
  const fila = document.createElement("article");
  fila.dataset.card = `op:${d.id}`;
  if (perfilEstaBloqueado(data)) fila.classList.add("is-bloqueada");
  const img = document.createElement("img");
  const nombre = nombreCompletoOperario(data).trim() || d.id;
  ponerFotoPerfil(img, data, d.id, nombre);

  const datos = document.createElement("div");
  datos.className = "usuarios-lista-datos";
  const titulo = document.createElement("strong");
  titulo.textContent = nombre;
  datos.appendChild(titulo);

  const partes = [
    ["ID", d.id],
    ["Cédula", textoCampoPerfil(data, ["cedula", "documento", "dni"])],
    ["Correo", textoCampoPerfil(data, ["email", "correo"])],
    ["Teléfono", textoCampoPerfil(data, ["telefono", "celular"])],
    ["Tarjeta", leerNumeroTarjeta(data)],
    ["Estado", perfilEstaBloqueado(data) ? "Bloqueado" : ""],
  ];
  for (const [etiqueta, valor] of partes) {
    if (!valor) continue;
    const span = document.createElement("span");
    span.textContent = `${etiqueta}: ${valor}`;
    datos.appendChild(span);
  }

  const rest = cuentaVigencia(data, false);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "usuarios-lista-opciones";
  btn.textContent = "Opciones";
  btn.addEventListener("click", () => abrirOpcionesUsuario(d.id));
  fila.append(img, datos, rest, btn);
  return fila;
}

function aplicarPestana(nombre) {
  pestanaUsuarios = nombre === "usuarios" ? "usuarios" : "general";
  const enUsuarios = pestanaUsuarios === "usuarios";
  const gen = $("usuarios-tab-operarios");
  const usu = $("usuarios-tab-usuarios");
  if (gen) {
    gen.classList.toggle("is-on", !enUsuarios);
    gen.setAttribute("aria-selected", enUsuarios ? "false" : "true");
  }
  if (usu) {
    usu.classList.toggle("is-on", enUsuarios);
    usu.setAttribute("aria-selected", enUsuarios ? "true" : "false");
  }
  const vig = $("usuarios-vigencia");
  const lista = $("usuarios-lista-rol");
  const barra = document.querySelector(".operadores-barra");
  if (vig) vig.hidden = !enUsuarios;
  if (lista) lista.hidden = !enUsuarios;
  if (barra) barra.hidden = enUsuarios;
  aplicarVistaGeneral();
  pintarListaUsuariosRol();
  llenarSelect(operadoresDocs);
  actualizarBotonOpcionesGeneral();
}

async function cargarVigenciaEnFormulario() {
  try {
    const snap = await getDoc(doc(db, COLECCION_CONFIGURACION, DOC_VIGENCIA_USUARIOS));
    if (snap.exists()) {
      const d = snap.data() || {};
      const unidad = ["minutos", "horas", "dias", "meses", "anos"].includes(d.unidad)
        ? d.unidad
        : "horas";
      vigenciaCache = {
        cantidad: Math.max(1, Number(d.cantidad) || 24),
        unidad,
      };
    }
  } catch (e) {
    console.warn("vigencia:", e);
  }
}

function idCampoOpciones(clave) {
  return `uop-${encodeURIComponent(clave)}`;
}

function clavesEditablesPerfil(data) {
  const base = Object.keys(perfilBaseOperario());
  const extra = Object.keys(data || {});
  const vistas = new Set();
  const claves = [];
  for (const clave of [...base, ...extra]) {
    if (vistas.has(clave) || campoOcultoUi(clave) || esCampoRol(clave)) continue;
    if (clave === "vigenteHasta") continue;
    vistas.add(clave);
    claves.push(clave);
  }
  return claves;
}

function adjuntarVistaFoto(contenedor, control, clave) {
  if (!esProbableCampoUrlFotoNombre(clave) || !(control instanceof HTMLInputElement)) return;
  const img = document.createElement("img");
  img.className = "usuarios-campo-foto";
  img.alt = "";
  const pintar = () => {
    const url = String(control.value || "").trim();
    const visible = /^(https?:|data:image\/|blob:)/i.test(url);
    img.hidden = !visible;
    img.referrerPolicy = "no-referrer";
    if (visible) img.src = /^data:image\//i.test(url) ? url.replace(/\s+/g, "") : url;
  };
  control.addEventListener("input", pintar);
  pintar();
  contenedor.appendChild(img);
}

function controlOpcionesPara(clave, valor) {
  let control;
  if (typeof valor === "boolean") {
    control = document.createElement("select");
    control.dataset.tipo = "boolean";
    for (const [v, texto] of [
      ["true", "true"],
      ["false", "false"],
    ]) {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = texto;
      control.appendChild(o);
    }
    control.value = valor ? "true" : "false";
  } else if (typeof valor === "number") {
    control = document.createElement("input");
    control.type = "number";
    control.step = "any";
    control.dataset.tipo = "number";
    control.value = Number.isFinite(valor) ? String(valor) : "";
  } else if (esTimestampFirestore(valor)) {
    control = document.createElement("input");
    control.type = "datetime-local";
    control.step = "1";
    control.dataset.tipo = "firestore-timestamp";
    const ms = timestampAMillis(valor);
    const fecha = new Date(ms);
    if (!Number.isNaN(fecha.getTime())) control.value = fechaADatetimeLocal(fecha);
  } else if (valor != null && typeof valor === "object") {
    control = document.createElement("textarea");
    control.dataset.tipo = "json";
    control.value = safeStringify(valor);
  } else {
    control = document.createElement("input");
    control.dataset.tipo = valor === null ? "null" : "string";
    control.value = valor == null ? "" : String(valor);
    if (esClaveSensible(clave)) {
      control.type = "password";
      control.autocomplete = "new-password";
    } else {
      control.type = "text";
    }
  }
  control.id = idCampoOpciones(clave);
  control.dataset.clave = clave;
  return control;
}

function pintarCamposOpciones(data) {
  const cont = $("usuarios-opciones-campos");
  if (!cont) return;
  cont.replaceChildren();
  const grupos = { identidad: [], lugar: [], acceso: [], sistema: [], otros: [] };
  for (const clave of clavesEditablesPerfil(data)) {
    const sec = grupos[seccionParaClave(clave)] ? seccionParaClave(clave) : "otros";
    grupos[sec].push(clave);
  }
  const titulos = [
    ["identidad", "Identidad y contacto"],
    ["lugar", "Lugar"],
    ["acceso", "Acceso"],
    ["sistema", "Sistema"],
    ["otros", "Otros datos"],
  ];
  for (const [id, titulo] of titulos) {
    if (!grupos[id].length) continue;
    const sec = document.createElement("section");
    sec.className = "usuarios-opciones-sec";
    sec.dataset.sec = id;
    const h = document.createElement("h4");
    h.textContent = titulo;
    const grid = document.createElement("div");
    grid.className = "usuarios-opciones-grid";
    for (const clave of grupos[id]) {
      const label = document.createElement("label");
      const control = controlOpcionesPara(clave, data?.[clave]);
      if (control.tagName === "TEXTAREA") label.classList.add("es-ancho");
      label.append(document.createTextNode(etiquetaCampoOperario(clave)), control);
      adjuntarVistaFoto(label, control, clave);
      grid.appendChild(label);
    }
    sec.append(h, grid);
    cont.appendChild(sec);
  }
}

function llenarSelectPerfilesOpciones(idPreferido) {
  const sel = $("usuarios-opciones-perfil");
  if (!sel) return;
  sel.replaceChildren();
  const lista = docsRolUsuario().slice().sort((a, b) =>
    etiquetaOperador(a.data(), a.id).localeCompare(etiquetaOperador(b.data(), b.id), "es", {
      sensitivity: "base",
    })
  );
  if (!lista.length) {
    const o = document.createElement("option");
    o.value = "";
    o.textContent = "No hay perfiles con rol usuario";
    sel.appendChild(o);
    sel.disabled = true;
    return;
  }
  sel.disabled = false;
  for (const d of lista) {
    const o = document.createElement("option");
    o.value = d.id;
    o.textContent = etiquetaOperador(d.data(), d.id);
    sel.appendChild(o);
  }
  if (idPreferido && lista.some((d) => d.id === idPreferido)) sel.value = idPreferido;
}

async function cargarPerfilEnOpciones(id) {
  const snap = operadoresDocs.find((d) => d.id === id);
  const data = await abrirCampos(snap?.data() || {});
  const rol = $("usuarios-opciones-rol");
  if (rol) aplicarOpcionesRol(rol, leerRolOperador(data) || "usuario");
  const nombre = nombreCompletoOperario(data).trim() || id || "Sin perfil";
  const fotoEl = $("usuarios-opciones-foto");
  if (fotoEl instanceof HTMLImageElement) ponerFotoPerfil(fotoEl, data, id, nombre);
  const nomEl = $("usuarios-opciones-nombre");
  if (nomEl) nomEl.textContent = nombre;
  const resumen = $("usuarios-opciones-resumen");
  if (resumen) {
    const bloqueado = perfilEstaBloqueado(data);
    resumen.classList.toggle("is-bloqueado", bloqueado);
    const cuenta = document.createElement("span");
    marcarVigencia(cuenta, millisCampo(data.vigenteHasta));
    resumen.replaceChildren(
      document.createTextNode(`${[id, bloqueado ? "Bloqueado" : "Activo"].filter(Boolean).join(" · ")} · `),
      cuenta
    );
  }
  const btnBloquear = $("usuarios-opciones-bloquear");
  if (btnBloquear) btnBloquear.textContent = perfilEstaBloqueado(data) ? "Desbloquear" : "Bloquear";
  const cantidad = $("usuarios-opciones-cantidad");
  const unidad = $("usuarios-opciones-unidad");
  if (cantidad) cantidad.value = String(vigenciaCache.cantidad);
  if (unidad) unidad.value = vigenciaCache.unidad;
  pintarCamposOpciones(data);
  const estado = $("usuarios-opciones-estado");
  if (estado) estado.textContent = snap ? "" : "Ese perfil ya no está en el listado.";
}

function abrirOpcionesUsuario(id) {
  const dlg = $("usuarios-opciones");
  if (!(dlg instanceof HTMLDialogElement)) return;
  llenarSelectPerfilesOpciones(id);
  const elegido = $("usuarios-opciones-perfil")?.value || "";
  void cargarPerfilEnOpciones(elegido);
  if (!dlg.open) dlg.showModal();
}

function cerrarOpcionesUsuario() {
  const dlg = $("usuarios-opciones");
  if (dlg instanceof HTMLDialogElement && dlg.open) dlg.close();
}

function valorControlOpciones(el, original) {
  const tipo = el.dataset.tipo;
  const raw = String(el.value ?? "");
  if (tipo === "null") return raw.trim() ? raw : null;
  if (tipo === "boolean") return raw === "true";
  if (tipo === "number") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : original;
  }
  if (tipo === "firestore-timestamp") {
    const ts = datetimeLocalATimestamp(raw);
    return ts != null ? ts : original;
  }
  if (tipo === "json") {
    try {
      return JSON.parse(raw || "null");
    } catch {
      return original;
    }
  }
  return raw;
}

function agregarCampoOpciones() {
  const clave = String($("usuarios-opciones-clave")?.value || "").trim();
  const valor = String($("usuarios-opciones-valor")?.value || "");
  const estado = $("usuarios-opciones-estado");
  if (!clave || /[./[\]]/.test(clave) || clave.startsWith("__")) {
    if (estado) estado.textContent = "El nombre del campo no puede ir vacío ni llevar puntos.";
    return;
  }
  if (campoOcultoUi(clave) || esCampoRol(clave) || clave === "vigenteHasta") {
    if (estado) estado.textContent = "Ese dato se ajusta con el rol o con la vigencia.";
    return;
  }
  const ya = document.getElementById(idCampoOpciones(clave));
  if (ya) {
    ya.value = valor;
    if (estado) estado.textContent = `El campo ${clave} ya estaba. Se actualizó su valor.`;
  } else {
    const cont = $("usuarios-opciones-campos");
    let sec = cont?.querySelector(".usuarios-opciones-sec[data-sec='otros']");
    if (!sec && cont) {
      sec = document.createElement("section");
      sec.className = "usuarios-opciones-sec";
      sec.dataset.sec = "otros";
      const h = document.createElement("h4");
      h.textContent = "Otros datos";
      const grid = document.createElement("div");
      grid.className = "usuarios-opciones-grid";
      sec.append(h, grid);
      cont.appendChild(sec);
    }
    const label = document.createElement("label");
    const control = controlOpcionesPara(clave, valor);
    label.append(document.createTextNode(etiquetaCampoOperario(clave)), control);
    sec?.querySelector(".usuarios-opciones-grid")?.appendChild(label);
    if (estado) estado.textContent = `Campo ${clave} listo para guardar.`;
  }
  const inpClave = $("usuarios-opciones-clave");
  const inpValor = $("usuarios-opciones-valor");
  if (inpClave) inpClave.value = "";
  if (inpValor) inpValor.value = "";
}

async function guardarOpcionesUsuario() {
  const estado = $("usuarios-opciones-estado");
  try {
    if (!requiereSesionParaEscribir()) return;
    const id = String($("usuarios-opciones-perfil")?.value || "").trim();
    const snap = operadoresDocs.find((d) => d.id === id);
    if (!snap) throw new Error("Elige un perfil de la pestaña Usuarios.");
    const original = snap.data() || {};
    const data = { ...original };
    const controles = $("usuarios-opciones-campos")?.querySelectorAll("[data-clave]") || [];
    for (const el of controles) {
      const clave = el.dataset.clave;
      if (!clave) continue;
      data[clave] = valorControlOpciones(el, original[clave]);
    }
    const rol = String($("usuarios-opciones-rol")?.value || "").trim();
    if (!rol) throw new Error("Elige un rol.");
    Object.assign(data, parcheRolDocumento(data, rol));
    const aplicarVig = $("usuarios-opciones-aplicar-vig")?.checked === true;
    if (aplicarVig && esRolUsuario(data)) {
      const cantidad = Math.max(1, Number($("usuarios-opciones-cantidad")?.value) || 1);
      const unidad = $("usuarios-opciones-unidad")?.value || "horas";
      vigenciaCache = { cantidad, unidad };
      data.vigenteHasta = Timestamp.fromMillis(Date.now() + msVigencia(cantidad, unidad));
      await setDoc(
        doc(db, COLECCION_CONFIGURACION, DOC_VIGENCIA_USUARIOS),
        { cantidad, unidad, actualizadoEn: Timestamp.now() },
        { merge: true }
      );
    }
    await setDoc(doc(db, COLECCION, id), await cerrarCampos(data), { merge: true });
    await waitForPendingWrites(db);
    anunciarRolOperador(id, leerRolOperador(data));
    await reflejarRolEnTarjeta(id, data);
    const aviso = $("usuarios-vigencia-estado");
    const msg = esRolUsuario(data)
      ? `Perfil ${id} guardado${aplicarVig ? ` · vigencia ${vigenciaCache.cantidad} ${etiquetaUnidadVigencia(vigenciaCache.unidad)}` : ""}.`
      : `Perfil ${id} guardado con rol ${leerRolOperador(data)}. Ya no está en esta pestaña.`;
    if (aviso) aviso.textContent = msg;
    cerrarOpcionesUsuario();
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  }
}

function actualizarBotonOpcionesGeneral() {
  const btn = $("usuarios-opciones-general");
  if (!btn) return;
  const actual = idSeleccionado ? operadoresDocs.find((d) => d.id === idSeleccionado) : null;
  btn.hidden = !(pestanaUsuarios === "general" && vistaGeneral === "individual" && actual && esRolUsuario(actual.data()));
}

function pasaFiltroGeneral(data, id) {
  const rol = claveRol(leerRolOperador(data));
  if (filtroGeneral.rol && rol !== filtroGeneral.rol) return false;
  const espera = enEsperaAprobacion(data);
  const bloqueado = perfilEstaBloqueado(data);
  if (filtroGeneral.estado === "bloqueado" && !bloqueado) return false;
  if (filtroGeneral.estado === "espera" && !espera) return false;
  if (filtroGeneral.estado === "activo" && (bloqueado || espera)) return false;
  const tarjeta = leerNumeroTarjeta(data);
  if (filtroGeneral.tarjeta === "con" && !tarjeta) return false;
  if (filtroGeneral.tarjeta === "sin" && tarjeta) return false;
  const q = textoNormBusqueda(
    vistaGeneral === "listado" ? $("usuarios-operario-busqueda")?.value || "" : ""
  );
  if (!q) return true;
  const texto = textoNormBusqueda(
    [etiquetaOperador(data, id), id, data?.email, data?.correo, data?.usuario].filter(Boolean).join(" ")
  );
  return texto.includes(q);
}

function marcarBotonFiltro() {
  const btn = $("usuarios-filtro-abrir");
  if (!btn) return;
  const n =
    [filtroGeneral.rol, filtroGeneral.estado, filtroGeneral.tarjeta].filter(Boolean).length +
    (filtroGeneral.orden !== "nombre" ? 1 : 0);
  btn.textContent = n ? `Filtro (${n})` : "Filtro";
}

function refrescarOpcionesFiltroRol() {
  const sel = $("usuarios-filtro-rol");
  if (!sel) return;
  const actual = filtroGeneral.rol;
  const roles = new Map();
  for (const d of operadoresDocs) {
    const rol = String(leerRolOperador(d.data()) || "").trim();
    const clave = claveRol(rol);
    if (clave && !roles.has(clave)) roles.set(clave, rol);
  }
  sel.replaceChildren();
  const todos = document.createElement("option");
  todos.value = "";
  todos.textContent = "Todos los roles";
  sel.appendChild(todos);
  for (const [clave, etiqueta] of [...roles.entries()].sort((a, b) =>
    a[1].localeCompare(b[1], "es", { sensitivity: "base" })
  )) {
    const o = document.createElement("option");
    o.value = clave;
    o.textContent = etiqueta;
    sel.appendChild(o);
  }
  sel.value = roles.has(actual) ? actual : "";
  if (!roles.has(actual)) filtroGeneral.rol = "";
  marcarBotonFiltro();
}

function filaGeneral(d, data) {
  const fila = document.createElement("article");
  fila.dataset.card = `gen:${d.id}`;
  if (perfilEstaBloqueado(data)) fila.classList.add("is-bloqueada");
  if (enEsperaAprobacion(data)) fila.classList.add("is-espera");
  const img = document.createElement("img");
  const nombre = nombreCompletoOperario(data).trim() || d.id;
  ponerFotoPerfil(img, data, d.id, nombre);
  const datos = document.createElement("div");
  datos.className = "usuarios-lista-datos";
  const titulo = document.createElement("strong");
  titulo.textContent = nombre;
  datos.appendChild(titulo);
  const partes = [
    ["ID", d.id],
    ["Rol", leerRolOperador(data) || "Sin rol"],
    ["Cédula", textoCampoPerfil(data, ["cedula", "documento", "dni"])],
    ["Correo", textoCampoPerfil(data, ["email", "correo"])],
    ["Teléfono", textoCampoPerfil(data, ["telefono", "celular"])],
    ["Tarjeta", leerNumeroTarjeta(data)],
    ["Estado", perfilEstaBloqueado(data) ? "Bloqueado" : enEsperaAprobacion(data) ? "En espera" : ""],
  ];
  for (const [etiqueta, valor] of partes) {
    if (!valor) continue;
    const span = document.createElement("span");
    span.textContent = `${etiqueta}: ${valor}`;
    datos.appendChild(span);
  }
  const abrir = () => abrirFichaDesdeListado(d.id);
  fila.addEventListener("click", abrir);
  const nodos = [img, datos];
  if (millisCampo(data.vigenteHasta) || esRolUsuario(data)) nodos.push(cuentaVigencia(data, esRolUsuario(data)));
  fila.append(...nodos);
  return fila;
}

function pintarListaGeneral() {
  const cont = $("usuarios-lista-general");
  if (!cont || pestanaUsuarios !== "general" || vistaGeneral !== "listado") return;
  const ticket = ++listaGeneralTicket;
  const lista = operadoresDocs.filter((d) => pasaFiltroGeneral(d.data() || {}, d.id));
  const orden = filtroGeneral.orden;
  lista.sort((a, b) => {
    const da = a.data() || {};
    const db = b.data() || {};
    const ka =
      orden === "id"
        ? a.id
        : orden === "rol"
          ? leerRolOperador(da) || ""
          : nombreCompletoOperario(da).trim() || a.id;
    const kb =
      orden === "id"
        ? b.id
        : orden === "rol"
          ? leerRolOperador(db) || ""
          : nombreCompletoOperario(db).trim() || b.id;
    return ka.localeCompare(kb, "es", { sensitivity: "base" });
  });
  if (!lista.length) {
    cont.replaceChildren();
    const p = document.createElement("p");
    p.className = "usuarios-lista-vacia";
    p.textContent = "Ningún operario coincide con el filtro.";
    cont.appendChild(p);
    return;
  }
  void Promise.all(lista.map(async (d) => filaGeneral(d, await abrirCampos(d.data() || {})))).then((filas) => {
    if (ticket !== listaGeneralTicket || pestanaUsuarios !== "general" || vistaGeneral !== "listado") return;
    sincronizarCards(cont, filas);
  });
}

function aplicarVistaGeneral() {
  const enUsuarios = pestanaUsuarios === "usuarios";
  const listado = !enUsuarios && vistaGeneral === "listado";
  const ficha = document.querySelector(".usuarios-layout");
  const lista = $("usuarios-lista-general");
  const btn = $("usuarios-vista-lista");
  const inp = $("usuarios-operario-busqueda");
  if (ficha) ficha.hidden = enUsuarios || listado;
  if (lista) lista.hidden = !listado;
  if (btn) {
    btn.textContent = listado ? "Individual" : "Listado";
    btn.setAttribute("aria-pressed", listado ? "true" : "false");
  }
  if (inp && !enUsuarios) {
    inp.placeholder = listado ? "Filtrar nombre, rol, tarjeta o ID…" : "Nombre, rol, tarjeta o ID…";
  }
  if (!listado) {
    const panel = $("usuarios-filtro-panel");
    if (panel) panel.hidden = true;
    $("usuarios-filtro-abrir")?.setAttribute("aria-expanded", "false");
  }
  actualizarBotonOpcionesGeneral();
  if (listado) pintarListaGeneral();
}

function abrirFichaDesdeListado(id) {
  vistaGeneral = "individual";
  aplicarVistaGeneral();
  commitSeleccionOperarioUsuario(id);
  sincronizarTextoBusquedaUsuario(true);
}

function leerFiltrosDesdePanel() {
  filtroGeneral = {
    rol: String($("usuarios-filtro-rol")?.value || ""),
    estado: String($("usuarios-filtro-estado")?.value || ""),
    tarjeta: String($("usuarios-filtro-tarjeta")?.value || ""),
    orden: String($("usuarios-filtro-orden")?.value || "nombre"),
  };
  marcarBotonFiltro();
  if ($("usuarios-operario-busqueda") === document.activeElement && vistaGeneral !== "listado") {
    pintarSugerenciasUsuario(filtrosOpcionesUsuario($("usuarios-operario-busqueda").value));
  }
  pintarListaGeneral();
}

async function bloquearPerfilOpciones() {
  const estado = $("usuarios-opciones-estado");
  try {
    if (!requiereSesionParaEscribir()) return;
    const id = String($("usuarios-opciones-perfil")?.value || "").trim();
    const snap = operadoresDocs.find((d) => d.id === id);
    if (!snap) throw new Error("Elige un perfil.");
    const data = snap.data() || {};
    const bloqueado = perfilEstaBloqueado(data);
    const ok = confirm(
      bloqueado
        ? `¿Desbloquear el perfil ${id}? Podrá entrar de nuevo.`
        : `¿Bloquear el perfil ${id}? No podrá entrar ni usar la tarjeta.`
    );
    if (!ok) return;
    await setDoc(
      doc(db, COLECCION, id),
      {
        estado: bloqueado ? "activo" : "bloqueado",
        tarjetaBloqueada: !bloqueado,
      },
      { merge: true }
    );
    await waitForPendingWrites(db);
    const aviso = $("usuarios-vigencia-estado");
    if (aviso) aviso.textContent = bloqueado ? `Perfil ${id} desbloqueado.` : `Perfil ${id} bloqueado.`;
    cerrarOpcionesUsuario();
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  }
}

async function borrarPerfilOpciones() {
  const estado = $("usuarios-opciones-estado");
  try {
    if (!requiereSesionParaEscribir()) return;
    const id = String($("usuarios-opciones-perfil")?.value || "").trim();
    const snap = operadoresDocs.find((d) => d.id === id);
    if (!snap) throw new Error("Elige un perfil.");
    const ok = confirm(`¿Borrar el perfil ${id} y sus registros ligados (tarjeta, transporte y foto)?`);
    if (!ok) return;
    await eliminarPerfilCompleto(id, snap.data() || {});
    const aviso = $("usuarios-vigencia-estado");
    if (aviso) aviso.textContent = `Perfil ${id} eliminado.`;
    cerrarOpcionesUsuario();
  } catch (e) {
    console.error(e);
    if (estado) estado.textContent = e?.message || String(e);
  }
}

async function cerrarAlertasDelOperario(id, data) {
  const correo = String(data?.email || data?.correo || "")
    .trim()
    .toLowerCase();
  const nombre = [data?.nombre, data?.apellido].filter(Boolean).join(" ").trim().toLowerCase();
  let snap;
  try {
    snap = await getDocs(
      query(collection(db, COLECCION_ALERTAS), where("tipo", "==", "acceso_desconocido"))
    );
  } catch (e) {
    console.warn("alertas del operario:", e);
    return;
  }
  const tareas = [];
  snap.forEach((alerta) => {
    const a = alerta.data() || {};
    const estado = String(a.estado || "").trim().toLowerCase();
    if (estado === "rechazada" || estado === "rechazado" || estado === "denegada" || estado === "denegado") {
      return;
    }
    const aCorreo = String(a.correo || "")
      .trim()
      .toLowerCase();
    const aNombre = String(a.nombre || "")
      .trim()
      .toLowerCase();
    const texto = String(a.mensaje || "").toLowerCase();
    const coincide =
      (correo && aCorreo === correo) ||
      (nombre && aNombre === nombre) ||
      (id && texto.includes(String(id).toLowerCase()));
    if (!coincide) return;
    tareas.push(updateDoc(alerta.ref, selloAlertaRevisada({ estado: "rechazada" })));
  });
  await Promise.all(tareas);
}

async function eliminarPerfilCompleto(id, data) {
  operariosDescartados.add(id);
  const num = leerNumeroTarjeta(data);
  await cerrarAlertasDelOperario(id, data);
  const tareas = [deleteDoc(doc(db, COLECCION, id))];
  if (num) tareas.push(deleteDoc(doc(db, "tarjetas", num)).catch(() => {}));
  try {
    const snap = await getDocs(query(collection(db, "tarjetas"), where("operadorId", "==", id)));
    snap.forEach((t) => tareas.push(deleteDoc(t.ref).catch(() => {})));
  } catch (e) {
    console.warn("tarjetas:", e);
  }
  tareas.push(deleteDoc(doc(db, "transporte_activos", id)).catch(() => {}));
  try {
    const lista = await listAll(storageRef(storage, `operators/${id}`));
    await Promise.all(lista.items.map((r) => deleteObject(r).catch(() => {})));
  } catch (e) {
    console.warn("storage:", e);
  }
  await Promise.all(tareas);
  if (idSeleccionado === id) {
    idSeleccionado = null;
    establecerBorradorNuevoOperarioUi(false);
    await limpiarSeleccionOperarioUsuario();
  }
}

async function depurarUsuariosVencidos(docs) {
  const ahora = Date.now();
  for (const d of docs) {
    const data = d.data() || {};
    if (!esRolUsuario(data)) continue;
    const hasta = millisCampo(data.vigenteHasta);
    if (!hasta || hasta > ahora) continue;
    if (perfilesEnBorrado.has(d.id)) continue;
    perfilesEnBorrado.add(d.id);
    try {
      await eliminarPerfilCompleto(d.id, data);
    } catch (e) {
      console.error("vigencia vencida:", e);
    } finally {
      perfilesEnBorrado.delete(d.id);
    }
  }
}

/**
 * El desplegable principal (primer `rol` / `role` / `tipoRol`) es el que se guarda.
 * Ese valor se copia a `rol` y al resto de alias de texto, para que sesión y tarjetas
 * no sigan leyendo un `Rol` o `perfil` viejo.
 */
function unificarRolEnDatos(data, anterior) {
  const out = data && typeof data === "object" ? { ...data } : {};
  const claves = Object.keys(out).filter((k) => esCampoRol(k));
  if (!claves.length) return out;
  const valor = String(out[claves[0]] ?? "").trim();
  return { ...out, ...parcheRolDocumento({ ...(anterior || {}), ...out }, valor) };
}

function mostrarError(msg) {
  const el = $("usuarios-error");
  if (!el) return;
  if (msg) {
    el.style.display = "block";
    el.textContent = msg;
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

function leerNumeroTarjeta(d) {
  if (!d || typeof d !== "object") return "";
  const v = d.numeroTarjeta ?? d.NumeroTarjeta ?? d.uidTarjeta ?? d.uidNfc;
  return String(v ?? "")
    .replace(/[^0-9A-Fa-f]/g, "")
    .toUpperCase();
}

function etiquetaOperador(data, id) {
  const d = data || {};
  const nom = nombreCompletoOperario(d).trim();
  const base = nom || id;
  const rol = leerRolOperador(d);
  const tarjeta = leerNumeroTarjeta(d);
  return [base, rol, tarjeta].filter(Boolean).join(" · ");
}

/**
 * Arma el texto visible desde `nombre` / `nombres` + `apellido` / `apellidos`.
 * No usa el campo `nombreCompleto` del documento si con nombre+apellido hay algo que mostrar.
 * Si falta una parte en la raíz, la busca en objetos anidados típicos (perfil, usuario, …).
 * @param {Record<string, unknown>} o
 */
function armarNombreDesdeNombreYApellido(o) {
  if (!o || typeof o !== "object") return "";

  const pickN = (x) =>
    String(
      /** @type {Record<string, unknown>} */ (x)?.nombre ??
        /** @type {Record<string, unknown>} */ (x)?.Nombre ??
        /** @type {Record<string, unknown>} */ (x)?.nombres ??
        ""
    ).trim();
  const pickA = (x) =>
    String(
      /** @type {Record<string, unknown>} */ (x)?.apellido ??
        /** @type {Record<string, unknown>} */ (x)?.Apellido ??
        /** @type {Record<string, unknown>} */ (x)?.apellidos ??
        ""
    ).trim();

  let n = pickN(o);
  let a = pickA(o);

  if (!n || !a) {
    for (const key of [
      "perfil",
      "usuario",
      "personal",
      "operario",
      "datos",
      "contacto",
      "operator",
    ]) {
      const sub = o[key];
      if (!sub || typeof sub !== "object" || Array.isArray(sub)) continue;
      const sn = /** @type {Record<string, unknown>} */ (sub);
      if (!n) n = pickN(sn);
      if (!a) a = pickA(sn);
      if (n && a) break;
    }
  }

  if (n && a) return `${n} ${a}`.replace(/\s+/g, " ").trim();
  if (n || a) return (n || a).trim();
  return "";
}

/**
 * Nombre completo unificado en toda la pantalla de operarios.
 * Prioridad: armado desde nombre + apellido; si no hay datos, respaldo `nombreCompleto` / otros.
 * @param {Record<string, unknown>} data
 */
function nombreCompletoOperario(data) {
  const d = data || {};

  const armado = armarNombreDesdeNombreYApellido(d);
  if (armado) return armado;

  /** @param {Record<string, unknown>} o */
  const fallbackPlano = (o) => {
    const explicito = String(
      o.nombreCompleto ??
        o.NombreCompleto ??
        o.fullName ??
        o.FullName ??
        ""
    ).trim();
    if (explicito) return explicito;

    const partes = [
      o.primerNombre,
      o.segundoNombre,
      o.nombres,
      o.primerApellido,
      o.segundoApellido,
    ]
      .map((x) => String(x ?? "").trim())
      .filter(Boolean);
    if (partes.length) {
      return partes.join(" ").replace(/\s+/g, " ").trim();
    }

    return String(
      o.name ?? o.displayName ?? o.email ?? ""
    ).trim();
  };

  let s = fallbackPlano(d);
  if (s) return s;

  for (const key of [
    "perfil",
    "usuario",
    "personal",
    "operario",
    "datos",
    "contacto",
    "operator",
  ]) {
    const sub = d[key];
    if (sub && typeof sub === "object" && !Array.isArray(sub)) {
      const arm = armarNombreDesdeNombreYApellido(
        /** @type {Record<string, unknown>} */ (sub)
      );
      if (arm) return arm;
      s = fallbackPlano(/** @type {Record<string, unknown>} */ (sub));
      if (s) return s;
    }
  }
  return "";
}

function safeStringify(obj) {
  try {
    return JSON.stringify(obj ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

/** Firestore Timestamp instancia u objeto plano { seconds, nanoseconds }. */
function esTimestampFirestore(v) {
  if (v == null || typeof v !== "object") return false;
  if (typeof v.toMillis === "function") return true;
  const o = /** @type {Record<string, unknown>} */ (v);
  if (typeof o.seconds === "number" && Number.isFinite(o.seconds)) return true;
  if (typeof o._seconds === "number" && Number.isFinite(o._seconds)) return true;
  return false;
}

/** Milisegundos desde un Timestamp de Firestore u objeto { seconds, nanoseconds }. */
function timestampAMillis(v) {
  if (v == null || typeof v !== "object") return NaN;
  if (typeof v.toMillis === "function") return v.toMillis();
  const o = /** @type {Record<string, unknown>} */ (v);
  const s = Number(o.seconds ?? o._seconds ?? 0);
  const n = Number(o.nanoseconds ?? o._nanoseconds ?? 0);
  return s * 1000 + Math.floor(n / 1e6);
}

/** Valor para `<input type="datetime-local">` (hora local). */
function fechaADatetimeLocal(d) {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  const s = String(d.getSeconds()).padStart(2, "0");
  return `${y}-${mo}-${day}T${h}:${mi}:${s}`;
}

/** @param {string} raw valor del datetime-local */
function datetimeLocalATimestamp(raw) {
  const t = String(raw ?? "").trim();
  if (!t) return null;
  const ms = new Date(t).getTime();
  if (Number.isNaN(ms)) return null;
  return Timestamp.fromMillis(ms);
}

function normalizarNombreCampo(clave) {
  return String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
}

function esClaveCampoNombre(clave) {
  return normalizarNombreCampo(clave) === "nombre";
}

function formatearTimestampUi(v) {
  const ms = timestampAMillis(v);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "(fecha inválida)";
  return d.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** Sustituye Timestamps por texto legible para la tabla Resumen (anida recursivo). */
function serializarObjetoConFechasParaKV(val) {
  if (val == null) return val;
  if (esTimestampFirestore(val)) return formatearTimestampUi(val);
  if (Array.isArray(val)) return val.map(serializarObjetoConFechasParaKV);
  if (typeof val === "object") {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializarObjetoConFechasParaKV(v);
    }
    return out;
  }
  return val;
}

function revocarFotoCardBlobUrl() {
  if (fotoCardBlobUrl) {
    URL.revokeObjectURL(fotoCardBlobUrl);
    fotoCardBlobUrl = null;
  }
}

/** Normaliza nombre de campo para reconocer variantes (FotoUrl, foto_URL, etc.). */
function nombreCampoNormalizado(clave) {
  return String(clave ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n")
    .replace(/[_\s-]/g, "")
    .toLowerCase();
}

/** Extrae URL de foto desde un objeto plano (un nivel). */
function urlImagenVisible(valor) {
  if (valor && typeof valor === "object") {
    for (const clave of ["url", "downloadURL", "src", "href", "uri"]) {
      const hallada = urlImagenVisible(valor[clave]);
      if (hallada) return hallada;
    }
    return "";
  }
  const texto = String(valor ?? "").trim();
  if (!texto || texto === "null") return "";
  if (/^data:image\//i.test(texto)) return texto.replace(/\s+/g, "");
  if (/^(https?:|blob:)/i.test(texto)) return texto;
  return "";
}

function obtenerUrlFotoPlano(obj) {
  if (!obj || typeof obj !== "object") return "";
  const preferidas = [
    obj.fotoUrl,
    obj.fotoURL,
    obj.photoURL,
    obj.photoUrl,
    obj.urlFoto,
    obj.url_foto,
    obj.imagen,
    obj.imagenUrl,
    obj.imagenURL,
    obj.avatar,
    obj.foto,
  ];
  for (const v of preferidas) {
    const visible = urlImagenVisible(v);
    if (visible) return visible;
  }
  for (const k of Object.keys(obj)) {
    const n = nombreCampoNormalizado(k);
    if (!/foto|photo|avatar|imagen/.test(n)) continue;
    const visible = urlImagenVisible(obj[k]);
    if (visible) return visible;
  }
  return "";
}

function ponerFotoPerfil(img, data, id, nombre) {
  if (!(img instanceof HTMLImageElement)) return;
  const directa = obtenerUrlFotoDesdeData(data);
  const respaldo = `https://ui-avatars.com/api/?name=${encodeURIComponent(nombre || id || "Perfil")}&size=240&background=087c0e&color=fff`;
  img.referrerPolicy = "no-referrer";
  img.alt = nombre || "Foto de perfil";
  img.hidden = false;
  let intentoStorage = false;
  const desdeStorage = () => {
    if (!id || intentoStorage) return Promise.resolve("");
    intentoStorage = true;
    return getDownloadURL(storageRef(storage, `operators/${id}/perfil.jpg`)).catch(() => "");
  };
  img.onerror = () => {
    void desdeStorage().then((url) => {
      if (url) {
        img.src = url;
        return;
      }
      img.onerror = null;
      img.src = respaldo;
    });
  };
  if (directa) {
    img.src = directa;
    return;
  }
  void desdeStorage().then((url) => {
    img.src = url || respaldo;
  });
}

/** URL de foto si existe en el documento (anidada en perfil/usuario, variantes de nombre). */
function obtenerUrlFotoDesdeData(d) {
  if (!d || typeof d !== "object") return "";
  let out = obtenerUrlFotoPlano(d);
  if (out) return out;
  const anidados = [
    "perfil",
    "usuario",
    "profile",
    "datos",
    "operator",
    "operario",
    "contacto",
    "personal",
  ];
  for (const key of anidados) {
    const sub = d[key];
    if (sub && typeof sub === "object") {
      out = obtenerUrlFotoPlano(sub);
      if (out) return out;
    }
  }
  return "";
}

/** Nombre de campo que guarda URL de imagen (para no pisar con null en merge). */
function esProbableCampoUrlFotoNombre(clave) {
  const n = nombreCampoNormalizado(clave);
  return (
    n === "fotourl" ||
    n === "photourl" ||
    n === "urlfoto" ||
    n === "avatarurl" ||
    n === "avatar" ||
    n === "foto"
  );
}

/**
 * En merge, Firestore interpreta `fotoUrl: null` como “borra el campo / null”.
 * Si el input sigue en modo null vacío, no enviamos la clave y se conserva la URL en servidor.
 * @param {Record<string, unknown>} data
 */
function sanearPayloadMergeOperador(data) {
  const out = { ...data };
  for (const k of Object.keys(out)) {
    if (!esProbableCampoUrlFotoNombre(k)) continue;
    const v = out[k];
    if (esTimestampFirestore(v)) continue;
    if (typeof v === "object" && v != null && !Array.isArray(v)) continue;
    const vacio = v == null || (typeof v === "string" && !String(v).trim());
    if (vacio) delete out[k];
  }
  return out;
}

/**
 * Vista previa de foto + nombre e ID del documento en la tarjeta lateral.
 * @param {Record<string, unknown>} d
 * @param {string | null | undefined} [idDocExplicito] Si se omite, usa `idSeleccionado`.
 */
function setPreviewFotoDesdeData(d, idDocExplicito) {
  const img = /** @type {HTMLImageElement | null} */ ($("usuarios-foto-preview"));
  if (!img) return;

  const nombreEl = $("usuarios-perfil-nombre");
  const idEl = $("usuarios-perfil-id");
  const idParaMostrar =
    idDocExplicito !== undefined
      ? String(idDocExplicito ?? "").trim()
      : idSeleccionado || "";
  const nomCompleto = nombreCompletoOperario(d || {});
  if (nombreEl) nombreEl.textContent = nomCompleto || "—";
  if (idEl) idEl.textContent = idParaMostrar || "—";
  const tarjetaEl = $("usuarios-perfil-tarjeta");
  if (tarjetaEl) {
    const numero = leerNumeroTarjeta(d || {});
    const bloqueada = d?.tarjetaBloqueada === true;
    tarjetaEl.textContent = numero
      ? "Tarjeta " + numero + (bloqueada ? " · bloqueada" : "")
      : "Sin tarjeta";
  }
  const rolEl = $("usuarios-perfil-rol");
  if (rolEl) {
    const rol = leerRolOperador(d || {});
    rolEl.textContent = rol ? etiquetaRolParaValor(rol) : "Sin rol";
  }

  revocarFotoCardBlobUrl();
  img.decoding = "async";
  ponerFotoPerfil(img, d, idParaMostrar, nomCompleto || "Operario");
}

function cargarImagenFallbackDesdeFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      resolve(im);
    };
    im.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen."));
    };
    im.src = url;
  });
}

/**
 * Orientación EXIF (móvil), escala máx. `FOTO_PERFIL_MAX_LADO` y salida JPEG.
 * @param {File} file
 */
async function prepararImagenPerfilOperario(file) {
  const tipo = String(file?.type ?? "").toLowerCase();
  if (tipo.includes("heic") || tipo.includes("heif")) {
    throw new Error(
      "Formato HEIC/HEIF no soportado en el navegador. Convierte la foto a JPG o PNG y vuelve a elegirla."
    );
  }

  /** @type {ImageBitmap | HTMLImageElement | null} */
  let bmp = null;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bmp = null;
  }

  let srcW;
  let srcH;
  /** @type {CanvasImageSource} */
  let source;

  if (bmp) {
    srcW = bmp.width;
    srcH = bmp.height;
    source = bmp;
  } else {
    const im = await cargarImagenFallbackDesdeFile(file);
    srcW = im.naturalWidth || im.width;
    srcH = im.naturalHeight || im.height;
    source = im;
  }

  if (!srcW || !srcH) {
    if (bmp) bmp.close();
    throw new Error("Imagen sin dimensiones válidas.");
  }

  let w = srcW;
  let h = srcH;
  const max = FOTO_PERFIL_MAX_LADO;
  if (w > max || h > max) {
    if (w >= h) {
      h = Math.round((h * max) / w);
      w = max;
    } else {
      w = Math.round((w * max) / h);
      h = max;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (bmp) bmp.close();
    throw new Error("No hay soporte de canvas.");
  }
  ctx.drawImage(source, 0, 0, w, h);
  if (bmp) bmp.close();

  const mime = "image/jpeg";
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("No se pudo generar JPEG."))),
      mime,
      FOTO_PERFIL_CALIDAD_JPEG
    );
  });
  return { blob: /** @type {Blob} */ (blob), mimeType: mime };
}

/** Primera clave de URL de foto que ya existe en el documento. */
function claveUrlFotoEnDocumento() {
  if (!dataOriginal || typeof dataOriginal !== "object") return null;
  const orden = [
    "fotoUrl",
    "fotoURL",
    "photoURL",
    "photoUrl",
    "urlFoto",
    "url_foto",
    "avatarUrl",
    "avatar",
    "foto",
  ];
  for (const k of orden) {
    if (Object.prototype.hasOwnProperty.call(dataOriginal, k)) return k;
  }
  const nombresFoto = new Set([
    "fotourl",
    "photourl",
    "urlfoto",
    "avatarurl",
    "avatar",
    "foto",
  ]);
  for (const k of Object.keys(dataOriginal)) {
    if (nombresFoto.has(nombreCampoNormalizado(k))) return k;
  }
  return null;
}

/** Clave donde guardar la URL: campo existente o `fotoUrl` por defecto (merge en Firestore). */
function resolverClaveUrlFoto() {
  const k = claveUrlFotoEnDocumento();
  if (k) return k;
  return "fotoUrl";
}

/** Mensaje legible para errores típicos de Firestore/Storage. */
function mensajeErrorFirebase(e) {
  const code = String(e?.code ?? "");
  if (code === "permission-denied") {
    return (
      "Permiso denegado en Firestore o Storage. Revisa reglas: operators/{id} y Storage operators/{id}/…. " +
      "Si la regla exige request.auth.uid == documentId, un ID como OpAA421 nunca coincide con un UID de Auth: " +
      "necesitas reglas de administrador o otro criterio (p. ej. custom claims)."
    );
  }
  if (code === "unauthenticated") {
    return "Debes iniciar sesión (Firebase Auth) para guardar la foto.";
  }
  if (code === "storage/unauthorized") {
    return "Storage rechazó la subida (sin permiso). Revisa reglas de Storage para la ruta operators/{id}/....";
  }
  if (code === "storage/canceled") {
    return "Subida a Storage cancelada.";
  }
  if (code === "storage/quota-exceeded" || /quota exceeded/i.test(String(e?.message ?? ""))) {
    return (
      "Firebase Storage está lleno (cupo del depósito superado). " +
      "Borra archivos viejos en la consola de Storage o amplía el plan. " +
      "La foto de este intento se guarda en el perfil si cabe."
    );
  }
  if (
    code === "auth/admin-restricted-operation" ||
    code === "auth/operation-not-allowed"
  ) {
    return (
      "Acceso anónimo desactivado en el proyecto. Usa la barra «Acceso» arriba con correo y contraseña " +
      "(activa Email/contraseña en Authentication si falta) o habilita «Anónimo» en Sign-in method."
    );
  }
  return e?.message || String(e);
}

function actualizarBarraAuth() {
  const u = auth.currentUser;
  const form = $("usuarios-auth-form") || $("auth-portal-form");
  const ses = $("usuarios-auth-sesion") || $("auth-portal-sesion");
  const emailDisp = $("usuarios-auth-email-display") || $("auth-portal-email-display");
  if (!form || !ses) return;
  if (u) {
    form.hidden = true;
    ses.hidden = false;
    if (emailDisp) {
      const em = u.email ? String(u.email) : "";
      if (em.endsWith(SUFIJO_EMAIL_ID_OPERARIO)) {
        emailDisp.textContent = `${em.slice(0, -SUFIJO_EMAIL_ID_OPERARIO.length)} · sesión por ID operario`;
      } else {
        emailDisp.textContent = em || `UID ${u.uid.slice(0, 14)}…`;
      }
    }
  } else {
    form.hidden = false;
    ses.hidden = true;
  }
}

async function iniciarSesionGoogle() {
  const btn = /** @type {HTMLButtonElement | null} */ (
    $("usuarios-auth-google") || $("auth-portal-google")
  );
  mostrarError("");
  if (btn) btn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(auth, provider);
    setTexto($("usuarios-estado"), "Sesión iniciada con Google.");
    actualizarBarraAuth();
  } catch (e) {
    console.error("[usuarios auth google]", e?.code, e);
    mostrarError(mensajeErrorFirebaseAuth(e));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function iniciarSesionEmail() {
  const emailIn = elAuthEmail();
  const passIn = elAuthPassword();
  const btnLogin = /** @type {HTMLButtonElement | null} */ (
    $("usuarios-auth-login") || $("auth-portal-login")
  );
  const rawLogin = String(emailIn?.value ?? "").trim();
  const password = String(passIn?.value ?? "");
  const { emailFirebase } = resolverEmailParaAuth(rawLogin);
  if (!emailFirebase || !password) {
    mostrarError("Introduce correo (o ID operario) y contraseña.");
    return;
  }
  mostrarError("");
  if (btnLogin) btnLogin.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, emailFirebase, password);
    if (passIn) passIn.value = "";
    setTexto($("usuarios-estado"), "Sesión iniciada.");
    actualizarBarraAuth();
  } catch (e) {
    console.error("[usuarios auth]", e?.code, e);
    let msg = mensajeErrorFirebaseAuth(e);
    const errCode = String(e?.code ?? "");
    if (
      errCode === "auth/invalid-credential" ||
      errCode === "auth/wrong-password"
    ) {
      try {
        const methods = await fetchSignInMethodsForEmail(auth, emailFirebase);
        if (methods.length === 0) {
          msg =
            "No hay cuenta en Authentication para ese correo. Pulsa «Registrar acceso» (correo igual que en operators, contraseña nueva min. 6 caracteres) o «Google».";
        } else if (methods.includes("password")) {
          msg =
            "La contraseña no coincide con la cuenta en ESTE proyecto. " +
            "En Authentication → Users puedes eliminar el usuario y volver a crearlo, o usar «Send password reset email» desde la consola.";
        } else {
          msg =
            `Este correo está registrado con ${methods.join(", ")}, no contraseña. Pulsa el botón «Google» arriba (o el proveedor que uses en Firebase).`;
        }
      } catch (probe) {
        console.warn("[usuarios auth] fetchSignInMethodsForEmail", probe);
      }
    }
    mostrarError(msg);
  } finally {
    if (btnLogin) btnLogin.disabled = false;
  }
}

function correoNormalizado(s) {
  return String(s ?? "").trim().toLowerCase();
}

/** ¿Hay operario con ese ID de documento o ese correo en los datos cargados? */
function identificadorPermiteAccesoAuth(rawTrim, emailFirebase) {
  const id = rawTrim.trim();
  if (id && !rawTrim.includes("@") && operadoresDocs.some((d) => d.id === id)) {
    return true;
  }
  return correoExisteEnOperatorsCargados(emailFirebase);
}

/** ¿Algún documento ya cargado de `operators` incluye este correo? */
function correoExisteEnOperatorsCargados(emailBuscado) {
  const bus = correoNormalizado(emailBuscado);
  if (!bus) return false;
  const preferidas = [
    "email",
    "Email",
    "correo",
    "Correo",
    "mail",
    "Mail",
    "correoElectronico",
    "emailUsuario",
    "userEmail",
  ];
  for (const snap of operadoresDocs) {
    const d = snap.data() || {};
    for (const k of preferidas) {
      if (correoNormalizado(d[k]) === bus) return true;
    }
    for (const v of Object.values(d)) {
      if (typeof v === "string" && correoNormalizado(v) === bus) return true;
    }
  }
  return false;
}

/** Crea la cuenta en Firebase Authentication (primera vez) si el correo coincide con un operario. */
async function registrarAccesoAuthDesdePanel() {
  const emailIn = elAuthEmail();
  const passIn = elAuthPassword();
  const btn = /** @type {HTMLButtonElement | null} */ (
    $("usuarios-auth-registrar") || $("auth-portal-registrar")
  );
  const rawLogin = String(emailIn?.value ?? "").trim();
  const { emailFirebase } = resolverEmailParaAuth(rawLogin);
  const password = String(passIn?.value ?? "");
  if (!emailFirebase || !password) {
    mostrarError("Escribe correo (o ID operario) y contraseña.");
    return;
  }
  if (password.length < 6) {
    mostrarError("Firebase exige contraseña de al menos 6 caracteres.");
    return;
  }
  if (!operadoresDocs.length) {
    mostrarError("Espera a que cargue la lista de operarios o recarga la página.");
    return;
  }
  let permitir = identificadorPermiteAccesoAuth(rawLogin, emailFirebase);
  if (!permitir) {
    permitir = confirm(
      "No encontramos ese correo en ningún documento operators visible. ¿Crear la cuenta en Authentication de todos modos? (solo administradores)"
    );
    if (!permitir) return;
  }
  mostrarError("");
  if (btn) btn.disabled = true;
  try {
    await createUserWithEmailAndPassword(auth, emailFirebase, password);
    if (passIn) passIn.value = "";
    setTexto($("usuarios-estado"), "Cuenta creada en Authentication. Sesión iniciada.");
    actualizarBarraAuth();
  } catch (e) {
    console.error("[usuarios auth registrar]", e?.code, e);
    mostrarError(mensajeErrorFirebaseAuth(e));
  } finally {
    if (btn) btn.disabled = false;
  }
}

/** Firebase Auth no funciona con file://; hay que servir la web por http(s). */
function advertirSiOrigenFile() {
  if (typeof location === "undefined" || location.protocol !== "file:") return;
  mostrarError(
    "Abriste esta página como archivo (file://). Firebase Authentication fallará siempre. " +
      "Solución: en la carpeta del proyecto ejecuta en terminal: npx --yes serve -l 8080 " +
      "y entra a http://localhost:8080/usuarios.html (o usa «Live Server» en VS Code)."
  );
}

/** Compara URLs de descarga (mismo path aunque cambie el token en query). */
function urlsDescargaEquivalentes(a, b) {
  const na = String(a ?? "").trim();
  const nb = String(b ?? "").trim();
  if (!na || !nb) return false;
  if (na === nb) return true;
  try {
    const ua = new URL(na);
    const ub = new URL(nb);
    return ua.pathname === ub.pathname && ua.origin === ub.origin;
  } catch {
    return false;
  }
}

/**
 * Escribe solo el campo de foto con merge (más compatible con reglas que updateDoc parcial).
 * @param {import("firebase/firestore").DocumentReference} refDoc
 */
async function escribirUrlFotoEnFirestore(refDoc, claveFoto, url) {
  try {
    await setDoc(refDoc, { [claveFoto]: url }, { merge: true });
  } catch (e) {
    if (String(e?.code ?? "") === "permission-denied") {
      console.error("usuarios: sin permiso para escribir", refDoc.path, claveFoto);
    }
    throw e;
  }
}

function cloudinaryUploadPresetUsuarios() {
  try {
    const ls = String(localStorage.getItem(CLOUDINARY_UPLOAD_PRESET_KEY) || "").trim();
    if (ls) return ls;
  } catch {
    /* ignore */
  }
  return CLOUDINARY_UPLOAD_PRESET_DEFAULT;
}

function idSeguroCloudinary(operatorId) {
  return String(operatorId || "sin-id")
    .trim()
    .replace(/[^\w\-]+/g, "_") || "sin-id";
}

/** URL canónica para que otras apps resuelvan la foto por ID de operario. */
function urlCloudinaryPerfilOperador(operatorId) {
  const id = idSeguroCloudinary(operatorId);
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/repdimar/operators/${id}/perfil`;
}

/**
 * @param {Blob|string} archivoOUrl
 * @param {string} [nombreBase]
 * @param {string} [operatorId]
 */
async function subirFotoPerfilACloudinary(archivoOUrl, nombreBase = "perfil.jpg", operatorId = "") {
  const preset = cloudinaryUploadPresetUsuarios();
  if (!preset) return "";
  const id = idSeguroCloudinary(operatorId || idSeleccionado);
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`;
  const fd = new FormData();
  if (typeof archivoOUrl === "string") fd.append("file", archivoOUrl);
  else fd.append("file", archivoOUrl, nombreBase);
  fd.append("upload_preset", preset);
  // public_id completo: otras apps resuelven por esta ruta estable.
  fd.append("public_id", `repdimar/operators/${id}/perfil`);
  // overwrite/invalidate suelen ir en el preset; si el preset lo permite, ayuda a actualizar.
  fd.append("overwrite", "true");
  fd.append("invalidate", "true");
  const res = await fetch(endpoint, { method: "POST", body: fd });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    // Si el preset no admite overwrite/public_id, reintentar sin esos params extras.
    if (/not allowed|Unknown parameter|Invalid|Overwrite/i.test(errText)) {
      const fd2 = new FormData();
      if (typeof archivoOUrl === "string") fd2.append("file", archivoOUrl);
      else fd2.append("file", archivoOUrl, nombreBase);
      fd2.append("upload_preset", preset);
      fd2.append("folder", `repdimar/operators/${id}`);
      fd2.append("public_id", "perfil");
      const res2 = await fetch(endpoint, { method: "POST", body: fd2 });
      if (!res2.ok) {
        const err2 = await res2.text().catch(() => "");
        if (/already exists|already been taken|Resource already exists/i.test(err2)) {
          return urlCloudinaryPerfilOperador(id);
        }
        throw new Error(`Cloudinary ${res2.status}${err2 ? `: ${err2.slice(0, 160)}` : ""}`);
      }
      const out2 = await res2.json();
      return String(out2?.secure_url || out2?.url || urlCloudinaryPerfilOperador(id)).trim();
    }
    if (/already exists|already been taken|Resource already exists/i.test(errText)) {
      return urlCloudinaryPerfilOperador(id);
    }
    throw new Error(`Cloudinary ${res.status}${errText ? `: ${errText.slice(0, 160)}` : ""}`);
  }
  const out = await res.json();
  return String(out?.secure_url || out?.url || urlCloudinaryPerfilOperador(id)).trim();
}

async function resolverUrlFotoOperadorParaMigrar(id, data) {
  let url = obtenerUrlFotoDesdeData(data || {});
  if (url) return url;
  try {
    url = await getDownloadURL(storageRef(storage, `${COLECCION}/${id}/perfil.jpg`));
    if (url) return url;
  } catch {
    /* ignore */
  }
  try {
    const lista = await listAll(storageRef(storage, `${COLECCION}/${id}`));
    const candidato =
      lista.items.find((it) => /^perfil(\.|_)/i.test(it.name)) ||
      lista.items.find((it) => /perfil|foto|avatar|photo/i.test(it.name));
    if (candidato) return await getDownloadURL(candidato);
  } catch {
    /* ignore */
  }
  return "";
}

function claveFotoOperadorDesdeData(data) {
  if (!data || typeof data !== "object") return "fotoUrl";
  const nombresFoto = new Set(["fotourl", "photourl", "urlfoto", "avatarurl", "avatar", "foto"]);
  for (const k of Object.keys(data)) {
    if (nombresFoto.has(nombreCampoNormalizado(k))) return k;
  }
  return "fotoUrl";
}

/**
 * Sube a Cloudinary todas las fotos de operators que aún no estén allí
 * y deja la URL pública en Firestore (fotoUrl + fotoCloudinary).
 */
async function migrarTodasFotosOperadoresACloudinary() {
  if (migracionFotosCloudinaryEnCurso) return { ok: 0, skip: 0, fail: 0, enCurso: true };
  if (!auth.currentUser) throw new Error("Inicia sesión para migrar las fotos.");
  const preset = cloudinaryUploadPresetUsuarios();
  if (!preset) throw new Error("Falta upload_preset de Cloudinary.");

  migracionFotosCloudinaryEnCurso = true;
  const estado = $("usuarios-estado");
  const resumen = { ok: 0, skip: 0, fail: 0, total: 0, errores: [] };
  try {
    try {
      localStorage.setItem(CLOUDINARY_UPLOAD_PRESET_KEY, preset);
    } catch {
      /* ignore */
    }

    let docs = Array.isArray(operadoresDocs) ? [...operadoresDocs] : [];
    if (!docs.length) {
      const snap = await getDocs(collection(db, COLECCION));
      docs = snap.docs;
    }
    resumen.total = docs.length;
    setTexto(estado, `Migrando fotos a Cloudinary… 0/${resumen.total}`);

    for (let i = 0; i < docs.length; i++) {
      const snap = docs[i];
      const id = String(snap.id || "").trim();
      const data = typeof snap.data === "function" ? snap.data() || {} : {};
      setTexto(estado, `Migrando fotos a Cloudinary… ${i + 1}/${resumen.total} · ${id}`);
      if (!id) {
        resumen.skip += 1;
        continue;
      }
      try {
        const origen = await resolverUrlFotoOperadorParaMigrar(id, data);
        if (!origen) {
          resumen.skip += 1;
          continue;
        }
        const canonica = urlCloudinaryPerfilOperador(id);
        const yaEnRutaCanon =
          /res\.cloudinary\.com/i.test(origen) &&
          origen.includes(`/repdimar/operators/${idSeguroCloudinary(id)}/perfil`);
        if (yaEnRutaCanon) {
          // Asegura campos canónicos aunque ya estuviera en Cloudinary.
          const clave = claveFotoOperadorDesdeData(data);
          const payload = {
            [clave]: origen,
            fotoUrl: origen,
            fotoCloudinary: origen,
            fotoCloudinaryPublicId: `repdimar/operators/${idSeguroCloudinary(id)}/perfil`,
          };
          await setDoc(doc(db, COLECCION, id), payload, { merge: true });
          resumen.skip += 1;
          continue;
        }

        let cloudUrl = "";
        if (/^data:image\//i.test(origen)) {
          const blob = await (await fetch(origen)).blob();
          cloudUrl = await subirFotoPerfilACloudinary(blob, `${id}-perfil.jpg`, id);
        } else {
          // Cloudinary descarga la URL remota (Firebase Storage / https).
          try {
            cloudUrl = await subirFotoPerfilACloudinary(origen, `${id}-perfil.jpg`, id);
          } catch (eRemoto) {
            console.warn("cloudinary remoto, reintento blob:", id, eRemoto);
            const blob = await (await fetch(origen, { mode: "cors" })).blob();
            cloudUrl = await subirFotoPerfilACloudinary(blob, `${id}-perfil.jpg`, id);
          }
        }
        if (!cloudUrl) throw new Error("Cloudinary no devolvió URL");
        // Preferir URL canónica estable para que otras apps la construyan por ID.
        if (!/res\.cloudinary\.com/i.test(cloudUrl)) cloudUrl = canonica;

        const clave = claveFotoOperadorDesdeData(data);
        await setDoc(
          doc(db, COLECCION, id),
          {
            [clave]: cloudUrl,
            fotoUrl: cloudUrl,
            fotoCloudinary: cloudUrl,
            fotoCloudinaryPublicId: `repdimar/operators/${idSeguroCloudinary(id)}/perfil`,
          },
          { merge: true }
        );
        resumen.ok += 1;
      } catch (e) {
        resumen.fail += 1;
        resumen.errores.push(`${id}: ${e?.message || e}`);
        console.warn("migrar foto cloudinary:", id, e);
      }
    }

    await waitForPendingWrites(db);
    setTexto(
      estado,
      `Cloudinary listo: ${resumen.ok} subidas, ${resumen.skip} ya ok/sin foto, ${resumen.fail} fallos (de ${resumen.total}).`
    );
    if (resumen.fail) {
      mostrarError(`Algunas fotos no migraron (${resumen.fail}). Revisa consola.`);
    } else {
      mostrarError("");
    }
    return resumen;
  } finally {
    migracionFotosCloudinaryEnCurso = false;
  }
}

window.repdimarMigrarFotosCloudinary = () => migrarTodasFotosOperadoresACloudinary();

/** Auto-migración: ?migrarCloudinary=1 (tras login) o flag en sessionStorage. */
function programarMigracionCloudinarySiCorresponde() {
  let auto = false;
  try {
    const q = new URLSearchParams(location.search || "");
    auto = q.get("migrarCloudinary") === "1" || sessionStorage.getItem("repdimar-migrar-cloudinary") === "1";
  } catch {
    /* ignore */
  }
  if (!auto) return;
  const arrancar = () => {
    if (!auth.currentUser) return;
    try {
      sessionStorage.removeItem("repdimar-migrar-cloudinary");
    } catch {
      /* ignore */
    }
    void migrarTodasFotosOperadoresACloudinary()
      .then((r) => {
        console.info("migración Cloudinary", r);
        try {
          const u = new URL(location.href);
          if (u.searchParams.has("migrarCloudinary")) {
            u.searchParams.delete("migrarCloudinary");
            history.replaceState({}, "", u.pathname + u.search + u.hash);
          }
        } catch {
          /* ignore */
        }
      })
      .catch((e) => {
        console.error(e);
        mostrarError(e?.message || String(e));
      });
  };
  const arrancarConOnline = async () => {
    if (!auth.currentUser) return;
    try {
      // La migración necesita red (Cloudinary + Firestore).
      if (!estaRepdimarOnline()) activarOnline(120, { silencioso: true });
    } catch {
      /* ignore */
    }
    arrancar();
  };
  if (auth.currentUser) {
    setTimeout(() => void arrancarConOnline(), 800);
    return;
  }
  const unsub = onAuthStateChanged(auth, (u) => {
    if (!u) return;
    unsub();
    setTimeout(() => void arrancarConOnline(), 800);
  });
}

/** En Windows el selector a veces devuelve `type` vacío u `octet-stream` para PNG/JPG válidos. */
function extensionPareceImagen(name) {
  return /\.(jpe?g|png|gif|webp|bmp)$/i.test(String(name ?? ""));
}

/** Si el MIME no es fiable, comprobamos los primeros bytes (PNG, JPEG, GIF, WebP, BMP). */
async function archivoEsImagenPorFirma(file) {
  try {
    const n = Math.min(16, Number(file?.size) || 0);
    if (n < 3) return false;
    const buf = await file.slice(0, n).arrayBuffer();
    const u = new Uint8Array(buf);
    if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return true;
    if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return true;
    if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return true;
    if (u[0] === 0x42 && u[1] === 0x4d) return true;
    if (
      n >= 12 &&
      u[0] === 0x52 &&
      u[1] === 0x49 &&
      u[2] === 0x46 &&
      u[3] === 0x46 &&
      u[8] === 0x57 &&
      u[9] === 0x45 &&
      u[10] === 0x42 &&
      u[11] === 0x50
    )
      return true;
    return false;
  } catch {
    return false;
  }
}

/** @param {File} file */
async function esArchivoImagenAceptable(file) {
  const t = String(file?.type ?? "").toLowerCase();
  if (t.startsWith("image/")) return true;
  if (extensionPareceImagen(file?.name)) return true;
  if (t === "" || t === "application/octet-stream" || t === "binary/octet-stream") {
    if (extensionPareceImagen(file?.name)) return true;
    return archivoEsImagenPorFirma(file);
  }
  return false;
}

/** JPEG pequeño para guardarlo en el documento si Storage no acepta más archivos. */
async function jpegPerfilParaDocumento(blob) {
  const bmp = await createImageBitmap(blob);
  let w = bmp.width;
  let h = bmp.height;
  const max = 360;
  if (w > max || h > max) {
    if (w >= h) {
      h = Math.round((h * max) / w);
      w = max;
    } else {
      w = Math.round((w * max) / h);
      h = max;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close();
    throw new Error("No se pudo preparar la foto del perfil.");
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const reducido = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("No se pudo preparar la foto del perfil."))),
      "image/jpeg",
      0.62
    );
  });
  return /** @type {Blob} */ (reducido);
}

/**
 * Sube imagen a Storage y escribe la URL en el campo del formulario correspondiente.
 * @param {File} file
 */
async function aplicarFotoSubida(file) {
  if (!idSeleccionado) {
    mostrarError("Selecciona un operario para cambiar la foto.");
    return;
  }
  const claveFoto = resolverClaveUrlFoto();
  if (!(await esArchivoImagenAceptable(file))) {
    mostrarError(
      "El archivo debe ser una imagen (JPG, PNG, GIF o WebP). Si ya lo es, renómbralo con extensión .png o .jpg."
    );
    return;
  }

  const img = $("usuarios-foto-preview");
  const refSt = storageRef(storage, `${COLECCION}/${idSeleccionado}/perfil.jpg`);
  const refDoc = doc(db, COLECCION, idSeleccionado);

  try {
    if (!auth.currentUser) {
      mostrarError(
        "Inicia sesión en la pantalla de acceso o en la esquina (Sesión · Salir). Sin usuario, Firestore y Storage suelen rechazar la foto."
      );
      setTexto($("usuarios-estado"), "Sesión requerida para guardar.");
      return;
    }
    mostrarError("");

    if (img) img.style.opacity = "0.55";
    setTexto(
      $("usuarios-estado"),
      `Optimizando imagen (máx. ${FOTO_PERFIL_MAX_LADO}px, JPEG)…`
    );
    const { blob, mimeType } = await prepararImagenPerfilOperario(file);

    revocarFotoCardBlobUrl();
    fotoCardBlobUrl = URL.createObjectURL(blob);
    if (img) {
      img.referrerPolicy = "";
      img.src = fotoCardBlobUrl;
      void img.decode?.().catch(() => {});
    }

    let url = "";
    try {
      url = await subirFotoPerfilACloudinary(blob, `${String(idSeleccionado || "perfil").trim()}-perfil.jpg`);
      if (url) setTexto($("usuarios-estado"), "Foto subida a Cloudinary. Guardando URL en Firestore…");
    } catch (e) {
      console.warn("cloudinary perfil:", e?.message || e);
      url = "";
    }

    if (!url) try {
      try {
        const anteriores = await listAll(storageRef(storage, `${COLECCION}/${idSeleccionado}`));
        await Promise.all(
          anteriores.items
            .filter((item) => item.name.startsWith("perfil_"))
            .map((item) => deleteObject(item).catch(() => {}))
        );
      } catch (limpieza) {
        console.warn("fotos anteriores:", limpieza);
      }
      await uploadBytes(refSt, blob, { contentType: mimeType });
      url = await getDownloadURL(refSt);
    } catch (subida) {
      const code = String(subida?.code ?? "");
      const llena = code === "storage/quota-exceeded" || /quota exceeded/i.test(String(subida?.message ?? ""));
      if (!llena) throw subida;
      try {
        const raiz = await listAll(storageRef(storage, COLECCION));
        for (const carpeta of raiz.prefixes) {
          const lista = await listAll(carpeta);
          await Promise.all(
            lista.items
              .filter((item) => item.name.startsWith("perfil_"))
              .map((item) => deleteObject(item).catch(() => {}))
          );
        }
        await uploadBytes(refSt, blob, { contentType: mimeType });
        url = await getDownloadURL(refSt);
      } catch (reintento) {
        const code2 = String(reintento?.code ?? "");
        const sigueLlena =
          code2 === "storage/quota-exceeded" || /quota exceeded/i.test(String(reintento?.message ?? ""));
        if (!sigueLlena) throw reintento;
      }
      if (!url) {
        const reducida = await jpegPerfilParaDocumento(blob);
        url = await new Promise((resolve, reject) => {
          const lector = new FileReader();
          lector.onload = () => resolve(String(lector.result || ""));
          lector.onerror = () => reject(new Error("No se pudo preparar la foto del perfil."));
          lector.readAsDataURL(reducida);
        });
        setTexto(
          $("usuarios-estado"),
          "Storage está lleno. La foto se guarda dentro del perfil."
        );
      }
    }

    setTexto($("usuarios-estado"), "Guardando URL en Firestore…");
    await escribirUrlFotoEnFirestore(refDoc, claveFoto, url);
    await waitForPendingWrites(db);

    await refrescarOperarioDesdeServidor(null);

    let urlGuardada =
      String(dataOriginal?.[claveFoto] ?? "").trim() ||
      obtenerUrlFotoDesdeData(dataOriginal || {});
    let ok = urlsDescargaEquivalentes(urlGuardada, url);

    if (!ok) {
      await new Promise((r) => setTimeout(r, 900));
      await refrescarOperarioDesdeServidor(null);
      urlGuardada =
        String(dataOriginal?.[claveFoto] ?? "").trim() ||
        obtenerUrlFotoDesdeData(dataOriginal || {});
      ok = urlsDescargaEquivalentes(urlGuardada, url);
    }

    if (!ok) {
      console.warn("usuarios: foto URL no coincide tras guardar", {
        claveFoto,
        esperada: url,
        guardada: urlGuardada,
        doc: dataOriginal,
      });
      mostrarError(
        `La imagen subió a Storage pero Firestore no muestra la URL en «${claveFoto}». ` +
          `Revisa reglas de escritura en operators/${idSeleccionado}. Si la regla exige UID = ID del documento, no funcionará con IDs tipo OpAA421.`
      );
    }

    setTexto($("usuarios-meta"), `ID: ${idSeleccionado}`);
    const enDocumento = url.startsWith("data:");
    const enCloudinary = /res\.cloudinary\.com/i.test(url);
    setTexto(
      $("usuarios-estado"),
      enDocumento
        ? `Storage está lleno. La foto quedó en el perfil (campo «${claveFoto}»).`
        : enCloudinary
          ? `Foto guardada en Cloudinary y Firestore (campo «${claveFoto}»).`
        : ok
          ? `Foto guardada en Storage y Firestore (campo «${claveFoto}»).`
          : `Storage OK; Firestore no confirmó la URL en «${claveFoto}».`
    );
    if (ok) mostrarError("");
  } catch (e) {
    console.error(e);
    mostrarError(mensajeErrorFirebase(e));
  } finally {
    if (img) img.style.opacity = "";
  }
}

function limpiarFormularioDinamico() {
  restaurarUbicacionBloqueIdDocNuevo();
  const cont = $("usuarios-form-dynamic");
  if (cont) cont.innerHTML = "";
  mostrarError("");
}

/**
 * Valores por defecto al pulsar «Nuevo»: genera los mismos grupos que un operario real
 * (apellido|nombre, rol|estado, documentoOperador|contraseña, etc.).
 * @returns {Record<string, unknown>}
 */
function perfilBaseOperario() {
  const ahora = Timestamp.now();
  return {
    apellido: "",
    nombre: "",
    cedula: "",
    email: "",
    telefono: "",
    fotoUrl: "",
    empresa: "REPDIMAR",
    licencia: "",
    direccion: "",
    ciudad: "",
    sede: "",
    turno: "",
    rol: "",
    estado: "activo",
    documentoOperador: "",
    numeroTarjeta: "",
    tarjetaBloqueada: false,
    contraseña: "",
    fechaRegistro: ahora,
    fechaUltimaActividad: ahora,
  };
}

function completarPerfilOperario(data, idDoc) {
  const origen = data && typeof data === "object" ? data : {};
  const out = perfilBaseOperario();
  for (const [clave, valor] of Object.entries(origen)) {
    if (valor !== undefined) out[clave] = valor;
  }
  if (!Object.prototype.hasOwnProperty.call(origen, "documentoOperador") && idDoc) {
    out.documentoOperador = idDoc;
  }
  return out;
}

function datosPlantillaNuevoOperario() {
  return perfilBaseOperario();
}

/** La ficha de tarjetas lee `operators` y, si existe, el documento `tarjetas/{uid}`. */
async function reflejarRolEnTarjeta(id, data) {
  const rol = leerRolOperador(data);
  const num = leerNumeroTarjeta(data);
  if (!id || !num) return;
  try {
    await setDoc(
      doc(db, "tarjetas", num),
      { numero: num, operadorId: id, rol, actualizadaEn: Timestamp.now() },
      { merge: true }
    );
  } catch (e) {
    console.warn("rol tarjeta:", e);
  }
}

async function asegurarCamposPerfil(id, data) {
  const completo = completarPerfilOperario(data, id);
  const origen = data && typeof data === "object" ? data : {};
  const rolReal = leerRolOperador(origen);
  if (rolReal) completo.rol = rolReal;
  const faltantes = {};
  for (const clave of Object.keys(perfilBaseOperario())) {
    if (!Object.prototype.hasOwnProperty.call(origen, clave)) faltantes[clave] = completo[clave];
  }
  if (rolReal) {
    const parche = parcheRolDocumento(origen, rolReal);
    for (const [clave, valor] of Object.entries(parche)) {
      if (String(origen[clave] ?? "").trim() !== String(valor ?? "").trim()) faltantes[clave] = valor;
    }
  }
  if (id && auth.currentUser && Object.keys(faltantes).length && !operariosDescartados.has(id)) {
    try {
      await updateDoc(doc(db, COLECCION, id), faltantes);
      Object.assign(completo, faltantes);
    } catch (e) {
      console.warn("perfil completo:", e);
    }
  }
  return completo;
}

function etiquetaCampoOperario(clave) {
  if (esNumeroTarjetaKey(clave)) return "Número de tarjeta";
  return ETIQUETAS_CAMPO_OPERARIO[clave] || clave;
}

function sustituirIdOperarioLocal(idViejo, idNuevo) {
  const docSnap = operadoresDocs.find((d) => d.id === idViejo);
  if (docSnap) {
    operadoresDocs = operadoresDocs.filter((d) => d.id !== idViejo);
  }
  const opcion = operadoresOpciones.find((o) => o.id === idViejo);
  if (opcion) opcion.id = idNuevo;
  const sel = /** @type {HTMLSelectElement | null} */ ($("usuarios-operario-select"));
  if (sel) {
    const opt = [...sel.options].find((o) => o.value === idViejo);
    if (opt) opt.value = idNuevo;
    sel.value = idNuevo;
  }
}

async function guardarEnIdFirestore(data, merge) {
  const propuesto = textoIdNuevoOperarioForm();
  const destino = propuesto || idSeleccionado;
  if (!destino || !idDocumentoOperatorsValido(destino)) {
    throw new Error("El ID Firestore solo puede tener letras, números, guión bajo o guión.");
  }
  data = await cerrarCampos(conVigenciaSiUsuario(data, dataOriginal));
  if (!idSeleccionado || destino === idSeleccionado) {
    await setDoc(doc(db, COLECCION, idSeleccionado), data, { merge });
    return idSeleccionado;
  }
  const refNuevo = doc(db, COLECCION, destino);
  let ya = null;
  try {
    ya = await getDocFromServer(refNuevo);
  } catch {
    ya = await getDoc(refNuevo);
  }
  if (ya?.exists()) throw new Error(`Ya existe ${COLECCION}/${destino}. Elige otro ID.`);
  let payload = data;
  if (merge) {
    const actual = await getDoc(doc(db, COLECCION, idSeleccionado));
    payload = { ...(actual.data() || {}), ...data };
  }
  const docOp = String(payload.documentoOperador || "").trim();
  if (!docOp || docOp === idSeleccionado) payload.documentoOperador = destino;
  await setDoc(refNuevo, payload, { merge: false });
  await deleteDoc(doc(db, COLECCION, idSeleccionado));
  const viejo = idSeleccionado;
  sustituirIdOperarioLocal(viejo, destino);
  idSeleccionado = destino;
  try {
    sessionStorage.setItem(STORAGE_OPERARIO_ID, destino);
  } catch (_) {}
  return destino;
}

function textoIdNuevoOperarioForm() {
  const el = $("usuarios-nuevo-doc-id");
  if (!el || !(el instanceof HTMLInputElement)) return "";
  return el.value.trim();
}

/** ID de documento en `operators` (sin rutas ni caracteres raros para Firestore). */
function idDocumentoOperatorsValido(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s.includes("/") || s.includes("..")) return false;
  if (s.length > 600) return false;
  return /^[a-zA-Z0-9_-]+$/.test(s);
}

/** Quita la fila ID+nuevo del layout junto a «licencia» y la devuelve al parking. */
function restaurarUbicacionBloqueIdDocNuevo() {
  const fila = $("usuarios-fila-doc-nuevo");
  const parking = $("usuarios-doc-nuevo-parking");
  if (!fila || !parking) return;
  const parent = fila.parentElement;
  if (parent?.classList.contains(CLASE_FILA_LICENCIA_ID_DOC)) {
    const combo = /** @type {HTMLElement} */ (parent);
    const licWrap = combo.firstElementChild;
    const grid = combo.parentNode;
    if (grid && licWrap instanceof HTMLElement && licWrap !== fila) {
      grid.insertBefore(licWrap, combo);
    }
    parking.appendChild(fila);
    combo.remove();
  } else if (fila.parentNode !== parking) {
    parking.appendChild(fila);
  }
}

/** En modo «Nuevo», sitúa el bloque ID del doc al lado del campo licencia en la rejilla del formulario. */
function insertarBloqueIdDocJuntoALicencia() {
  const fila = $("usuarios-fila-doc-nuevo");
  const parking = $("usuarios-doc-nuevo-parking");
  const idLic = inputIdParaClave("licencia");
  const licInp = $(idLic);
  const licWrap = licInp?.closest(".form-campo");
  if (!fila) return;
  if (fila.parentElement?.classList.contains(CLASE_FILA_LICENCIA_ID_DOC)) return;
  if (!licWrap?.parentNode) {
    if (parking && fila.parentNode !== parking) parking.appendChild(fila);
    return;
  }
  const grid = licWrap.parentNode;
  const combo = document.createElement("div");
  combo.className = `${CLASE_FILA_LICENCIA_ID_DOC} form-span-full`;
  grid.insertBefore(combo, licWrap);
  combo.appendChild(licWrap);
  combo.appendChild(fila);
}

function mostrarIdFirestoreEnCampos(idDoc) {
  const fila = $("usuarios-fila-doc-nuevo");
  const inpId = /** @type {HTMLInputElement | null} */ ($("usuarios-nuevo-doc-id"));
  if (fila) fila.hidden = false;
  if (inpId) inpId.value = idDoc || "";
  insertarBloqueIdDocJuntoALicencia();
}

function establecerBorradorNuevoOperarioUi(activo) {
  borradorNuevoOperario = activo;
  const fila = $("usuarios-fila-doc-nuevo");
  const inpId = /** @type {HTMLInputElement | null} */ ($("usuarios-nuevo-doc-id"));
  const btnGuardar = $("usuarios-btn-guardar");
  if (!activo) {
    restaurarUbicacionBloqueIdDocNuevo();
    if (inpId) inpId.value = "";
    if (fila) fila.hidden = true;
  } else {
    if (fila) fila.hidden = false;
    insertarBloqueIdDocJuntoALicencia();
  }
  if (btnGuardar) {
    btnGuardar.textContent = activo ? TEXTO_BOTON_GUARDAR_CREAR : TEXTO_BOTON_GUARDAR_DEFAULT;
  }
}

/** Evita `select.value = id` inválido antes de que llegue el snapshot con el doc nuevo. */
function asegurarOpcionEnSelectOperarios(idDoc) {
  const sel = /** @type {HTMLSelectElement | null} */ ($("usuarios-operario-select"));
  if (!sel || !idDoc) return;
  const exists = [...sel.options].some((o) => o.value === idDoc);
  if (!exists) {
    const o = document.createElement("option");
    o.value = idDoc;
    const row = operadoresOpciones.find((x) => x.id === idDoc);
    o.textContent = row ? row.label : idDoc;
    sel.appendChild(o);
  }
  sel.disabled = false;
}

function inputIdParaClave(clave) {
  return `op__${String(clave).replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

function primeraLetraNormalizadaId(palabra) {
  const s = String(palabra ?? "").trim();
  if (!s) return "";
  const n = s
    .charAt(0)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase();
  return /^[A-Z]$/.test(n) ? n : "";
}

/** Valor visible de un campo del formulario dinámico (`op__clave`). */
function leerValorCampoDinamicoUi(clave) {
  const el = $(inputIdParaClave(clave));
  if (!el) return "";
  if (el instanceof HTMLSelectElement) return String(el.value ?? "");
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return String(el.value ?? "");
  }
  return "";
}

/** Hasta 3 caracteres: últimos dígitos de la cédula; si hay menos de 3, rellena con ceros a la izquierda. */
function ultimosDigitosCedulaParaId(cedulaRaw) {
  const digitos = String(cedulaRaw ?? "").replace(/\D/g, "");
  if (!digitos.length) return "";
  const ult = digitos.length >= 3 ? digitos.slice(-3) : digitos;
  return ult.padStart(3, "0");
}

/**
 * ID propuesto `Op` + primera letra del primer nombre + primera del primer apellido + 3 dígitos finales de cédula.
 * Ej.: nombre «Pepe Lepiu», apellidos «Perez Casas», cédula «…789» → `OpPP789`.
 */
function generarIdOperarioDesdeNombreApellidoCedulaUi() {
  const nom = leerValorCampoDinamicoUi("nombre").trim();
  const ape = leerValorCampoDinamicoUi("apellido").trim();
  const ced = leerValorCampoDinamicoUi("cedula");
  const pNom = nom.split(/\s+/).filter(Boolean)[0] ?? "";
  const pApe = ape.split(/\s+/).filter(Boolean)[0] ?? "";
  const l1 = primeraLetraNormalizadaId(pNom);
  const l2 = primeraLetraNormalizadaId(pApe);
  const suf = ultimosDigitosCedulaParaId(ced);
  return `${PREFIJO_ID_AUTOGENERADO_OPERARIO}${l1}${l2}${suf}`;
}

function actualizarIdDocNuevoSiBorrador() {
  if (!borradorNuevoOperario) return;
  const inp = /** @type {HTMLInputElement | null} */ ($("usuarios-nuevo-doc-id"));
  if (!inp || inp.disabled) return;
  inp.value = generarIdOperarioDesdeNombreApellidoCedulaUi();
  const docOp = /** @type {HTMLInputElement | null} */ ($(inputIdParaClave("documentoOperador")));
  const actual = String(docOp?.value || "").trim();
  const sigueSiendoBorrador = !actual || /^(Op|Lug)[A-Za-z]{0,2}\d{0,3}$/.test(actual);
  if (docOp && sigueSiendoBorrador) docOp.value = inp.value;
}

/** Nombre de campo cuyo valor no debe mostrarse en claro en la UI (solo ocultar en pantalla). */
function esClaveSensible(clave) {
  const raw = String(clave ?? "").trim().toLowerCase();
  if (!raw) return false;
  const k = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  if (!k) return false;
  const lista = [
    "contrasena",
    "password",
    "clave",
    "pass",
    "pwd",
    "secret",
    "token",
    "accesstoken",
    "refreshtoken",
  ];
  if (lista.includes(k)) return true;
  return (
    k.includes("password") ||
    k.includes("contrasena") ||
    k.endsWith("clave") ||
    k.startsWith("clave")
  );
}

/** Texto para tabla resumen: no revela longitud ni contenido. */
function textoValorKV(clave, val) {
  if (esClaveSensible(clave)) return "••••••••";
  if (val == null) return "null";
  if (typeof val === "object") {
    if (esTimestampFirestore(val)) return formatearTimestampUi(val);
    try {
      const mostrable = serializarObjetoConFechasParaKV(val);
      return JSON.stringify(mostrable, null, 2);
    } catch {
      return safeStringify(val);
    }
  }
  return String(val);
}

/** Roles de respaldo si la colección `roles` aún no tiene documentos o no hay permiso de lectura. */
function rolesOperarioDisponibles() {
  return [
    "administrador",
    "operario",
    "conductor",
    "supervisor",
    "recolector",
    "bodega",
    "auxiliar",
  ];
}

function obtenerRolesParaSelect() {
  if (catalogoRolesFirestore.length > 0) return catalogoRolesFirestore;
  return rolesOperarioDisponibles().map((id) => ({
    id,
    label: etiquetaRolParaValor(id),
  }));
}

/** Etiqueta visible para un doc en `roles` (prioriza campos típicos del documento). */
function etiquetaRolDesdeDoc(docId, data) {
  const d = data && typeof data === "object" ? data : {};
  const s =
    d.etiqueta ??
    d.Etiqueta ??
    d.nombre ??
    d.label ??
    d.nombreDisplay ??
    d.titulo ??
    d.descripcion ??
    "";
  const t = String(s).trim();
  if (t) return t;
  return etiquetaRolParaValor(docId);
}

function esCampoRol(clave) {
  const k = String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  return k === "rol" || k === "role" || k === "tiporol";
}

function esNumeroTarjetaKey(clave) {
  const k = String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  return k === "numerotarjeta" || k === "uidtarjeta" || k === "uidnfc";
}

function esDocumentoOperadorKey(clave) {
  const k = String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  return k === "documentooperador";
}

/** Solo la clave `contraseña` / `contrasena` (no otros campos sensibles). */
function esContrasenaNombreKey(clave) {
  const k = String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  return k === "contraseña" || k === "contrasena";
}

function esEstadoKey(clave) {
  const k = String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  return k === "estado";
}

/** Oculto en formulario y resumen; el valor sigue en el documento al guardar (clave intacta). */
function campoOcultoUi(clave) {
  const k = String(clave ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  return k === "permisos";
}

function etiquetaRolParaValor(valorLista) {
  const r = String(valorLista);
  const pretty = {
    administrador: "Administrador",
    operario: "Operario",
    conductor: "Conductor",
    supervisor: "Supervisor",
    recolector: "Recolector",
    bodega: "Bodega",
    auxiliar: "Auxiliar",
  };
  return pretty[r] ?? r.charAt(0).toUpperCase() + r.slice(1);
}

/**
 * @param {HTMLSelectElement} sel
 * @param {string} valorActual
 */
function aplicarOpcionesRol(sel, valorActual) {
  const lista = obtenerRolesParaSelect();
  const act = String(valorActual ?? "").trim();
  const actNorm = act.toLowerCase();
  const enLista = lista.some((x) => x.id.toLowerCase() === actNorm);

  sel.innerHTML = "";

  const opt0 = document.createElement("option");
  opt0.value = "";
  opt0.textContent = "— Seleccionar rol —";
  sel.appendChild(opt0);

  if (act && !enLista) {
    const o = document.createElement("option");
    o.value = act;
    o.textContent = `${act} (valor actual)`;
    sel.appendChild(o);
  }

  for (const { id: rid, label } of lista) {
    const o = document.createElement("option");
    o.value = rid;
    o.textContent = label;
    sel.appendChild(o);
  }

  if (act && enLista) {
    const coincidencia = lista.find((x) => x.id.toLowerCase() === actNorm);
    sel.value = coincidencia ? coincidencia.id : act;
  } else if (act && !enLista) {
    sel.value = act;
  } else {
    sel.value = "";
  }
}

/**
 * @param {string} id
 * @param {string} valorActual
 */
function crearSelectRol(id, valorActual) {
  const sel = document.createElement("select");
  sel.id = id;
  sel.dataset.tipo = "string";
  sel.dataset.rolSelect = "true";
  aplicarOpcionesRol(sel, valorActual);
  return sel;
}

/** Actualiza opciones del desplegable de rol cuando llega el catálogo `roles`. */
function refrescarSelectRolDesdeFirestore() {
  const sel = /** @type {HTMLSelectElement | null} */ (
    document.querySelector("#usuarios-form-dynamic select[data-rol-select='true']")
  );
  if (!sel) return;
  aplicarOpcionesRol(sel, sel.value);
}

/**
 * Agrupa campos del operario para mostrarlos en bloques con título.
 * @param {string} clave
 * @returns {"identidad" | "lugar" | "acceso" | "sistema" | "otros"}
 */
function seccionParaClave(clave) {
  if (esClaveSensible(clave)) return "acceso";
  const k = String(clave ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/g, "n");
  if (/^(empresa|licencia|direccion|ciudad|sede|turno)$/.test(k)) return "lugar";
  if (k === "tarjetabloqueada") return "acceso";
  if (
    /^(rol|permiso|perfil|acceso|habilitado|nivel|tipo)$/.test(k) ||
    (k.includes("permiso") && k !== "permisos") ||
    k.includes("perfil")
  )
    return "acceso";
  if (
    /nombre|name|email|correo|telefono|tel|celular|movil|foto|photo|cedula|c[eé]dula|documento|direccion|ciudad|apellido|display|avatar|nombres|numerotarjeta/.test(
      k
    )
  )
    return "identidad";
  if (/uid|device|activo|locale|version|platform|firebase|zonahoraria|instal/.test(k))
    return "sistema";
  return "otros";
}

/**
 * @param {string} clave
 * @param {unknown} valor
 * @param {HTMLElement} gridParent contenedor con clase .form-grid
 */
function crearCampoDinamicoEn(clave, valor, gridParent) {
  const tipo = typeof valor;
  const id = inputIdParaClave(clave);

  const wrap = document.createElement("div");
  wrap.className = "form-campo";

  const label = document.createElement("label");
  label.htmlFor = id;
  label.textContent = etiquetaCampoOperario(clave);
  wrap.appendChild(label);

  let control = null;
  if (valor == null) {
    if (esCampoRol(clave)) {
      control = crearSelectRol(id, "");
    } else {
      const inp = document.createElement("input");
      inp.id = id;
      inp.placeholder = "null";
      inp.value = "";
      inp.dataset.tipo = "null";
      control = inp;
    }
  } else if (tipo === "boolean") {
    const sel = document.createElement("select");
    sel.id = id;
    sel.dataset.tipo = "boolean";
    const o1 = document.createElement("option");
    o1.value = "true";
    o1.textContent = "true";
    const o2 = document.createElement("option");
    o2.value = "false";
    o2.textContent = "false";
    sel.appendChild(o1);
    sel.appendChild(o2);
    sel.value = valor ? "true" : "false";
    control = sel;
  } else if (tipo === "number") {
    const inp = document.createElement("input");
    inp.id = id;
    inp.type = "number";
    inp.step = "any";
    inp.value = Number.isFinite(valor) ? String(valor) : "";
    inp.dataset.tipo = "number";
    control = inp;
  } else if (tipo === "string") {
    if (esCampoRol(clave) && !esClaveSensible(clave)) {
      control = crearSelectRol(id, String(valor));
    } else {
      const inp = document.createElement("input");
      inp.id = id;
      inp.value = String(valor);
      inp.dataset.tipo = "string";
      if (esClaveSensible(clave)) {
        inp.type = "password";
        inp.autocomplete = "new-password";
        inp.spellcheck = false;
      }
      control = inp;
    }
  } else if (tipo === "object" && esTimestampFirestore(valor)) {
    const inp = document.createElement("input");
    inp.id = id;
    inp.type = "datetime-local";
    inp.step = "1";
    inp.dataset.tipo = "firestore-timestamp";
    const ms = timestampAMillis(valor);
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) inp.value = fechaADatetimeLocal(d);
    control = inp;
  } else {
    const ta = document.createElement("textarea");
    ta.id = id;
    ta.className = "json-editor";
    ta.style.minHeight = "100px";
    ta.dataset.tipo = "json";
    ta.value = safeStringify(valor);
    control = ta;
    wrap.classList.add("form-span-full");
  }

  wrap.appendChild(control);
  adjuntarVistaFoto(wrap, control, clave);
  gridParent.appendChild(wrap);
}

function construirFormularioDinamicoDesdeData(d) {
  limpiarFormularioDinamico();
  const cont = $("usuarios-form-dynamic");
  if (!cont) return;

  const data = d && typeof d === "object" ? d : {};
  const claves = Object.keys(data).filter((k) => !campoOcultoUi(k));

  /** @type {Record<string, string[]>} */
  const porSeccion = { identidad: [], lugar: [], acceso: [], sistema: [], otros: [] };
  for (const k of claves) {
    const sec = seccionParaClave(k);
    porSeccion[sec].push(k);
  }

  const claveDocOpPar = claves.find((k) => esDocumentoOperadorKey(k));
  const clavePassPar = claves.find((k) => esContrasenaNombreKey(k));
  const hayParDocPass = !!(claveDocOpPar && clavePassPar);
  if (hayParDocPass) {
    for (const sid of SECCIONES_OPERARIO) {
      porSeccion[sid] = porSeccion[sid].filter(
        (x) => x !== claveDocOpPar && x !== clavePassPar
      );
    }
  }

  const claveRolPar = claves.find((k) => esCampoRol(k));
  const claveEstadoPar = claves.find((k) => esEstadoKey(k));
  const hayParRolEstado = !!(claveRolPar && claveEstadoPar);
  if (hayParRolEstado) {
    for (const sid of SECCIONES_OPERARIO) {
      porSeccion[sid] = porSeccion[sid].filter(
        (x) => x !== claveRolPar && x !== claveEstadoPar
      );
    }
  }
  if (claveRolPar) {
    for (const sid of SECCIONES_OPERARIO) {
      porSeccion[sid] = porSeccion[sid].filter((x) => !esCampoRol(x) || (!hayParRolEstado && x === claveRolPar));
    }
  }

  const claveFechaRegPar = claves.find((k) => normalizarNombreCampo(k) === "fecharegistro");
  const claveFechaUltPar = claves.find(
    (k) => normalizarNombreCampo(k) === "fechaultimaactividad"
  );
  const hayParFechasReg =
    !!(
      claveFechaRegPar &&
      claveFechaUltPar &&
      esTimestampFirestore(data[claveFechaRegPar]) &&
      esTimestampFirestore(data[claveFechaUltPar])
    );
  if (hayParFechasReg) {
    for (const sid of SECCIONES_OPERARIO) {
      porSeccion[sid] = porSeccion[sid].filter(
        (x) => x !== claveFechaRegPar && x !== claveFechaUltPar
      );
    }
  }

  const kNombre = claves.find((k) => esClaveCampoNombre(k));
  const kApellido =
    claves.find((k) => normalizarNombreCampo(k) === "apellido") ||
    claves.find((k) => normalizarNombreCampo(k) === "apellidos");
  const hayParNombreApellido = !!(kNombre && kApellido);
  if (hayParNombreApellido) {
    for (const sid of SECCIONES_OPERARIO) {
      porSeccion[sid] = porSeccion[sid].filter(
        (x) => x !== kNombre && x !== kApellido
      );
    }
  }

  const ordenSecciones = /** @type {const} */ ([
    ["identidad", "Identidad y contacto"],
    ["lugar", "Lugar"],
    ["acceso", "Acceso"],
    ["sistema", "Sistema / dispositivo"],
    ["otros", "Otros campos"],
  ]);

  for (const [id, titulo] of ordenSecciones) {
    let keys = porSeccion[id];
    const sinFilas = !keys?.length;
    if (
      sinFilas &&
      !(id === "acceso" && (hayParDocPass || hayParRolEstado)) &&
      !(id === "otros" && hayParFechasReg)
    )
      continue;
    if (!keys) keys = [];
    keys.sort((a, b) => a.localeCompare(b));

    const sec = document.createElement("section");
    sec.className = "form-seccion";
    sec.setAttribute("aria-label", titulo);

    const h = document.createElement("h4");
    h.className = "form-seccion-titulo";
    h.textContent = titulo;
    sec.appendChild(h);

    const grid = document.createElement("div");
    grid.className = "form-grid";
    sec.appendChild(grid);

    if (id === "identidad" && hayParNombreApellido && kNombre && kApellido) {
      const filaNa = document.createElement("div");
      filaNa.className = "form-fila-apellido-nombre";
      crearCampoDinamicoEn(kApellido, data[kApellido], filaNa);
      crearCampoDinamicoEn(kNombre, data[kNombre], filaNa);
      grid.appendChild(filaNa);
    }

    if (id === "acceso" && hayParRolEstado) {
      const filaRe = document.createElement("div");
      filaRe.className = "form-fila-rol-estado";
      crearCampoDinamicoEn(claveRolPar, data[claveRolPar], filaRe);
      crearCampoDinamicoEn(claveEstadoPar, data[claveEstadoPar], filaRe);
      grid.appendChild(filaRe);
    }

    if (id === "acceso" && hayParDocPass) {
      const fila = document.createElement("div");
      fila.className = "form-fila-doc-pass";
      crearCampoDinamicoEn(claveDocOpPar, data[claveDocOpPar], fila);
      crearCampoDinamicoEn(clavePassPar, data[clavePassPar], fila);
      grid.appendChild(fila);
    }

    if (id === "otros" && hayParFechasReg) {
      const filaF = document.createElement("div");
      filaF.className = "form-fila-fechas-reg";
      crearCampoDinamicoEn(claveFechaRegPar, data[claveFechaRegPar], filaF);
      crearCampoDinamicoEn(claveFechaUltPar, data[claveFechaUltPar], filaF);
      grid.appendChild(filaF);
    }

    for (const k of keys) crearCampoDinamicoEn(k, data[k], grid);

    cont.appendChild(sec);
  }
}

function leerValorCampo(clave, valorOriginal) {
  const id = inputIdParaClave(clave);
  const el = $(id);
  if (!el) return valorOriginal;

  const tipo = el.dataset.tipo;
  const raw = String(el.value ?? "");

  if (tipo === "null") return raw.trim() ? raw : null;
  if (tipo === "boolean") return raw === "true";
  if (tipo === "number") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : valorOriginal;
  }
  if (tipo === "string") return raw;
  if (tipo === "firestore-timestamp") {
    const ts = datetimeLocalATimestamp(raw);
    return ts != null ? ts : valorOriginal;
  }
  if (tipo === "json") {
    try {
      return JSON.parse(raw || "null");
    } catch {
      // Si el JSON del campo está inválido, no rompemos: conservamos el original.
      return valorOriginal;
    }
  }
  return raw;
}

function dataDesdeFormularioRespetandoClaves() {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const k of clavesOriginales) {
    out[k] = leerValorCampo(k, dataOriginal ? dataOriginal[k] : undefined);
  }
  return out;
}

function docSeleccionado() {
  if (!idSeleccionado) return null;
  return operadoresDocs.find((d) => d.id === idSeleccionado) || null;
}

/** Contraseña estándar: 1ª letra del nombre en mayúscula + solo dígitos del documento/cédula. */
function primeraLetraNombreMayusDesdeOperador(d) {
  const nom = nombreCompletoOperario(d || {});
  if (!nom) return "";
  const palabra = nom.split(/\s+/).filter(Boolean)[0] || nom;
  const c = palabra.charAt(0);
  return c ? c.toUpperCase() : "";
}

function digitosDocumentoDesdeOperador(d) {
  const preferidas = [
    "cedula",
    "Cedula",
    "cédula",
    "Cédula",
    "documento",
    "Documento",
    "numeroDocumento",
    "numero_documento",
    "dni",
    "DNI",
    "identificacion",
    "identificación",
    "cc",
    "nit",
    "NIT",
    "CI",
  ];
  if (d && typeof d === "object") {
    for (const k of preferidas) {
      if (!Object.prototype.hasOwnProperty.call(d, k)) continue;
      const s = String(d[k] ?? "").replace(/\D/g, "");
      if (s.length > 0) return s;
    }
    for (const [k, v] of Object.entries(d)) {
      if (typeof v !== "string" && typeof v !== "number") continue;
      if (!/(ced|doc|ident|dni|nit|^cc$|c[eé]dula)/i.test(k)) continue;
      const s = String(v).replace(/\D/g, "");
      if (s.length > 0) return s;
    }
  }
  return "";
}

/** @param {Record<string, unknown>} d */
function resultadoContrasenaNormaApp(d) {
  const letra = primeraLetraNombreMayusDesdeOperador(d);
  const nums = digitosDocumentoDesdeOperador(d);
  if (!letra || !nums) {
    return {
      password: "",
      error: !letra && !nums
        ? "Faltan nombre y documento/cédula en el operario."
        : !letra
          ? "Falta el nombre (primera letra)."
          : "Falta número de documento o cédula.",
    };
  }
  const password = letra + nums;
  if (password.length < 6) {
    return {
      password,
      error:
        "Menos de 6 caracteres (mínimo Firebase). Completa el documento en el perfil.",
    };
  }
  return { password, error: "" };
}

let ultimaClaveNormaGenerada = "";

function obtenerDatosOperarioParaClave() {
  if (!idSeleccionado) return null;
  try {
    if (clavesOriginales.length) return dataDesdeFormularioRespetandoClaves();
  } catch {
    /* sin formulario */
  }
  if (dataOriginal && typeof dataOriginal === "object") return { ...dataOriginal };
  const snap = docSeleccionado();
  return snap ? { ...(snap.data() || {}) } : {};
}

function actualizarPanelClaveNorma() {
  const preview = $("usuarios-alertas-clave-preview");
  const aviso = $("usuarios-alertas-clave-aviso");
  ultimaClaveNormaGenerada = "";
  if (!preview || !aviso) return;
  const d = obtenerDatosOperarioParaClave();
  if (!idSeleccionado) {
    preview.textContent = "—";
    if (preview instanceof HTMLElement) preview.removeAttribute("title");
    aviso.textContent = "Selecciona operario.";
    return;
  }
  if (!d || !Object.keys(d).length) {
    preview.textContent = "—";
    if (preview instanceof HTMLElement) preview.removeAttribute("title");
    aviso.textContent = "Cargando perfil…";
    return;
  }
  const { password, error } = resultadoContrasenaNormaApp(d);
  if (!password) {
    preview.textContent = "—";
    if (preview instanceof HTMLElement) preview.removeAttribute("title");
    aviso.textContent = error || "No se pudo calcular.";
    return;
  }
  ultimaClaveNormaGenerada = password;
  preview.textContent = password;
  if (preview instanceof HTMLElement) {
    preview.title = error ? String(error) : "Norma: 1ª letra del nombre + dígitos del documento";
  }
  aviso.textContent = error
    ? error
    : "¿Aplicar usuario (ID) y contraseña norma al acceso superior?";
}

function descartarRestablecimientoClave() {
  ultimaClaveNormaGenerada = "";
  const preview = $("usuarios-alertas-clave-preview");
  const aviso = $("usuarios-alertas-clave-aviso");
  if (preview) {
    preview.textContent = "—";
    if (preview instanceof HTMLElement) preview.removeAttribute("title");
  }
  if (aviso) aviso.textContent = "Restablecimiento descartado.";
}

function renderKV(data) {
  const tbody = $("usuarios-kv");
  if (!tbody) return;
  const entries = Object.entries(data || {})
    .filter(([k]) => !campoOcultoUi(k))
    .sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) {
    tbody.innerHTML =
      '<tr><td class="kv-key">—</td><td class="kv-val">Sin datos (documento vacío o no existe)</td></tr>';
    return;
  }
  tbody.innerHTML = entries
    .map(([k, v]) => {
      const val = textoValorKV(k, v);
      const nombreClave = etiquetaCampoOperario(k);
      const escK = nombreClave.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const escV = val.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<tr><td class="kv-key">${escK}</td><td class="kv-val">${escV}</td></tr>`;
    })
    .join("");
}

async function cargarEnUIDesdeDoc() {
  actualizarBotonOpcionesGeneral();
  const meta = $("usuarios-meta");
  const estado = $("usuarios-estado");
  const btnEliminar = $("usuarios-btn-eliminar");
  const btnGuardar = $("usuarios-btn-guardar");
  const btnActualizar = $("usuarios-btn-actualizar");

  if (!idSeleccionado) {
    dataOriginal = null;
    clavesOriginales = [];
    limpiarFormularioDinamico();
    setPreviewFotoDesdeData({});
    renderKV({});
    if (!borradorNuevoOperario) {
      const filaId = $("usuarios-fila-doc-nuevo");
      if (filaId) filaId.hidden = true;
    }
    setTexto(meta, "Sin operario seleccionado.");
    setTexto(estado, "");
    if (btnEliminar) btnEliminar.disabled = true;
    if (btnGuardar) btnGuardar.disabled = false;
    if (btnActualizar) btnActualizar.disabled = true;
    try {
      sessionStorage.removeItem(STORAGE_OPERARIO_ID);
    } catch (_) {}
    return;
  }

  mostrarError("");
  setTexto(estado, "Cargando perfil desde servidor…");
  const refDoc = doc(db, COLECCION, idSeleccionado);
  /** @type {Record<string, unknown> | null} */
  let data = null;
  try {
    const srv = await getDocFromServer(refDoc);
    if (srv.exists()) data = srv.data() || {};
  } catch (e) {
    console.warn("usuarios: getDocFromServer al abrir perfil", e);
  }
  if (data == null) {
    try {
      const loc = await getDoc(refDoc);
      if (loc.exists()) data = loc.data() || {};
    } catch (e2) {
      console.warn("usuarios: getDoc caché al abrir perfil", e2);
    }
  }
  if (data == null) {
    const snapLista = docSeleccionado();
    data = snapLista ? snapLista.data() || {} : {};
    if (!Object.keys(data).length) {
      setTexto(estado, "No se pudo leer el documento (permisos o red).");
      return;
    }
  }

  data = await abrirCampos(await asegurarCamposPerfil(idSeleccionado, data));
  dataOriginal = data;
  clavesOriginales = Object.keys(dataOriginal || {});
  construirFormularioDinamicoDesdeData(dataOriginal);
  setPreviewFotoDesdeData(dataOriginal);
  renderKV(data);
  mostrarIdFirestoreEnCampos(idSeleccionado);
  setTexto(meta, `ID: ${idSeleccionado}`);
  setTexto(estado, `Cargado: ${new Date().toLocaleString("es-ES")}`);

  try {
    sessionStorage.setItem(STORAGE_OPERARIO_ID, idSeleccionado);
  } catch (_) {}

  if (btnEliminar) btnEliminar.disabled = false;
  if (btnGuardar) btnGuardar.disabled = false;
  if (btnActualizar) btnActualizar.disabled = false;

  if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
}

/** Tras guardar: mismo operario, datos leídos del servidor (foto y tabla visibles al instante). */
async function refrescarOperarioDesdeServidor(lineaEstado) {
  if (!idSeleccionado) return;
  const refDoc = doc(db, COLECCION, idSeleccionado);
  let snap;
  try {
    snap = await getDocFromServer(refDoc);
  } catch (e) {
    console.warn("usuarios: refrescar operario, uso caché", e);
    snap = await getDoc(refDoc);
  }
  if (!snap.exists()) {
    mostrarError("El documento ya no existe en Firestore.");
    return;
  }
  const fresh = await abrirCampos(await asegurarCamposPerfil(idSeleccionado, snap.data() || {}));
  dataOriginal = fresh;
  clavesOriginales = Object.keys(fresh);
  construirFormularioDinamicoDesdeData(fresh);
  setPreviewFotoDesdeData(fresh);
  renderKV(fresh);
  mostrarIdFirestoreEnCampos(idSeleccionado);
  setTexto($("usuarios-meta"), `ID: ${idSeleccionado}`);
  if (lineaEstado != null) setTexto($("usuarios-estado"), lineaEstado);

  if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
}

function etiquetaSeleccionActualUsuario() {
  const op = operadoresOpciones.find((o) => o.id === idSeleccionado);
  return op ? op.label : "";
}

/** Texto que debe verse en el buscador cuando hay operario elegido (evita campo vacío tras click con filtro vacío). */
function textoBusquedaParaOperarioSeleccionadoUsuario() {
  if (!idSeleccionado) return "";
  const et = String(etiquetaSeleccionActualUsuario() || "").trim();
  return et || idSeleccionado;
}

function cerrarSugerenciasUsuario() {
  const ul = $("usuarios-operario-sugerencias");
  const inp = $("usuarios-operario-busqueda");
  if (ul) {
    ul.hidden = true;
    ul.innerHTML = "";
  }
  if (inp) inp.setAttribute("aria-expanded", "false");
  comboUsuarioIndiceActivo = -1;
}

function filtrosOpcionesUsuario(raw) {
  const q = textoNormBusqueda(raw);
  return operadoresOpciones.filter((o) => {
    if (!pasaFiltroGeneral(o.data || {}, o.id)) return false;
    if (!q) return true;
    return textoNormBusqueda(o.label).includes(q) || textoNormBusqueda(o.id).includes(q);
  });
}

function pintarSugerenciasUsuario(candidatos) {
  const ul = $("usuarios-operario-sugerencias");
  const inp = $("usuarios-operario-busqueda");
  if (!ul) return;
  ul.innerHTML = "";
  comboUsuarioIndiceActivo = candidatos.length ? 0 : -1;
  for (let i = 0; i < candidatos.length; i++) {
    const row = candidatos[i];
    const li = document.createElement("li");
    li.role = "option";
    li.dataset.id = row.id;
    li.textContent = row.label;
    li.tabIndex = -1;
    if (i === 0) li.setAttribute("aria-selected", "true");
    ul.appendChild(li);
  }
  const mostrar = candidatos.length > 0;
  ul.hidden = !mostrar;
  if (inp) inp.setAttribute("aria-expanded", mostrar ? "true" : "false");
}

/** @param {boolean} [forzar] Si es true, escribe aunque el input esté enfocado (p. ej. tras Guardar/Actualizar). */
function sincronizarTextoBusquedaUsuario(forzar = false) {
  const inp = $("usuarios-operario-busqueda");
  if (!inp || (!forzar && comboUsuarioEnfocado)) return;
  inp.value = textoBusquedaParaOperarioSeleccionadoUsuario();
}

/** Sin operario: vacía búsqueda, formulario y resumen (Firestore `cargarEnUIDesdeDoc` con id null). */
async function limpiarSeleccionOperarioUsuario() {
  establecerBorradorNuevoOperarioUi(false);
  idSeleccionado = null;
  const sel = $("usuarios-operario-select");
  if (sel) sel.value = "";
  const inpBusq = $("usuarios-operario-busqueda");
  if (inpBusq && !comboUsuarioEnfocado) inpBusq.value = "";
  mostrarError("");
  cerrarSugerenciasUsuario();
  await cargarEnUIDesdeDoc();
  if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
}

function commitSeleccionOperarioUsuario(idDoc) {
  establecerBorradorNuevoOperarioUi(false);
  idSeleccionado = idDoc || null;
  const sel = $("usuarios-operario-select");
  if (idDoc) asegurarOpcionEnSelectOperarios(idDoc);
  if (sel) sel.value = idDoc || "";
  mostrarError("");
  try {
    if (idDoc) sessionStorage.setItem(STORAGE_OPERARIO_ID, idDoc);
    else sessionStorage.removeItem(STORAGE_OPERARIO_ID);
  } catch (_) {}
  cerrarSugerenciasUsuario();
  const inpBusq = $("usuarios-operario-busqueda");
  if (inpBusq && idDoc && !inpBusq.value.trim()) {
    inpBusq.value = textoBusquedaParaOperarioSeleccionadoUsuario();
  }
  void cargarEnUIDesdeDoc().then(() => {
    if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
  });
}

function destacarOpcionUsuario(nuevaIdx, candidatos) {
  const ul = $("usuarios-operario-sugerencias");
  if (!ul?.children?.length || nuevaIdx < 0 || nuevaIdx >= candidatos.length) return;
  comboUsuarioIndiceActivo = nuevaIdx;
  [...ul.children].forEach((node, idx) => {
    node.toggleAttribute("aria-selected", idx === nuevaIdx);
  });
  ul.children[nuevaIdx].scrollIntoView({ block: "nearest" });
}

function setupComboBusquedaUsuarios() {
  const inp = $("usuarios-operario-busqueda");
  const ul = $("usuarios-operario-sugerencias");
  if (!inp || !ul) return;

  const candidatosParaEvento = () => filtrosOpcionesUsuario(inp.value);

  inp.addEventListener("focus", () => {
    comboUsuarioEnfocado = true;
    if (comboUsuarioBlurTimer) clearTimeout(comboUsuarioBlurTimer);
    comboUsuarioBlurTimer = null;
    if (vistaGeneral === "listado") {
      cerrarSugerenciasUsuario();
      pintarListaGeneral();
      return;
    }
    pintarSugerenciasUsuario(candidatosParaEvento());
  });

  inp.addEventListener("input", () => {
    if (vistaGeneral === "listado") {
      cerrarSugerenciasUsuario();
      pintarListaGeneral();
      return;
    }
    pintarSugerenciasUsuario(candidatosParaEvento());
  });

  inp.addEventListener("keydown", (e) => {
    if (ul.hidden) {
      if (e.key === "Escape") cerrarSugerenciasUsuario();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      cerrarSugerenciasUsuario();
      if (inp.value.trim() === "") {
        void limpiarSeleccionOperarioUsuario();
      }
      return;
    }
    const cands = candidatosParaEvento();
    if (!cands.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const n = Math.min(comboUsuarioIndiceActivo + 1, cands.length - 1);
      destacarOpcionUsuario(Math.max(n, 0), cands);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const n = comboUsuarioIndiceActivo <= 0 ? cands.length - 1 : comboUsuarioIndiceActivo - 1;
      destacarOpcionUsuario(n, cands);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const idx = comboUsuarioIndiceActivo >= 0 ? comboUsuarioIndiceActivo : 0;
      const idSel = cands[idx]?.id;
      if (idSel) commitSeleccionOperarioUsuario(idSel);
    }
  });

  inp.addEventListener("blur", () => {
    if (comboUsuarioBlurTimer) clearTimeout(comboUsuarioBlurTimer);
    comboUsuarioBlurTimer = setTimeout(() => {
      comboUsuarioEnfocado = false;
      comboUsuarioBlurTimer = null;
      cerrarSugerenciasUsuario();
      const v = inp.value.trim();
      if (vistaGeneral === "listado") return;
      if (v === "") {
        void limpiarSeleccionOperarioUsuario();
      }
    }, 180);
  });

  ul.addEventListener("mousedown", (ev) => {
    const li = ev.target.closest("li[data-id]");
    if (!li) return;
    ev.preventDefault();
    commitSeleccionOperarioUsuario(li.dataset.id ?? "");
    inp.blur();
  });
}

function llenarSelect(docs) {
  const sel = $("usuarios-operario-select");
  const inpBusq = $("usuarios-operario-busqueda");
  if (!sel) return;

  const prev = idSeleccionado;
  sel.innerHTML = "";
  operadoresOpciones = [];

  if (!docs.length) {
    const o = document.createElement("option");
    o.value = "";
    o.textContent = "(sin operarios en operators)";
    sel.appendChild(o);
    sel.disabled = true;
    if (inpBusq) {
      inpBusq.disabled = true;
      inpBusq.value = "";
      inpBusq.placeholder = "Sin operarios en Firestore";
    }
    refrescarOpcionesFiltroRol();
    pintarListaGeneral();
    if (fichaAlEntrar) return;
    idSeleccionado = null;
    cerrarSugerenciasUsuario();
    void cargarEnUIDesdeDoc();
    refrescarOpcionesFiltroRol();
    pintarListaGeneral();
    return;
  }

  sel.disabled = false;
  if (inpBusq) {
    inpBusq.disabled = false;
    if (vistaGeneral !== "listado") inpBusq.placeholder = "Nombre, rol, tarjeta o ID…";
  }

  operadoresOpciones = docs.map((d) => ({
    id: d.id,
    label: etiquetaOperador(d.data(), d.id),
    data: d.data() || {},
  }));
  operadoresOpciones.sort((a, b) =>
    a.label.localeCompare(b.label, "es", { sensitivity: "base" })
  );

  if (!operadoresOpciones.length) {
    const vacio = document.createElement("option");
    vacio.value = "";
    vacio.textContent = "(sin operarios en operators)";
    sel.appendChild(vacio);
  }

  for (const row of operadoresOpciones) {
    const o = document.createElement("option");
    o.value = row.id;
    o.textContent = row.label;
    sel.appendChild(o);
  }

  /** ID efectivo: el que ya está en pantalla, o la ficha pedida al entrar desde Mi ficha. */
  let nuevoId = null;
  if (prev && docs.some((x) => x.id === prev)) {
    const hallado = docs.find((x) => x.id === prev);
    nuevoId = hallado ? prev : null;
  } else if (!prev && fichaAlEntrar) {
    const pedido = fichaAlEntrar;
    const hallado =
      docs.find((x) => x.id === pedido) ||
      docs.find((x) => x.id.toLowerCase() === pedido.toLowerCase());
    if (hallado) nuevoId = hallado.id;
  }

  if (nuevoId == null) {
    idSeleccionado = null;
    sel.value = "";
    if (inpBusq && !comboUsuarioEnfocado && vistaGeneral !== "listado") inpBusq.value = "";
    cerrarSugerenciasUsuario();
    if (fichaAlEntrar) {
      fichaAlEntrar = "";
      setTexto($("usuarios-estado"), "No encontramos esa ficha en operators.");
      void modoNuevo();
    }
    if (prev != null) {
      void limpiarSeleccionOperarioUsuario();
    }
    refrescarOpcionesFiltroRol();
    pintarListaGeneral();
    return;
  }

  idSeleccionado = nuevoId;
  sel.value = nuevoId;
  /* Solo sustituimos el texto del filtro por la etiqueta cuando cambia el operario elegido,
   * no en cada snapshot (así persiste lo que el usuario escribió al filtrar). */
  if (!comboUsuarioEnfocado && prev !== nuevoId && vistaGeneral !== "listado") sincronizarTextoBusquedaUsuario();

  /* No recargar el formulario en cada snapshot: el listado puede ir un paso atrás
   * (caché) y borraría una foto recién guardada o cambios sin guardar en pantalla.
   * Solo recargamos si cambió el operario seleccionado (p. ej. borrado o primera carga). */
  if (prev !== nuevoId) {
    const abrirFicha = Boolean(fichaAlEntrar);
    fichaAlEntrar = "";
    void cargarEnUIDesdeDoc().then(() => {
      if (!abrirFicha) return;
      document.getElementById("usuarios-form-dynamic")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
  refrescarOpcionesFiltroRol();
  pintarListaGeneral();
}

function tomarFichaAlEntrar() {
  try {
    const pedir = sessionStorage.getItem(STORAGE_DESDE_FICHA) === "1";
    const id = sessionStorage.getItem(STORAGE_OPERARIO_ID) || "";
    sessionStorage.removeItem(STORAGE_DESDE_FICHA);
    return pedir ? id : "";
  } catch {
    return "";
  }
}

async function modoNuevo() {
  const inpBusq = $("usuarios-operario-busqueda");
  if (inpBusq) {
    inpBusq.disabled = false;
    inpBusq.placeholder = "Nombre, rol, tarjeta o ID…";
  }
  mostrarError("");
  await limpiarSeleccionOperarioUsuario();

  const planta = datosPlantillaNuevoOperario();
  dataOriginal = planta;
  clavesOriginales = Object.keys(planta);
  construirFormularioDinamicoDesdeData(planta);
  renderKV(planta);
  setPreviewFotoDesdeData(planta, "");

  establecerBorradorNuevoOperarioUi(true);
  actualizarIdDocNuevoSiBorrador();

  requestAnimationFrame(() => {
    const nomIn = $(inputIdParaClave("nombre"));
    const idIn = $("usuarios-nuevo-doc-id");
    if (nomIn instanceof HTMLElement && typeof nomIn.focus === "function") nomIn.focus();
    else if (idIn instanceof HTMLElement && typeof idIn.focus === "function") idIn.focus();
  });

  setTexto($("usuarios-meta"), "Nuevo operario · ID propuesto desde nombre, apellido y cédula");
  setTexto(
    $("usuarios-estado"),
    `Borrador: el campo ID se arma solo (${PREFIJO_ID_AUTOGENERADO_OPERARIO} + iniciales + 3 dígitos de cédula). Revisa y pulsa «Crear operario». Para acceso con correo/clave también «Registrar acceso».`
  );
  $("usuarios-btn-eliminar") && ($("usuarios-btn-eliminar").disabled = true);
  $("usuarios-btn-actualizar") && ($("usuarios-btn-actualizar").disabled = true);

  if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
}

function requiereSesionParaEscribir() {
  if (auth.currentUser) return true;
  mostrarError(
    "Inicia sesión arriba (Entrar, Google o Registrar acceso). Sin sesión, Firestore suele rechazar guardar."
  );
  setTexto($("usuarios-estado"), "Sesión requerida para guardar.");
  return false;
}

async function guardarReemplazar() {
  mostrarError("");
  try {
    if (!requiereSesionParaEscribir()) return;
    const data = dataDesdeFormularioRespetandoClaves();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Los datos deben ser un objeto.");
    }

    if (borradorNuevoOperario && !idSeleccionado) {
      const nid = textoIdNuevoOperarioForm();
      if (!nid) {
        throw new Error('Escribe un ID para el nuevo documento (campo «ID nuevo en Firestore», ej. Op001).');
      }
      if (!idDocumentoOperatorsValido(nid)) {
        throw new Error(
          "El ID solo puede tener letras, números, guión bajo o guión (sin espacios ni barras)."
        );
      }
      const refNuevo = doc(db, COLECCION, nid);
      let snapExiste = null;
      try {
        snapExiste = await getDocFromServer(refNuevo);
      } catch {
        snapExiste = await getDoc(refNuevo);
      }
      if (snapExiste?.exists()) {
        throw new Error(`Ya existe ${COLECCION}/${nid}. Elige otro ID o selecciónalo en la lista.`);
      }
      if (!String(data.documentoOperador || "").trim()) data.documentoOperador = nid;
      const creado = await cerrarCampos(
        conVigenciaSiUsuario(
          completarPerfilOperario(unificarRolEnDatos(data, dataOriginal), nid),
          null
        )
      );
      await setDoc(refNuevo, creado, { merge: false });
      await waitForPendingWrites(db);
      anunciarRolOperador(nid, leerRolOperador(creado));
      await reflejarRolEnTarjeta(nid, creado);
      establecerBorradorNuevoOperarioUi(false);
      idSeleccionado = nid;
      try {
        sessionStorage.setItem(STORAGE_OPERARIO_ID, nid);
      } catch (_) {}
      asegurarOpcionEnSelectOperarios(nid);
      const selPost = /** @type {HTMLSelectElement | null} */ ($("usuarios-operario-select"));
      if (selPost) selPost.value = nid;
      mostrarError("");
      cerrarSugerenciasUsuario();
      const inpBusqPost = $("usuarios-operario-busqueda");
      if (inpBusqPost && !inpBusqPost.value.trim()) {
        inpBusqPost.value = textoBusquedaParaOperarioSeleccionadoUsuario();
      }
      await cargarEnUIDesdeDoc();
      setTexto(
        $("usuarios-estado"),
        `Operario nuevo creado en ${COLECCION}/${nid}. Puedes «Registrar acceso» si debe entrar con correo/clave.`
      );
      sincronizarTextoBusquedaUsuario(true);
      if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
      return;
    }

    // Documento ya existente: reemplazo total sin claves nuevas respecto al formulario.
    if (!idSeleccionado) {
      throw new Error("Selecciona un operario o pulsa «Nuevo», escribe un ID del documento y crea desde el borrador.");
    }
    const payload = unificarRolEnDatos(data, dataOriginal);
    const destino = await guardarEnIdFirestore(payload, false);
    await waitForPendingWrites(db);
    anunciarRolOperador(destino, leerRolOperador(payload));
    await reflejarRolEnTarjeta(destino, payload);
    await refrescarOperarioDesdeServidor(
      `Guardado (reemplazar) en ${COLECCION}/${destino} · sincronizado`
    );
    sincronizarTextoBusquedaUsuario(true);
  } catch (e) {
    console.error(e);
    mostrarError(e?.message || String(e));
  }
}

async function actualizarMerge() {
  mostrarError("");
  try {
    if (!requiereSesionParaEscribir()) return;
    if (borradorNuevoOperario) {
      throw new Error("En borrador «Nuevo» usa «Crear operario» primero; el merge sirve cuando ya existe el documento.");
    }
    if (!idSeleccionado) throw new Error("Selecciona un operario para actualizar (merge).");
    let data = unificarRolEnDatos(dataDesdeFormularioRespetandoClaves(), dataOriginal);
    data = sanearPayloadMergeOperador(data);
    const destino = await guardarEnIdFirestore(data, true);
    await waitForPendingWrites(db);
    anunciarRolOperador(destino, leerRolOperador(data));
    await reflejarRolEnTarjeta(destino, data);
    await refrescarOperarioDesdeServidor(
      `Actualizado (merge) en ${COLECCION}/${destino} · sincronizado`
    );
    sincronizarTextoBusquedaUsuario(true);
  } catch (e) {
    console.error(e);
    mostrarError(e?.message || String(e));
  }
}

async function eliminarDoc() {
  mostrarError("");
  const estado = $("usuarios-estado");
  try {
    if (!requiereSesionParaEscribir()) return;
    if (!idSeleccionado) throw new Error("No hay operario seleccionado.");
    const ok = confirm(
      `¿Eliminar definitivamente ${COLECCION}/${idSeleccionado} y sus registros ligados (tarjeta, transporte y foto)?`
    );
    if (!ok) return;
    const idBorrar = idSeleccionado;
    const dataBorrar = operadoresDocs.find((d) => d.id === idBorrar)?.data() || {};
    await eliminarPerfilCompleto(idBorrar, dataBorrar);
    setTexto(estado, `Eliminado: ${COLECCION}/${idBorrar} y sus registros ligados.`);
  } catch (e) {
    console.error(e);
    mostrarError(e?.message || String(e));
  }
}

/** @param {Record<string, unknown>} data */
function fechaAlertaMs(data) {
  const d = data || {};
  const ts =
    d.creadoEn ??
    d.createdAt ??
    d.fecha ??
    d.timestamp ??
    d.actualizadoEn ??
    d.enviadoEn;
  if (ts && typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts === "number" && Number.isFinite(ts)) return ts;
  if (typeof ts === "object" && ts != null && "seconds" in ts) {
    const s = Number(/** @type {{ seconds?: number }} */ (ts).seconds);
    if (Number.isFinite(s)) return s * 1000;
  }
  return 0;
}

/** @param {Record<string, unknown>} data */
function esAlertaLeida(data) {
  const d = data || {};
  const v = d.leida ?? d.leido ?? d.read ?? d.visto;
  return v === true || v === "true" || v === 1;
}

/** @param {Record<string, unknown>} data */
function tituloAlerta(data) {
  const d = data || {};
  const t = String(
    d.titulo ?? d.title ?? d.asunto ?? d.tipo ?? ""
  ).trim();
  return t || "Alerta";
}

/** @param {Record<string, unknown>} data */
function textoAlerta(data) {
  const d = data || {};
  const tx = String(
    d.mensaje ??
      d.message ??
      d.texto ??
      d.text ??
      d.cuerpo ??
      d.body ??
      d.descripcion ??
      d.detalle ??
      ""
  ).trim();
  return tx || "(sin texto de mensaje)";
}

/** @param {import("firebase/firestore").QueryDocumentSnapshot[]} docs */
function actualizarBadgeAlertas(docs) {
  const badgeNav = document.getElementById("repdimar-nav-alertas-badge");
  let n = 0;
  for (const snap of docs) {
    if (!esAlertaLeida(snap.data() || {})) n++;
  }
  const aplicar = (/** @type {HTMLElement | null} */ el) => {
    if (!el) return;
    if (n > 0) {
      el.hidden = false;
      el.textContent = n > 99 ? "99+" : String(n);
      el.title = `${n} sin leer`;
    } else {
      el.hidden = true;
      el.textContent = "0";
      el.title = "";
    }
  };
  aplicar(badgeNav);
}

/** Coloca el panel de alertas junto al botón del menú superior (mismo ancla en todas las páginas con nav). */
function posicionarAlertasPopoverJuntoNavbar() {
  const pop = $("usuarios-alertas-popover");
  const anchor = document.getElementById("repdimar-nav-alertas-btn");
  if (!pop || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const ancho = Math.min(340, window.innerWidth - 16);
  let left = rect.right - ancho;
  if (left < 8) left = 8;
  if (left + ancho > window.innerWidth - 8) left = Math.max(8, window.innerWidth - ancho - 8);
  let top = rect.bottom + 6;
  pop.style.width = `${ancho}px`;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  const ph = pop.offsetHeight || 360;
  if (top + ph > window.innerHeight - 8) {
    top = Math.max(8, rect.top - ph - 6);
    pop.style.top = `${top}px`;
  }
}

/** @param {boolean} abierto */
function setAlertasPanelAbierto(abierto) {
  const pop = $("usuarios-alertas-popover");
  const navBtn = document.getElementById("repdimar-nav-alertas-btn");
  if (pop) {
    pop.classList.toggle("is-open", abierto);
    pop.setAttribute("aria-hidden", abierto ? "false" : "true");
  }
  if (navBtn) {
    navBtn.setAttribute("aria-expanded", abierto ? "true" : "false");
  }
  if (abierto) {
    requestAnimationFrame(() => posicionarAlertasPopoverJuntoNavbar());
  }
}

/** Texto corto para tarjetas compactas (tooltip lleva el texto completo). */
function truncarTextoUi(s, max) {
  const t = String(s ?? "").trim();
  if (t.length <= max) return t;
  return t.slice(0, Math.max(0, max - 1)) + "…";
}

function renderListaAlertas(docs) {
  pintarPanelAlertas(docs);
}

function suscribirAlertas() {
  try {
    onSnapshot(
      collection(db, COLECCION_ALERTAS),
      (snap) => {
        alertasDocs = snap.docs;
        renderListaAlertas(snap.docs);
        void (async () => {
          await fundirSolicitudEnProceso(snap.docs);
          await ignorarSolicitudesRepetidas(snap.docs);
          await depurarAlertasRevisadas(snap.docs);
        })();
        pintarListaUsuariosRol();
        void ejecutarAprobacionesProgramadas();
      },
      (err) => {
        console.error("alertas:", err);
        actualizarBadgeAlertas([]);
        const el = $("usuarios-alertas-estado");
        if (el) {
          el.textContent = `No se pudo leer "${COLECCION_ALERTAS}": ${err?.message || err}. Revisa reglas de Firestore.`;
        }
      }
    );

  } catch (e) {
    console.error(e);
    actualizarBadgeAlertas([]);
    const el = $("usuarios-alertas-estado");
    if (el) el.textContent = e?.message || String(e);
  }
}

function suscribirRoles() {
  try {
    onSnapshot(
      collection(db, COLECCION_ROLES),
      (snap) => {
        catalogoRolesFirestore = snap.docs
          .map((d) => ({
            id: d.id,
            label: etiquetaRolDesdeDoc(d.id, d.data()),
          }))
          .sort((a, b) => a.label.localeCompare(b.label, "es"));
        refrescarSelectRolDesdeFirestore();
      },
      (err) => {
        console.error("roles:", err);
      }
    );
  } catch (e) {
    console.error(e);
  }
}

function suscribirOperadores() {
  try {
    onSnapshot(
      collection(db, COLECCION),
      (snap) => {
        operadoresDocs = snap.docs;
        llenarSelect(operadoresDocs);
        pintarListaUsuariosRol();
        void depurarUsuariosVencidos(operadoresDocs);
        void ejecutarAprobacionesProgramadas();
      },
      (err) => {
        console.error("operators:", err);
        operadoresDocs = [];
        llenarSelect([]);
        mostrarError(
          `No se pudo leer la colección "${COLECCION}": ${err?.message || err}. Revisa reglas de Firestore.`
        );
      }
    );
  } catch (e) {
    console.error(e);
    mostrarError(e?.message || String(e));
  }
}

function init() {
  advertirSiOrigenFile();

  onAuthStateChanged(auth, () => actualizarBarraAuth());
  actualizarBarraAuth();
  $("usuarios-auth-login")?.addEventListener("click", () => void iniciarSesionEmail());
  $("usuarios-auth-google")?.addEventListener("click", () => void iniciarSesionGoogle());
  $("usuarios-auth-registrar")?.addEventListener("click", () => void registrarAccesoAuthDesdePanel());
  $("usuarios-auth-password")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void iniciarSesionEmail();
  });
  $("usuarios-auth-email")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void iniciarSesionEmail();
  });
  for (const id of ["usuarios-auth-logout", "auth-portal-logout"]) {
    $(id)?.addEventListener("click", async () => {
      try {
        authPortalMarcarSesionPersistida(false);
        await signOut(auth);
        mostrarError("");
        setTexto($("usuarios-estado"), "Sesión cerrada.");
      } catch (err) {
        console.error(err);
        mostrarError(err?.message || String(err));
      }
    });
  }

  const btnNuevo = $("usuarios-btn-nuevo");
  const btnGuardar = $("usuarios-btn-guardar");
  const btnActualizar = $("usuarios-btn-actualizar");
  const btnEliminar = $("usuarios-btn-eliminar");

  setupComboBusquedaUsuarios();

  $("usuarios-tab-operarios")?.addEventListener("click", () => aplicarPestana("general"));
  $("usuarios-tab-usuarios")?.addEventListener("click", () => aplicarPestana("usuarios"));
  $("usuarios-opciones-abrir")?.addEventListener("click", () => abrirOpcionesUsuario(""));
  $("usuarios-opciones-cerrar")?.addEventListener("click", cerrarOpcionesUsuario);
  $("usuarios-opciones-cancelar")?.addEventListener("click", cerrarOpcionesUsuario);
  $("usuarios-opciones-agregar")?.addEventListener("click", agregarCampoOpciones);
  $("usuarios-opciones-guardar")?.addEventListener("click", () => void guardarOpcionesUsuario());
  $("usuarios-opciones-bloquear")?.addEventListener("click", () => void bloquearPerfilOpciones());
  $("usuarios-opciones-borrar")?.addEventListener("click", () => void borrarPerfilOpciones());
  $("usuarios-opciones-general")?.addEventListener("click", () => abrirOpcionesUsuario(idSeleccionado || ""));
  $("usuarios-vista-lista")?.addEventListener("click", () => {
    const inp = $("usuarios-operario-busqueda");
    if (vistaGeneral === "individual") {
      vistaGeneral = "listado";
      if (
        inp &&
        textoNormBusqueda(inp.value) === textoNormBusqueda(textoBusquedaParaOperarioSeleccionadoUsuario())
      ) {
        inp.value = "";
      }
      cerrarSugerenciasUsuario();
    } else {
      vistaGeneral = "individual";
      sincronizarTextoBusquedaUsuario(true);
    }
    aplicarVistaGeneral();
  });
  $("usuarios-filtro-abrir")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const panel = $("usuarios-filtro-panel");
    if (!panel) return;
    panel.hidden = !panel.hidden;
    $("usuarios-filtro-abrir")?.setAttribute("aria-expanded", panel.hidden ? "false" : "true");
  });
  for (const id of ["usuarios-filtro-rol", "usuarios-filtro-estado", "usuarios-filtro-tarjeta", "usuarios-filtro-orden"]) {
    $(id)?.addEventListener("change", leerFiltrosDesdePanel);
  }
  $("usuarios-filtro-limpiar")?.addEventListener("click", () => {
    filtroGeneral = { rol: "", estado: "", tarjeta: "", orden: "nombre" };
    const estado = $("usuarios-filtro-estado");
    const tarjeta = $("usuarios-filtro-tarjeta");
    const orden = $("usuarios-filtro-orden");
    const rol = $("usuarios-filtro-rol");
    if (rol) rol.value = "";
    if (estado) estado.value = "";
    if (tarjeta) tarjeta.value = "";
    if (orden) orden.value = "nombre";
    if (vistaGeneral === "listado") {
      const inp = $("usuarios-operario-busqueda");
      if (inp) inp.value = "";
    }
    marcarBotonFiltro();
    pintarListaGeneral();
  });
  $("usuarios-opciones-perfil")?.addEventListener("change", (e) => {
    void cargarPerfilEnOpciones(e.target?.value || "");
  });
  void cargarVigenciaEnFormulario();

  btnNuevo?.addEventListener("click", () => void modoNuevo());
  btnGuardar?.addEventListener("click", guardarReemplazar);
  btnActualizar?.addEventListener("click", actualizarMerge);
  btnEliminar?.addEventListener("click", eliminarDoc);

  const marcarCambios = () => setTexto($("usuarios-estado"), "Cambios sin guardar.");

  const onFormDynamicActualizar = () => {
    if (!idSeleccionado) {
      if (!clavesOriginales.length) return;
      actualizarIdDocNuevoSiBorrador();
      try {
        const data = dataDesdeFormularioRespetandoClaves();
        renderKV(data);
        setPreviewFotoDesdeData(data, "");
        setTexto($("usuarios-estado"), "Borrador · sin ID en Firestore");
      } catch {
        /* formulario incompleto o lectura puntual fallida */
      }
      if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
      return;
    }
    marcarCambios();
    const data = dataDesdeFormularioRespetandoClaves();
    renderKV(data);
    setPreviewFotoDesdeData(data);
    if ($("usuarios-alertas-popover")?.classList.contains("is-open")) actualizarPanelClaveNorma();
  };

  $("usuarios-form-dynamic")?.addEventListener("input", onFormDynamicActualizar);
  $("usuarios-form-dynamic")?.addEventListener("change", onFormDynamicActualizar);

  const fotoInput = /** @type {HTMLInputElement | null} */ ($("usuarios-foto-input"));
  const fotoTrigger = $("usuarios-foto-trigger");
  fotoTrigger?.addEventListener("click", () => fotoInput?.click());
  fotoInput?.addEventListener("change", () => {
    const file = fotoInput.files?.[0];
    fotoInput.value = "";
    if (file) void aplicarFotoSubida(file);
  });

  $("usuarios-btn-migrar-cloudinary")?.addEventListener("click", () => {
    if (migracionFotosCloudinaryEnCurso) return;
    const ok = window.confirm(
      "¿Subir a Cloudinary todas las fotos de operators y actualizar fotoUrl en Firestore?\n\nLas otras apps usarán esas URLs públicas."
    );
    if (!ok) return;
    void migrarTodasFotosOperadoresACloudinary().catch((e) => {
      console.error(e);
      mostrarError(e?.message || String(e));
    });
  });

  fichaAlEntrar = tomarFichaAlEntrar();
  suscribirOperadores();
  suscribirRoles();
  suscribirAlertas();
  if (!fichaAlEntrar) void modoNuevo();
  else setTexto($("usuarios-estado"), "Abriendo tu ficha…");

  const btnCerrar = $("usuarios-alertas-cerrar");

  /** Expuesto para `nav-activa.js`: abre/cierra el mismo panel desde el botón superior. */
  window.repdimarToggleAlertasPanel = () => {
    setAlertasPanelAbierto(false);
    document.getElementById("repdimar-alerta-detalle")?.remove();
    toggleVentanaListaChats();
  };

  btnCerrar?.addEventListener("click", () => setAlertasPanelAbierto(false));

  window.addEventListener("resize", () => {
    if ($("usuarios-alertas-popover")?.classList.contains("is-open")) {
      posicionarAlertasPopoverJuntoNavbar();
    }
  });

  $("usuarios-alertas-clave-aceptar")?.addEventListener("click", () => {
    const passIn = elAuthPassword();
    const emailIn = elAuthEmail();
    if (!ultimaClaveNormaGenerada) {
      mostrarError("No hay clave calculada (nombre + documento).");
      return;
    }
    if (!idSeleccionado) {
      mostrarError("Selecciona un operario.");
      return;
    }
    if (passIn) passIn.value = ultimaClaveNormaGenerada;
    if (emailIn) emailIn.value = idSeleccionado;
    mostrarError("");
    setTexto($("usuarios-estado"), "Acceso rellenado con ID + contraseña norma.");
    const aviso = $("usuarios-alertas-clave-aviso");
    if (aviso) aviso.textContent = "Listo. Pulsa «Entrar» en acceso (esquina o pantalla inicio).";
  });

  $("usuarios-alertas-clave-rechazar")?.addEventListener("click", () => {
    descartarRestablecimientoClave();
    mostrarError("");
  });

  $("usuarios-alertas-clave-copiar")?.addEventListener("click", async () => {
    if (!ultimaClaveNormaGenerada) {
      mostrarError("No hay contraseña para copiar.");
      return;
    }
    try {
      await navigator.clipboard.writeText(ultimaClaveNormaGenerada);
      mostrarError("");
      setTexto($("usuarios-estado"), "Contraseña copiada.");
    } catch {
      mostrarError("No se pudo copiar; usa el tooltip u orden del texto.");
    }
  });

  document.addEventListener("click", (e) => {
    const panel = $("usuarios-filtro-panel");
    const filtroBtn = $("usuarios-filtro-abrir");
    if (panel && !panel.hidden) {
      const nodo = /** @type {Node | null} */ (e.target);
      if (!(nodo && (panel.contains(nodo) || filtroBtn?.contains(nodo)))) {
        panel.hidden = true;
        filtroBtn?.setAttribute("aria-expanded", "false");
      }
    }
    const pop = $("usuarios-alertas-popover");
    const navBtn = document.getElementById("repdimar-nav-alertas-btn");
    const phone = document.getElementById("repdimar-chat-phone");
    if (!pop?.classList.contains("is-open")) return;
    const target = /** @type {Node | null} */ (e.target);
    if (target && pop.contains(target)) return;
    if (target && navBtn?.contains(target)) return;
    if (target && phone?.contains(target)) return;
    setAlertasPanelAbierto(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.getElementById("repdimar-chat-phone")) {
      cerrarTelefonoChat(true);
      pintarPanelAlertas(alertasDocs);
      return;
    }
    setAlertasPanelAbierto(false);
  });

  window.addEventListener("repdimar-auth-changed", (e) => {
    const evt = /** @type {CustomEvent<{ user?: unknown }>} */ (e);
    if (evt.detail?.user) return;
    if ($("usuarios-alertas-popover")?.classList.contains("is-open")) {
      setAlertasPanelAbierto(false);
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    init();
    programarMigracionCloudinarySiCorresponde();
  });
} else {
  init();
  programarMigracionCloudinarySiCorresponde();
}

