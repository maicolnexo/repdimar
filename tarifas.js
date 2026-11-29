import { auth, collection, db, doc, getDocs, onAuthStateChanged, setDoc, serverTimestamp } from "./firebase-init.js?v=actualiza2";
import { estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";
import { calcularReferenciaMaterial } from "./referencia-plastico.js";

const CLAVE_REFERENCIA = "repdimar-referencia-materiales";
const CLAVE_REFERENCIA_PET = "repdimar-referencia-pet";

const $ = (id) => document.getElementById(id);

let sedes = [];
let materiales = [];
let materialReferenciaId = "";
let cargando = false;
let pendiente = false;
let sedeEscuchada = false;

function aviso(texto) {
  const el = $("tf-aviso");
  if (el) el.textContent = texto || "";
}

function nombreDoc(data, id) {
  const d = data || {};
  return String(d.nombre || d.Nombre || d.name || d.titulo || d.sede || id).trim() || id;
}

function mapaNumeros(valor) {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return {};
  const out = {};
  for (const [clave, numero] of Object.entries(valor)) {
    const n = Number(numero);
    if (Number.isFinite(n) && n > 0) out[clave] = n;
  }
  return out;
}

function tarifasDeSede(data) {
  const d = data || {};
  const anidada = d.tarifas && typeof d.tarifas === "object" ? d.tarifas : {};
  return {
    compra: { ...mapaNumeros(anidada.compra), ...mapaNumeros(d.tarifasCompra) },
    venta: { ...mapaNumeros(anidada.venta), ...mapaNumeros(d.tarifasVenta) },
  };
}

function pintarTabla(compra, venta) {
  const cuerpo = $("tf-cuerpo");
  if (!cuerpo) return;
  cuerpo.replaceChildren();
  if (!materiales.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 3;
    td.textContent = "Agrega un material en el listado de arriba.";
    tr.appendChild(td);
    cuerpo.appendChild(tr);
    return;
  }
  for (const material of materiales) {
    const tr = document.createElement("tr");
    const nombre = document.createElement("td");
    nombre.textContent = material.nombre;
    const celdaCompra = document.createElement("td");
    const inpCompra = document.createElement("input");
    inpCompra.type = "number";
    inpCompra.min = "0";
    inpCompra.step = "1";
    inpCompra.dataset.tipo = "compra";
    inpCompra.dataset.id = material.id;
    if (compra[material.id]) inpCompra.value = String(compra[material.id]);
    else if (material.tarifaCompra) {
      inpCompra.value = String(material.tarifaCompra);
      inpCompra.dataset.heredada = "1";
      inpCompra.title = "Tarifa del material. La sede la cobra mientras no escribas otra.";
    }
    celdaCompra.appendChild(inpCompra);
    const celdaVenta = document.createElement("td");
    const inpVenta = document.createElement("input");
    inpVenta.type = "number";
    inpVenta.min = "0";
    inpVenta.step = "1";
    inpVenta.dataset.tipo = "venta";
    inpVenta.dataset.id = material.id;
    if (venta[material.id]) inpVenta.value = String(venta[material.id]);
    else if (material.tarifaVenta) {
      inpVenta.value = String(material.tarifaVenta);
      inpVenta.dataset.heredada = "1";
      inpVenta.title = "Tarifa del material. La sede la cobra mientras no escribas otra.";
    }
    celdaVenta.appendChild(inpVenta);
    tr.append(nombre, celdaCompra, celdaVenta);
    cuerpo.appendChild(tr);
  }
}

async function cargarSede(id) {
  const sede = sedes.find((s) => s.id === id);
  if (!sede) {
    pintarTabla({}, {});
    return;
  }
  const tarifas = tarifasDeSede(sede.data);
  pintarTabla(tarifas.compra, tarifas.venta);
  aviso("Sede " + sede.nombre + ". Edita la compra y la venta, luego guarda.");
}

function numeroPositivo(valor) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function tarifaMaterial(data, claves) {
  const d = data || {};
  for (const clave of claves) {
    const n = numeroPositivo(d[clave]);
    if (n > 0) return n;
  }
  return 0;
}

function idMaterial(nombre) {
  const base = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return base || "material";
}

function pintarMateriales() {
  const cuerpo = $("tf-materiales");
  if (!cuerpo) return;
  cuerpo.replaceChildren();
  if (!materiales.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 3;
    td.textContent = "Todavía no hay materiales. Escribe el nombre y agrégalo.";
    tr.appendChild(td);
    cuerpo.appendChild(tr);
    return;
  }
  for (const material of materiales) {
    const tr = document.createElement("tr");
    const nombre = document.createElement("td");
    nombre.textContent = material.nombre;
    const celdaCompra = document.createElement("td");
    const inpCompra = document.createElement("input");
    inpCompra.type = "number";
    inpCompra.min = "0";
    inpCompra.step = "1";
    inpCompra.dataset.tipo = "compra";
    inpCompra.dataset.id = material.id;
    inpCompra.value = material.tarifaCompra ? String(material.tarifaCompra) : "";
    celdaCompra.appendChild(inpCompra);
    const celdaVenta = document.createElement("td");
    const inpVenta = document.createElement("input");
    inpVenta.type = "number";
    inpVenta.min = "0";
    inpVenta.step = "1";
    inpVenta.dataset.tipo = "venta";
    inpVenta.dataset.id = material.id;
    inpVenta.value = material.tarifaVenta ? String(material.tarifaVenta) : "";
    celdaVenta.appendChild(inpVenta);
    tr.append(nombre, celdaCompra, celdaVenta);
    cuerpo.appendChild(tr);
  }
}

function aplicarTarifasMaterialesDesdeDom() {
  document.querySelectorAll("#tf-materiales input").forEach((inp) => {
    const material = materiales.find((m) => m.id === inp.dataset.id);
    if (!material) return;
    const n = numeroPositivo(inp.value);
    if (inp.dataset.tipo === "venta") material.tarifaVenta = n;
    else material.tarifaCompra = n;
  });
}

async function guardarMateriales() {
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para guardar los materiales.");
  if (!auth.currentUser) throw new Error("Inicia sesión para guardar los materiales.");
  if (!materiales.length) throw new Error("No hay materiales para guardar.");
  aplicarTarifasMaterialesDesdeDom();
  const preciosPorKg = {};
  for (const material of materiales) {
    preciosPorKg[material.id] = material.tarifaCompra || 0;
    await setDoc(
      doc(db, "categorias", material.id),
      {
        nombre: material.nombre,
        tarifaCompra: material.tarifaCompra || 0,
        tarifaVenta: material.tarifaVenta || 0,
        actualizadoEn: serverTimestamp(),
      },
      { merge: true }
    );
  }
  await setDoc(
    doc(db, "config_repdimar", "ajustes"),
    { preciosPorKg, actualizadoEn: serverTimestamp() },
    { merge: true }
  );
  aviso("Tarifas de los materiales guardadas. El punto de pago y las sedes cobran esa tarifa.");
  pintarMateriales();
  const sedeId = String($("tf-sede")?.value || "");
  if (sedeId) await cargarSede(sedeId);
}

async function agregarMaterial() {
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para agregar el material.");
  if (!auth.currentUser) throw new Error("Inicia sesión para agregar el material.");
  const nombre = String($("tf-nuevo-nombre")?.value || "").trim();
  if (!nombre) throw new Error("Escribe el nombre del material.");
  const id = idMaterial(nombre);
  if (materiales.some((m) => m.id === id || m.nombre.toLowerCase() === nombre.toLowerCase())) {
    throw new Error("Ese material ya está en el listado.");
  }
  await setDoc(
    doc(db, "categorias", id),
    {
      nombre,
      color: "#6B8E23",
      descripcion: "",
      tarifaCompra: 0,
      tarifaVenta: 0,
      actualizadoEn: serverTimestamp(),
    },
    { merge: true }
  );
  await setDoc(
    doc(db, "categorias", id, "estadisticas", "actual"),
    {
      cantidad: 0,
      peso: "0 kg",
      ultima_actualizacion: new Date().toLocaleDateString("es-CO"),
    },
    { merge: true }
  );
  materiales.push({ id, nombre, tarifaCompra: 0, tarifaVenta: 0, data: { nombre } });
  materiales.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const entrada = $("tf-nuevo-nombre");
  if (entrada) entrada.value = "";
  pintarMateriales();
  const sede = sedes.find((s) => s.id === String($("tf-sede")?.value || ""));
  const tarifas = tarifasDeSede(sede?.data);
  pintarTabla(tarifas.compra, tarifas.venta);
  recordarReferenciaLocal();
  llenarMaterialesReferencia();
  aviso("Material " + nombre + " creado en categorias.");
}

function recogerTarifas() {
  const compra = {};
  const venta = {};
  document.querySelectorAll("#tf-cuerpo input").forEach((inp) => {
    if (inp.dataset.heredada === "1") return;
    const n = Number(inp.value);
    if (!Number.isFinite(n) || n <= 0) return;
    if (inp.dataset.tipo === "venta") venta[inp.dataset.id] = n;
    else compra[inp.dataset.id] = n;
  });
  return { compra, venta };
}

async function guardar() {
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para guardar las tarifas.");
  if (!auth.currentUser) throw new Error("Inicia sesión para guardar las tarifas.");
  const id = String($("tf-sede")?.value || "");
  if (!id) throw new Error("Elige una sede.");
  if (!materiales.length) throw new Error("No hay materiales para guardar tarifas.");
  const tarifas = recogerTarifas();
  await setDoc(
    doc(db, "sedes", id),
    {
      tarifasCompra: tarifas.compra,
      tarifasVenta: tarifas.venta,
      actualizadoEn: serverTimestamp(),
    },
    { merge: true }
  );
  const sede = sedes.find((s) => s.id === id);
  if (sede) {
    sede.data = {
      ...(sede.data || {}),
      tarifasCompra: tarifas.compra,
      tarifasVenta: tarifas.venta,
    };
  }
  aviso("Tarifas de " + (sede?.nombre || id) + " guardadas.");
}

function pesosRef(n) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Math.round(Number(n) || 0));
}

