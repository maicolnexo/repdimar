import {
  auth,
  collection,
  db,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onAuthStateChanged,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "./firebase-init.js?v=actualiza2";
import { leerRolDocumento } from "./auth-shared.js?v=acceso12";
import { abrirCampos } from "./repdimar-cifrado.js?v=cifrado1";
import { estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";

const $ = (id) => document.getElementById(id);
const CLAVE_GAFETE = "repdimar-gafete-opciones";

const GAFETE_BASE = {
  empresa: "REPDIMAR",
  pie: "Identificación",
  color: "#087c0e",
  logo: true,
  foto: true,
  nombre: true,
  rol: true,
  cedula: true,
  id: true,
  sede: true,
  tarjeta: true,
};

let operadores = [];
let inventario = [];
let firma = "";
let cargaTarjetas = 0;
const perfiles = new Map();
let gafeteElegido = null;
let gafeteEditando = false;

function numeroLimpio(valor) {
  return String(valor || "")
    .replace(/[^0-9a-fA-F]/g, "")
    .toUpperCase();
}

function nombreOperador(data, id) {
  const nombre = [data?.nombre, data?.apellido].filter(Boolean).join(" ").trim();
  return nombre || data?.usuario || id;
}

function fechaTexto(valor) {
  try {
    const fecha = valor?.toDate ? valor.toDate() : valor ? new Date(valor) : null;
    if (!fecha || Number.isNaN(fecha.getTime())) return "";
    return fecha.toLocaleString("es-CO");
  } catch {
    return "";
  }
}

function medicoDe(data) {
  const anidado = data?.medico && typeof data.medico === "object" ? data.medico : {};
  const leer = (origen, ...claves) => textoPlano(origen, ...claves);
  return {
    tipoSangre: leer(anidado, "tipoSangre", "sangre") || leer(data, "tipoSangre", "sangre"),
    alergias: leer(anidado, "alergias") || leer(data, "alergias"),
    contacto: leer(anidado, "contacto", "contactoEmergencia") || leer(data, "contactoEmergencia"),
    telefono: leer(anidado, "telefono", "telefonoEmergencia") || leer(data, "telefonoEmergencia"),
    notas: leer(anidado, "notas", "observaciones") || leer(data, "notasMedicas"),
  };
}

function textoPlano(data, ...claves) {
  const d = data || {};
  for (const clave of claves) {
    const valor = String(d[clave] || "").trim();
    if (valor) return valor;
  }
  return "";
}

async function aplicarOperadores(docs) {
  const siguientes = new Map();
  const lista = [];
  for (const d of docs) {
    const data = await abrirCampos(d.data() || {});
    const perfil = {
      id: d.id,
      nombre: nombreOperador(data, d.id),
      rol: leerRolDocumento(data),
      cedula: textoPlano(data, "cedula", "documento", "documentoOperador"),
      sede: textoPlano(data, "sede"),
      fotoUrl: textoPlano(data, "fotoUrl", "fotoURL", "photoURL", "photoUrl"),
      numero: numeroLimpio(data.numeroTarjeta || data.NumeroTarjeta || data.uidTarjeta || data.uidNfc),
      bloqueada: data.tarjetaBloqueada === true,
      medico: medicoDe(data),
    };
    siguientes.set(d.id, perfil);
    lista.push(perfil);
  }
  perfiles.clear();
  for (const [id, perfil] of siguientes) perfiles.set(id, perfil);
  operadores = lista;
  limpiarAvisoTarjetas();
  pintar();
  pintarGafete();
}

function aplicarInventario(docs) {
  inventario = docs.map((d) => {
    const data = d.data() || {};
    return {
      numero: numeroLimpio(data.numero || d.id),
      operadorId: String(data.operadorId || ""),
      operadorNombre: String(data.operadorNombre || ""),
      bloqueada: data.bloqueada === true,
      rol: leerRolDocumento(data),
      fecha: fechaTexto(data.guardadaEn || data.actualizadaEn),
    };
  });
  limpiarAvisoTarjetas();
  pintar();
}

function coincide(texto, filtro) {
  return !filtro || texto.toLowerCase().includes(filtro);
}

function texto(valor) {
  return String(valor || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function htmlItem(item) {
  const extra = item.bloqueada ? " · bloqueada" : "";
  const detalle = item.quien
    ? texto(item.quien) +
      (item.rol ? " · " + texto(item.rol) : "") +
      (item.id ? " · " + texto(item.id) : "") +
      extra
    : "Lista para asignar en el lector" + (item.fecha ? " · guardada " + texto(item.fecha) : "");
  const elegida =
    gafeteElegido && gafeteElegido.numero === item.numero && (gafeteElegido.id || "") === (item.id || "");
  return (
    '<article class="tarjeta-item' +
    (item.bloqueada ? " is-bloqueada" : "") +
    (elegida ? " is-elegida" : "") +
    '"><strong>' +
    texto(item.numero) +
    "</strong><p>" +
    detalle +
    '</p><div class="tarjeta-acciones">' +
    '<button type="button" class="btnmnini gafete-ver" data-numero="' +
    texto(item.numero) +
    '" data-id="' +
    texto(item.id || "") +
    '">Ver gafete</button>' +
    (item.id
      ? '<button type="button" class="btnmnini tarjeta-perfil" data-id="' +
        texto(item.id) +
        '">Ver perfil</button><button type="button" class="btnmnini tarjeta-editar" data-id="' +
        texto(item.id) +
        '">Editar</button><button type="button" class="btnmnini tarjeta-gafete" data-id="' +
        texto(item.id) +
        '" data-numero="' +
        texto(item.numero) +
        '">Editar gafete</button><button type="button" class="btnmnini tarjeta-desvincular" data-id="' +
        texto(item.id) +
        '" data-numero="' +
        texto(item.numero) +
        '">Desvincular</button>'
      : "") +
    "</div></article>"
  );
}

function pintar() {
  const filtro = String($("tarjetas-buscar")?.value || "")
    .trim()
    .toLowerCase();
  const usadas = [];
  const usadasNum = new Set();
  for (const op of operadores) {
    if (!op.numero) continue;
    usadasNum.add(op.numero);
    usadas.push({
      numero: op.numero,
      quien: op.nombre,
      rol: op.rol,
      id: op.id,
      bloqueada: op.bloqueada,
    });
  }
  for (const t of inventario) {
    if (!t.numero || usadasNum.has(t.numero)) continue;
    if (t.bloqueada || t.operadorId) {
      usadasNum.add(t.numero);
      usadas.push({
        numero: t.numero,
        quien: t.operadorNombre || t.operadorId,
        rol: perfiles.get(t.operadorId)?.rol || t.rol || "",
        id: t.operadorId,
        bloqueada: t.bloqueada,
      });
    }
  }
  const disponibles = inventario.filter(
    (t) => t.numero && !usadasNum.has(t.numero) && !t.bloqueada && !t.operadorId
  );
  const usadasVis = usadas.filter((t) =>
    coincide(t.numero + " " + t.quien + " " + t.id, filtro)
  );
  const dispVis = disponibles.filter((t) =>
    coincide(t.numero + " " + (t.fecha || ""), filtro)
  );
  const clave =
    usadasVis.map((t) => t.numero + ":" + t.id + ":" + (t.bloqueada ? "1" : "0") + ":" + t.quien + ":" + (t.rol || "")).join("|") +
    "#" +
    dispVis.map((t) => t.numero + ":" + t.fecha).join("|") +
    "#" +
    filtro;
  if (clave === firma) return;
  firma = clave;
  const boxUsadas = $("tarjetas-usadas");
  const boxDisp = $("tarjetas-disponibles");
  if (boxUsadas) {
    boxUsadas.innerHTML = usadasVis.length
      ? usadasVis.map(htmlItem).join("")
      : '<p class="tarjetas-vacia">No hay tarjetas usadas.</p>';
  }
  if (boxDisp) {
    boxDisp.innerHTML = dispVis.length
      ? dispVis.map(htmlItem).join("")
      : '<p class="tarjetas-vacia">No hay tarjetas disponibles. Guárdalas desde el lector.</p>';
  }
  const nUsadas = $("tarjetas-usadas-n");
  const nDisp = $("tarjetas-disponibles-n");
  if (nUsadas) nUsadas.textContent = String(usadasVis.length);
  if (nDisp) nDisp.textContent = String(dispVis.length);
}

function limpiarAvisoTarjetas() {
  const aviso = $("tarjetas-aviso");
  if (aviso && estaRepdimarOnline() && auth.currentUser) aviso.textContent = "";
}

async function cargar() {
  const aviso = $("tarjetas-aviso");
  const ticket = ++cargaTarjetas;
  if (!estaRepdimarOnline()) {
    if (aviso) aviso.textContent = "Pasa a Online para ver las tarjetas.";
    return;
  }
  if (aviso) aviso.textContent = "";
  try {
    if (typeof auth.authStateReady === "function") await auth.authStateReady();
  } catch {
    /* la sesión sigue en el listener */
  }
  if (ticket !== cargaTarjetas || !estaRepdimarOnline()) return;
  if (!auth.currentUser) {
    if (aviso) aviso.textContent = "Inicia sesión para ver las tarjetas.";
    return;
  }
  if (aviso) aviso.textContent = "";
  try {
    await aplicarOperadores((await getDocs(collection(db, "operators"))).docs);
    if (ticket !== cargaTarjetas) return;
    aplicarInventario((await getDocs(collection(db, "tarjetas"))).docs);
    limpiarAvisoTarjetas();
  } catch (e) {
    if (ticket !== cargaTarjetas) return;
    if (aviso) aviso.textContent = e?.message || "No se pudieron cargar las tarjetas.";
  }
}

function leerOpcionesGafete() {
  const marca = (id) => Boolean($(id)?.checked);
  const color = String($("gafete-color")?.value || GAFETE_BASE.color);
  return {
    empresa: String($("gafete-empresa")?.value || GAFETE_BASE.empresa).trim() || GAFETE_BASE.empresa,
    pie: String($("gafete-pie")?.value || "").trim(),
    color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : GAFETE_BASE.color,
    logo: marca("gafete-logo"),
    foto: marca("gafete-foto"),
    nombre: marca("gafete-nombre"),
    rol: marca("gafete-rol"),
    cedula: marca("gafete-cedula"),
    id: marca("gafete-id"),
    sede: marca("gafete-sede"),
    tarjeta: marca("gafete-tarjeta"),
  };
}

function escribirOpcionesGafete(opciones) {
  const o = { ...GAFETE_BASE, ...(opciones || {}) };
  const empresa = $("gafete-empresa");
  const pie = $("gafete-pie");
  const color = $("gafete-color");
  if (empresa) empresa.value = o.empresa;
  if (pie) pie.value = o.pie;
  if (color) color.value = o.color;
  for (const clave of ["logo", "foto", "nombre", "rol", "cedula", "id", "sede", "tarjeta"]) {
    const casilla = $("gafete-" + clave);
    if (casilla) casilla.checked = o[clave] !== false;
  }
}

function bloquearOpcionesGafete() {
  const form = $("gafete-opciones");
  form?.querySelectorAll("input").forEach((el) => {
    el.disabled = !gafeteEditando;
  });
  const guardar = $("gafete-guardar");
  const editar = $("gafete-editar");
  if (guardar) guardar.disabled = !gafeteEditando;
  if (editar) editar.disabled = gafeteEditando;
}

function personaGafete() {
  if (!gafeteElegido) return null;
  const base =
    perfiles.get(gafeteElegido.id) ||
    operadores.find((o) => o.id === gafeteElegido.id) || {
      id: gafeteElegido.id || "",
      nombre: gafeteElegido.quien || "",
      rol: "",
      cedula: "",
      sede: "",
      fotoUrl: "",
      numero: "",
      medico: {},
    };
  return {
    ...base,
    nombre: base.nombre || gafeteElegido.quien || "",
    numero: base.numero || gafeteElegido.numero || "",
  };
}

function filaGafete(etiqueta, valor) {
  const fila = document.createElement("div");
  fila.className = "gafete-fila";
  const et = document.createElement("span");
  et.textContent = etiqueta;
  const val = document.createElement("strong");
  val.textContent = valor || "—";
  fila.append(et, val);
  return fila;
}

function pintarGafete() {
  const hoja = $("gafete-hoja");
  if (!hoja) return;
  const opciones = leerOpcionesGafete();
  const persona = personaGafete();
  hoja.replaceChildren();
  const franja = document.createElement("div");
  franja.className = "gafete-franja";
  if (opciones.logo) {
    const logo = document.createElement("img");
    logo.src = "logorep.png";
    logo.alt = "";
    franja.appendChild(logo);
  }
  const marca = document.createElement("strong");
  marca.textContent = opciones.empresa;
  franja.appendChild(marca);
  hoja.appendChild(franja);
  const acento = document.createElement("div");
  acento.className = "gafete-acento";
  acento.style.background = opciones.color;
  hoja.appendChild(acento);
  const cuerpo = document.createElement("div");
  cuerpo.className = "gafete-cuerpo";
  if (opciones.foto) {
    if (persona?.fotoUrl) {
      const img = document.createElement("img");
      img.className = "gafete-foto";
      img.alt = "Foto";
      img.src = persona.fotoUrl;
      cuerpo.appendChild(img);
    } else {
      const vacia = document.createElement("div");
      vacia.className = "gafete-foto gafete-foto-vacia";
      const base = persona?.nombre || "OP";
      vacia.textContent = base.slice(0, 2).toUpperCase();
      cuerpo.appendChild(vacia);
    }
  }
  if (opciones.nombre) {
    const nombre = document.createElement("p");
    nombre.className = "gafete-nombre";
    nombre.textContent = persona?.nombre || "Elige una tarjeta";
    cuerpo.appendChild(nombre);
  }
  if (opciones.rol && persona?.rol) {
    const rol = document.createElement("p");
    rol.className = "gafete-rol";
    rol.textContent = persona.rol;
    cuerpo.appendChild(rol);
  }
  const ficha = document.createElement("div");
  ficha.className = "gafete-ficha";
  if (opciones.cedula) ficha.appendChild(filaGafete("C.C.", persona?.cedula || ""));
  if (opciones.id) ficha.appendChild(filaGafete("ID", persona?.id || ""));
  if (opciones.sede) ficha.appendChild(filaGafete("Sede", persona?.sede || ""));
  if (opciones.tarjeta) ficha.appendChild(filaGafete("Tarjeta", persona?.numero || gafeteElegido?.numero || ""));
  if (ficha.childElementCount) cuerpo.appendChild(ficha);
  if (opciones.pie) {
    const pie = document.createElement("p");
    pie.className = "gafete-pie";
    pie.textContent = opciones.pie;
    cuerpo.appendChild(pie);
  }
  hoja.appendChild(cuerpo);
  pintarReverso(opciones, persona);
}

function textoQr(persona) {
  if (!persona && !gafeteElegido) return "";
  const medico = persona?.medico || {};
  const pares = [
    ["Nombre", persona?.nombre || gafeteElegido?.quien || ""],
    ["C.C.", persona?.cedula || ""],
    ["Rol", persona?.rol || ""],
    ["ID", persona?.id || gafeteElegido?.id || ""],
    ["Sede", persona?.sede || ""],
    ["Tarjeta", persona?.numero || gafeteElegido?.numero || ""],
    ["Sangre", medico.tipoSangre || ""],
    ["Alergias", medico.alergias || ""],
    ["Emergencia", medico.contacto || ""],
    ["Tel", medico.telefono || ""],
    ["Notas", medico.notas || ""],
  ];
  const lineas = ["REPDIMAR"];
  for (const [etiqueta, valor] of pares) {
    const limpio = String(valor || "").trim();
    if (limpio) lineas.push(etiqueta + ": " + limpio);
  }
  if (!lineas.some((linea) => linea.startsWith("Tarjeta:"))) return "";
  return lineas.join("\n").slice(0, 700);
}

function imagenQr(contenido) {
  const crear = globalThis.qrcode;
  if (typeof crear !== "function" || !contenido) return "";
  for (const nivel of ["M", "L"]) {
    try {
      const codigo = crear(0, nivel);
      codigo.addData(contenido);
      codigo.make();
      return codigo.createDataURL(4);
    } catch (e) {
      console.warn("qr", e);
    }
  }
  return "";
}

function pintarQr(destino, contenido) {
  destino.replaceChildren();
  destino.title = contenido || "";
  const url = imagenQr(contenido);
  if (url) {
    const img = document.createElement("img");
    img.alt = "Código QR del gafete";
    img.src = url;
    destino.appendChild(img);
    return;
  }
  const aviso = document.createElement("p");
  aviso.className = "gafete-qr-aviso";
  aviso.textContent = contenido
    ? "No se pudo generar el QR."
    : "Elige una tarjeta para generar el QR.";
  destino.appendChild(aviso);
}

function pintarReverso(opciones, persona) {
  const cara = $("gafete-reverso");
  if (!cara) return;
  cara.replaceChildren();
  const franja = document.createElement("div");
  franja.className = "gafete-franja";
  const marca = document.createElement("strong");
  marca.textContent = "Cuidado de la tarjeta";
  franja.appendChild(marca);
  cara.appendChild(franja);
  const acento = document.createElement("div");
  acento.className = "gafete-acento";
  acento.style.background = opciones.color;
  cara.appendChild(acento);
  const cuerpo = document.createElement("div");
  cuerpo.className = "gafete-cuerpo gafete-cuerpo-reverso";
  const lista = document.createElement("ol");
  lista.className = "gafete-cuidado";
  for (const paso of [
    "No la dobles ni la perfores.",
    "Aléjala de imanes, calor y humedad.",
    "No la dejes al sol.",
    "Si se pierde o se daña, avisa.",
  ]) {
    const li = document.createElement("li");
    li.textContent = paso;
    lista.appendChild(li);
  }
  cuerpo.appendChild(lista);
  const qr = document.createElement("div");
  qr.className = "gafete-qr";
  cuerpo.appendChild(qr);
  pintarQr(qr, textoQr(persona));
  const medico = persona?.medico || {};
  const ficha = document.createElement("div");
  ficha.className = "gafete-ficha";
  ficha.appendChild(filaGafete("Sangre", medico.tipoSangre));
  ficha.appendChild(filaGafete("Alergias", medico.alergias));
  ficha.appendChild(filaGafete("Contacto", medico.contacto));
  if (medico.telefono) ficha.appendChild(filaGafete("Tel", medico.telefono));
  cuerpo.appendChild(ficha);
  cara.appendChild(cuerpo);
}

function perfilPorId(id) {
  return perfiles.get(id) || operadores.find((o) => o.id === id) || null;
}

function abrirPerfil(id) {
  const perfil = perfilPorId(id);
  const caja = $("tarjeta-perfil");
  const cuerpo = $("tarjeta-perfil-cuerpo");
  if (!caja || !cuerpo || !perfil) return;
  cuerpo.replaceChildren();
  const nombre = document.createElement("strong");
  nombre.textContent = perfil.nombre;
  cuerpo.appendChild(nombre);
  for (const linea of [
    perfil.rol,
    perfil.id,
    perfil.sede,
    perfil.numero ? "Tarjeta " + perfil.numero : "",
    perfil.medico?.tipoSangre ? "Sangre " + perfil.medico.tipoSangre : "",
    perfil.medico?.alergias ? "Alergias " + perfil.medico.alergias : "",
    perfil.medico?.contacto ? "Emergencia " + perfil.medico.contacto : "",
  ]) {
    if (!linea) continue;
    const p = document.createElement("p");
    p.textContent = linea;
    cuerpo.appendChild(p);
  }
  caja.hidden = false;
}

function irAEditar(id) {
  if (!id) return;
  try {
    sessionStorage.setItem("repdimar-usuarios-operario-id", id);
    sessionStorage.setItem("repdimar-usuarios-desde-ficha", "1");
  } catch {
    /* sin sessionStorage */
  }
  window.location.href = "usuarios.html";
}

function abrirMedico(id) {
  const perfil = perfilPorId(id);
  const caja = $("tarjeta-medico");
  if (!caja || !perfil) return;
  $("medico-id").value = perfil.id;
  $("medico-sangre").value = perfil.medico?.tipoSangre || "";
  $("medico-alergias").value = perfil.medico?.alergias || "";
  $("medico-contacto").value = perfil.medico?.contacto || "";
  $("medico-telefono").value = perfil.medico?.telefono || "";
  $("medico-notas").value = perfil.medico?.notas || "";
  const titulo = $("medico-titulo");
  if (titulo) titulo.textContent = "Gafete de " + perfil.nombre;
  const aviso = $("medico-aviso");
  if (aviso) aviso.textContent = "";
  caja.hidden = false;
}

async function guardarMedico() {
  const id = String($("medico-id")?.value || "");
  const aviso = $("medico-aviso");
  if (!id) return;
  if (!estaRepdimarOnline() || !auth.currentUser) {
    if (aviso) aviso.textContent = "Pasa a Online e inicia sesión para guardar.";
    return;
  }
  const medico = {
    tipoSangre: String($("medico-sangre")?.value || "").trim(),
    alergias: String($("medico-alergias")?.value || "").trim(),
    contacto: String($("medico-contacto")?.value || "").trim(),
    telefono: String($("medico-telefono")?.value || "").trim(),
    notas: String($("medico-notas")?.value || "").trim(),
  };
  await setDoc(doc(db, "operators", id), { medico }, { merge: true });
  const perfil = perfilPorId(id);
  if (perfil) perfil.medico = medico;
  pintarGafete();
  if (aviso) aviso.textContent = "Datos del gafete guardados.";
}

async function desvincularTarjeta(numero, id) {
  const aviso = $("tarjetas-aviso");
  const num = numeroLimpio(numero);
  if (!num || !id) return;
  if (!estaRepdimarOnline() || !auth.currentUser) {
    if (aviso) aviso.textContent = "Pasa a Online e inicia sesión para desvincular.";
    return;
  }
  const perfil = perfilPorId(id);
  const ok = window.confirm(
    "¿Desvincular la tarjeta " +
      num +
      (perfil ? " de " + perfil.nombre : "") +
      "? Pasará a la lista de disponibles. La tarjeta física no se borra."
  );
  if (!ok) return;
  await setDoc(
    doc(db, "operators", id),
    {
      numeroTarjeta: deleteField(),
      uidTarjeta: deleteField(),
      uidNfc: deleteField(),
      tarjetaBloqueada: deleteField(),
    },
    { merge: true }
  );
  await setDoc(
    doc(db, "tarjetas", num),
    {
      numero: num,
      operadorId: "",
      operadorNombre: "",
      bloqueada: false,
      actualizadaEn: serverTimestamp(),
    },
    { merge: true }
  );
  if (aviso) aviso.textContent = "Tarjeta " + num + " disponible para asignar de nuevo.";
}

function elegirGafete(numero, id) {
  const perfil = perfiles.get(id);
  gafeteElegido = {
    numero,
    id,
    quien: perfil?.nombre || "",
  };
  firma = "";
  pintar();
  pintarGafete();
  const estado = $("gafete-estado");
  if (estado) estado.textContent = "";
}

async function cargarOpcionesGafete() {
  try {
    const local = JSON.parse(localStorage.getItem(CLAVE_GAFETE) || "null");
    if (local && typeof local === "object") escribirOpcionesGafete(local);
  } catch {
    /* opciones locales dañadas */
  }
  if (!estaRepdimarOnline() || !auth.currentUser) {
    pintarGafete();
    return;
  }
  try {
    const snap = await getDoc(doc(db, "configuracion", "gafete"));
    if (snap.exists()) escribirOpcionesGafete(snap.data() || {});
  } catch (e) {
    console.warn("gafete:", e);
  }
  pintarGafete();
}

async function guardarOpcionesGafete() {
  const opciones = leerOpcionesGafete();
  localStorage.setItem(CLAVE_GAFETE, JSON.stringify(opciones));
  gafeteEditando = false;
  bloquearOpcionesGafete();
  pintarGafete();
  const estado = $("gafete-estado");
  if (estaRepdimarOnline() && auth.currentUser) {
    await setDoc(doc(db, "configuracion", "gafete"), opciones, { merge: true });
    if (estado) estado.textContent = "Opciones del gafete guardadas.";
    return;
  }
  if (estado) estado.textContent = "Opciones guardadas en este equipo. Entra en Online para compartirlas.";
}

function iniciarGafete() {
  escribirOpcionesGafete(GAFETE_BASE);
  bloquearOpcionesGafete();
  pintarGafete();
  $("gafete-editar")?.addEventListener("click", () => {
    gafeteEditando = true;
    bloquearOpcionesGafete();
    const estado = $("gafete-estado");
    if (estado) estado.textContent = "Editando las opciones del gafete.";
    $("gafete-empresa")?.focus();
  });
  $("gafete-guardar")?.addEventListener("click", () => {
    void guardarOpcionesGafete().catch((e) => {
      const estado = $("gafete-estado");
      if (estado) estado.textContent = e?.message || "No se pudieron guardar las opciones.";
    });
  });
  $("gafete-imprimir")?.addEventListener("click", () => window.print());
  $("gafete-voltear")?.addEventListener("click", () => {
    const giro = $("gafete-giro");
    const btn = $("gafete-voltear");
    if (!giro) return;
    const reverso = giro.classList.toggle("is-reverso");
    if (btn) btn.textContent = reverso ? "Ver frente" : "Ver reverso";
    if (reverso) pintarGafete();
  });
  $("gafete-opciones")?.addEventListener("input", () => {
    if (gafeteEditando) pintarGafete();
  });
  $("tarjeta-perfil-cerrar")?.addEventListener("click", () => {
    const caja = $("tarjeta-perfil");
    if (caja) caja.hidden = true;
  });
  $("medico-cerrar")?.addEventListener("click", () => {
    const caja = $("tarjeta-medico");
    if (caja) caja.hidden = true;
  });
  $("medico-guardar")?.addEventListener("click", () => {
    void guardarMedico().catch((e) => {
      const aviso = $("medico-aviso");
      if (aviso) aviso.textContent = e?.message || "No se pudieron guardar los datos.";
    });
  });
  document.querySelector(".tarjetas-trabajo")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button");
    if (!btn) return;
    const numero = btn.dataset.numero || "";
    const id = btn.dataset.id || "";
    if (btn.classList.contains("gafete-ver")) elegirGafete(numero, id);
    else if (btn.classList.contains("tarjeta-perfil")) abrirPerfil(id);
    else if (btn.classList.contains("tarjeta-editar")) irAEditar(id);
    else if (btn.classList.contains("tarjeta-gafete")) abrirMedico(id);
    else if (btn.classList.contains("tarjeta-desvincular")) {
      void desvincularTarjeta(numero, id).catch((e) => {
        const aviso = $("tarjetas-aviso");
        if (aviso) aviso.textContent = e?.message || "No se pudo desvincular la tarjeta.";
      });
    }
  });
  void cargarOpcionesGafete();
}

function suscribir() {
  try {
    onSnapshot(collection(db, "operators"), (snap) => {
      if (snap.metadata?.fromCache && estaRepdimarOnline()) return;
      void aplicarOperadores(snap.docs);
    });
    onSnapshot(collection(db, "tarjetas"), (snap) => {
      if (snap.metadata?.fromCache && estaRepdimarOnline()) return;
      aplicarInventario(snap.docs);
    });
  } catch (e) {
    console.error(e);
  }
  window.addEventListener("repdimar-online-change", (ev) => {
    if (ev.detail?.online) void cargar();
    else {
      const aviso = $("tarjetas-aviso");
      if (aviso) aviso.textContent = "Pasa a Online para ver las tarjetas.";
    }
  });
  onAuthStateChanged(auth, () => {
    if (estaRepdimarOnline()) void cargar();
  });
  $("tarjetas-buscar")?.addEventListener("input", () => {
    firma = "";
    pintar();
  });
  void cargar();
  iniciarGafete();
}

document.addEventListener("DOMContentLoaded", suscribir);