function rangoPesos(desde, hasta) {
  return pesosRef(desde) + " – " + pesosRef(hasta);
}

function rangoPct(desde, hasta) {
  return Math.round(desde * 100) + "% – " + Math.round(hasta * 100) + "%";
}

function leerReferenciaEntrada() {
  return {
    precioVentaKg: Number($("tf-ref-venta")?.value),
    pesoUnitarioG: Number($("tf-ref-peso")?.value),
    mermaMin: Number($("tf-ref-merma-min")?.value) / 100,
    mermaMax: Number($("tf-ref-merma-max")?.value) / 100,
  };
}

function escribirReferenciaEntrada(ref) {
  const venta = $("tf-ref-venta");
  const peso = $("tf-ref-peso");
  const mermaMin = $("tf-ref-merma-min");
  const mermaMax = $("tf-ref-merma-max");
  if (venta && Number.isFinite(Number(ref.precioVentaKg))) venta.value = String(ref.precioVentaKg);
  if (peso && Number.isFinite(Number(ref.pesoUnitarioG))) peso.value = String(ref.pesoUnitarioG);
  if (mermaMin && Number.isFinite(Number(ref.mermaMin))) mermaMin.value = String(Math.round(ref.mermaMin * 100));
  if (mermaMax && Number.isFinite(Number(ref.mermaMax))) mermaMax.value = String(Math.round(ref.mermaMax * 100));
}

function pintarCompraReferencia() {
  const el = $("tf-ref-compra");
  if (!el) return;
  const material = materiales.find((m) => m.id === materialReferenciaId);
  el.value = material?.tarifaCompra ? String(material.tarifaCompra) : "";
}

function sincronizarReferenciaConLista() {
  aplicarTarifasMaterialesDesdeDom();
  const material = materiales.find((m) => m.id === materialReferenciaId);
  const venta = $("tf-ref-venta");
  if (venta && material?.tarifaVenta > 0) venta.value = String(material.tarifaVenta);
  pintarCompraReferencia();
  pintarReferencia();
}

function pintarReferencia() {
  const cuerpo = $("tf-ref-cuerpo");
  const resumen = $("tf-ref-resumen");
  if (!cuerpo) return;
  pintarCompraReferencia();
  const calc = calcularReferenciaMaterial(leerReferenciaEntrada());
  cuerpo.replaceChildren();
  for (const esc of calc.escenarios) {
    const tr = document.createElement("tr");
    for (const texto of [
      esc.nombre,
      rangoPesos(esc.compraMin, esc.compraMax),
      rangoPesos(esc.margenMin, esc.margenMax),
      rangoPct(esc.margenMinPct, esc.margenMaxPct),
      rangoPesos(esc.compraMermaMin, esc.compraMermaMax),
    ]) {
      const td = document.createElement("td");
      td.textContent = texto;
      tr.appendChild(td);
    }
    cuerpo.appendChild(tr);
  }
  if (resumen) {
    const material = materiales.find((m) => m.id === materialReferenciaId);
    const aprox = Math.round(calc.unidadesPorKg);
    const unidades = calc.unidadesPorKg.toLocaleString("es-CO", { maximumFractionDigits: 1 });
    const nombre = material ? material.nombre + ": " : "";
    const fraseUnidades =
      aprox === 1
        ? "1 unidad por kg"
        : unidades + " unidades por kg (unas " + aprox + ")";
    resumen.textContent =
      nombre +
      fraseUnidades +
      ". Venta por unidad " +
      pesosRef(calc.ventaUnidad) +
      ". Compra sugerida por unidad " +
      rangoPesos(calc.compraUnidadSugeridaMin, calc.compraUnidadSugeridaMax) +
      ". La merma descuenta la compra entre " +
      Math.round(calc.mermaMin * 100) +
      "% y " +
      Math.round(calc.mermaMax * 100) +
      "%.";
  }
  return calc;
}

function leerMapaReferencia() {
  const mapa = {};
  try {
    const vieja = JSON.parse(localStorage.getItem(CLAVE_REFERENCIA_PET) || "null");
    if (vieja && typeof vieja === "object" && vieja.precioVentaKg != null) mapa.pet = vieja;
  } catch {
    /* la referencia anterior de PET no se pudo leer */
  }
  try {
    const actual = JSON.parse(localStorage.getItem(CLAVE_REFERENCIA) || "null");
    if (actual && typeof actual === "object" && actual.precioVentaKg == null) {
      Object.assign(mapa, actual);
    }
  } catch {
    /* el mapa de referencias no se pudo leer */
  }
  return mapa;
}

function recordarReferenciaLocal(id) {
  const materialId = id || materialReferenciaId;
  if (!materialId) return;
  try {
    const mapa = leerMapaReferencia();
    mapa[materialId] = leerReferenciaEntrada();
    localStorage.setItem(CLAVE_REFERENCIA, JSON.stringify(mapa));
  } catch {
    /* el navegador no guardó la referencia */
  }
}

function referenciaDeMaterial(material) {
  const data = material?.data || {};
  const guardada = data.referenciaCompra || data.referenciaPlastico || data.referenciaMaterial;
  return guardada && typeof guardada === "object" ? guardada : null;
}

function llenarMaterialesReferencia() {
  const sel = $("tf-ref-material");
  if (!sel) return;
  const previa = materialReferenciaId || sel.value;
  sel.replaceChildren();
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = materiales.length ? "Elige el material" : "Sin materiales";
  sel.appendChild(vacio);
  for (const material of materiales) {
    const op = document.createElement("option");
    op.value = material.id;
    op.textContent = material.nombre;
    sel.appendChild(op);
  }
  const siguiente = materiales.some((m) => m.id === previa)
    ? previa
    : materiales.find((m) => m.id === "pet")?.id || materiales[0]?.id || "";
  sel.value = siguiente;
  cargarReferenciaDelMaterial(siguiente);
}

function cargarReferenciaDelMaterial(id) {
  materialReferenciaId = id || "";
  const material = materiales.find((m) => m.id === materialReferenciaId);
  const local = materialReferenciaId ? leerMapaReferencia()[materialReferenciaId] : null;
  const guardada = referenciaDeMaterial(material) || local;
  if (guardada) {
    escribirReferenciaEntrada(guardada);
  } else if (material) {
    escribirReferenciaEntrada({
      precioVentaKg: material.tarifaVenta || 1500,
      pesoUnitarioG: material.id === "pet" ? 48 : 1000,
      mermaMin: 0.05,
      mermaMax: 0.1,
    });
  }
  if (material?.tarifaVenta > 0) {
    const venta = $("tf-ref-venta");
    if (venta) venta.value = String(material.tarifaVenta);
  }
  pintarCompraReferencia();
  pintarReferencia();
}

function aplicarReferenciaGuardada(data) {
  const ref = data && typeof data === "object" ? data : null;
  if (!ref) return;
  escribirReferenciaEntrada({
    precioVentaKg: ref.precioVentaKg,
    pesoUnitarioG: ref.pesoUnitarioG,
    mermaMin: ref.mermaMin,
    mermaMax: ref.mermaMax,
  });
  pintarReferencia();
}

async function guardarReferencia() {
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para guardar la referencia.");
  if (!auth.currentUser) throw new Error("Inicia sesión para guardar la referencia.");
  const material = materiales.find((m) => m.id === String($("tf-ref-material")?.value || ""));
  if (!material) throw new Error("Elige el material.");
  materialReferenciaId = material.id;
  const calc = pintarReferencia();
  recordarReferenciaLocal(material.id);
  const referenciaCompra = {
    precioVentaKg: calc.precioVentaKg,
    pesoUnitarioG: calc.pesoUnitarioG,
    mermaMin: calc.mermaMin,
    mermaMax: calc.mermaMax,
  };
  const datos = {
    nombre: material.nombre,
    tarifaVenta: calc.precioVentaKg,
    referenciaCompra,
    actualizadoEn: serverTimestamp(),
  };
  if (material.id === "pet") datos.referenciaPlastico = referenciaCompra;
  await setDoc(doc(db, "categorias", material.id), datos, { merge: true });
  material.tarifaVenta = calc.precioVentaKg;
  material.data = { ...(material.data || {}), tarifaVenta: calc.precioVentaKg, referenciaCompra };
  pintarMateriales();
  const sedeId = String($("tf-sede")?.value || "");
  if (sedeId) await cargarSede(sedeId);
  aviso("Referencia de " + material.nombre + " guardada. La venta por kilo quedó en " + pesosRef(calc.precioVentaKg) + ".");
}

function opcionUnica(sel, texto) {
  if (!sel) return;
  sel.replaceChildren();
  const op = document.createElement("option");
  op.value = "";
  op.textContent = texto;
  sel.appendChild(op);
}

async function iniciar() {
  if (cargando) {
    pendiente = true;
    return;
  }
  const sel = $("tf-sede");
  if (!estaRepdimarOnline()) {
    aviso("Pasa a Online para ver las sedes y las tarifas.");
    opcionUnica(sel, "Pasa a Online");
    return;
  }
  cargando = true;
  aviso("Cargando sedes y materiales…");
  try {
    const [snapSedes, snapCats] = await Promise.all([
      getDocs(collection(db, "sedes")),
      getDocs(collection(db, "categorias")),
    ]);
    const previa = sel?.value || "";
    sedes = snapSedes.docs
      .map((d) => ({ id: d.id, nombre: nombreDoc(d.data(), d.id), data: d.data() || {} }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    materiales = snapCats.docs
      .map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          nombre: nombreDoc(data, d.id),
          tarifaCompra: tarifaMaterial(data, ["tarifaCompra", "precioCompra", "precioKg"]),
          tarifaVenta: tarifaMaterial(data, ["tarifaVenta", "precioVenta"]),
          data,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    pintarMateriales();
    llenarMaterialesReferencia();
    if (!sel) return;
    sel.replaceChildren();
    if (!sedes.length) {
      opcionUnica(sel, "No hay sedes");
      aviso("No hay documentos en la colección sedes.");
      pintarTabla({}, {});
      return;
    }
    for (const sede of sedes) {
      const op = document.createElement("option");
      op.value = sede.id;
      op.textContent = sede.nombre;
      sel.appendChild(op);
    }
    if (previa && sedes.some((s) => s.id === previa)) sel.value = previa;
    await cargarSede(sel.value);
  } catch (e) {
    opcionUnica(sel, "No se pudieron cargar");
    aviso(e?.message || "No se pudieron cargar las sedes.");
  } finally {
    cargando = false;
    if (pendiente) {
      pendiente = false;
      void iniciar();
    }
  }
}

function mostrarVistaTarifas(vista) {
  const esSede = vista === "sede";
  const materiales = $("tf-panel-materiales");
  const sede = $("tf-panel-sede");
  if (materiales) materiales.hidden = esSede;
  if (sede) sede.hidden = !esSede;
}

document.addEventListener("DOMContentLoaded", () => {
  $("tf-vista")?.addEventListener("change", (ev) => mostrarVistaTarifas(ev.currentTarget.value));
  const sel = $("tf-sede");
  if (sel && !sedeEscuchada) {
    sedeEscuchada = true;
    sel.addEventListener("change", () => void cargarSede(sel.value));
  }
  $("tf-guardar")?.addEventListener("click", () => {
    void guardar().catch((e) => aviso(e?.message || "No se pudieron guardar las tarifas."));
  });
  $("tf-guardar-materiales")?.addEventListener("click", () => {
    void guardarMateriales().catch((e) => aviso(e?.message || "No se pudieron guardar los materiales."));
  });
  $("tf-agregar")?.addEventListener("click", () => {
    void agregarMaterial().catch((e) => aviso(e?.message || "No se pudo agregar el material."));
  });
  $("tf-materiales")?.addEventListener("input", () => sincronizarReferenciaConLista());
  $("tf-cuerpo")?.addEventListener("input", (ev) => {
    const inp = ev.target;
    if (inp instanceof HTMLInputElement) delete inp.dataset.heredada;
  });
  $("tf-ref-material")?.addEventListener("change", (ev) => {
    const select = ev.currentTarget;
    if (materialReferenciaId) recordarReferenciaLocal(materialReferenciaId);
    cargarReferenciaDelMaterial(select.value);
  });
  ["tf-ref-venta", "tf-ref-peso", "tf-ref-merma-min", "tf-ref-merma-max"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
      pintarReferencia();
      recordarReferenciaLocal();
    });
  });
  $("tf-ref-guardar")?.addEventListener("click", () => {
    void guardarReferencia().catch((e) => aviso(e?.message || "No se pudo guardar la referencia."));
  });
  pintarReferencia();
  window.addEventListener("repdimar-online-change", () => void iniciar());
  onAuthStateChanged(auth, () => void iniciar());
  void iniciar();
});
