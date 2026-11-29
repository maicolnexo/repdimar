import {
  addDoc,
  auth,
  collection,
  db,
  getDocs,
  onAuthStateChanged,
  serverTimestamp,
} from "./firebase-init.js?v=actualiza2";
import { estaRepdimarOnline } from "./repdimar-online.js?v=actualiza1";
import { calcularReferenciaMaterial } from "./referencia-plastico.js";

const $ = (id) => document.getElementById(id);

let modo = "compra";
let sedes = [];
let materiales = [];
let cargando = false;
let pendiente = false;

function aviso(texto) {
  const el = $("pp-aviso");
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

function sedeActual() {
  return sedes.find((s) => s.id === String($("pp-sede")?.value || "")) || null;
}

function materialActual() {
  return materiales.find((m) => m.id === String($("pp-material")?.value || "")) || null;
}

function numeroPositivo(valor) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function tarifaActual() {
  const sede = sedeActual();
  const material = materialActual();
  if (!material) return 0;
  const deSede = sede ? numeroPositivo(tarifasDeSede(sede.data)[modo]?.[material.id]) : 0;
  if (deSede > 0) return deSede;
  return modo === "venta" ? numeroPositivo(material.tarifaVenta) : numeroPositivo(material.tarifaCompra);
}

function tarifaEsDeSede() {
  const sede = sedeActual();
  const material = materialActual();
  if (!sede || !material) return false;
  return numeroPositivo(tarifasDeSede(sede.data)[modo]?.[material.id]) > 0;
}

function pesos(n) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);
}

function pintarCobro() {
  const sede = sedeActual();
  const material = materialActual();
  const tarifa = tarifaActual();
  const kg = Number($("pp-kg")?.value);
  const tarifaEl = $("pp-tarifa");
  const totalEl = $("pp-total");
  if (tarifaEl) tarifaEl.textContent = tarifa > 0 ? pesos(tarifa) : "Sin tarifa";
  const total = tarifa > 0 && Number.isFinite(kg) && kg > 0 ? tarifa * kg : 0;
  if (totalEl) totalEl.textContent = "Total: " + pesos(total);
  pintarReferenciaPago(material);
  if (sede && material && tarifa <= 0) {
    aviso("No hay tarifa de " + modo + " para " + material.nombre + ".");
    return;
  }
  if (sede && material && tarifaEsDeSede()) {
    aviso("Sede " + sede.nombre + " reconocida. Se cobra su tarifa de " + modo + ".");
    return;
  }
  if (sede && material) {
    aviso("Sede " + sede.nombre + " reconocida. Se cobra la tarifa del material.");
  }
}

function pintarReferenciaPago(material) {
  const el = $("pp-referencia");
  if (!el) return;
  if (modo !== "compra" || !material) {
    el.textContent = "";
    return;
  }
  const guardada = material.referencia || {};
  const calc = calcularReferenciaMaterial({
    precioVentaKg: numeroPositivo(guardada.precioVentaKg) || numeroPositivo(material.tarifaVenta) || 1500,
    pesoUnitarioG: numeroPositivo(guardada.pesoUnitarioG) || (material.id === "pet" ? 48 : 1000),
    mermaMin: Number(guardada.mermaMin) || 0.05,
    mermaMax: Number(guardada.mermaMax) || 0.1,
  });
  const simple = calc.escenarios.find((e) => e.id === "acopio_simple");
  el.textContent =
    "Referencia de " +
    material.nombre +
    ", acopio simple: compra " +
    pesos(simple.compraMin) +
    " – " +
    pesos(simple.compraMax) +
    "/kg. Unidad de " +
    calc.pesoUnitarioG +
    " g: venta " +
    pesos(calc.ventaUnidad) +
    ", compra sugerida " +
    pesos(calc.compraUnidadSugeridaMin) +
    " – " +
    pesos(calc.compraUnidadSugeridaMax) +
    ".";
}

function marcarModo(siguiente) {
  modo = siguiente === "venta" ? "venta" : "compra";
  $("pp-compra")?.classList.toggle("is-off", modo !== "compra");
  $("pp-venta")?.classList.toggle("is-off", modo !== "venta");
  pintarCobro();
}

async function guardar(evento) {
  evento.preventDefault();
  if (!estaRepdimarOnline()) throw new Error("Pasa a Online para guardar el movimiento.");
  if (!auth.currentUser) throw new Error("Inicia sesión para guardar el movimiento.");
  const sede = sedeActual();
  const material = materialActual();
  const kg = Number($("pp-kg")?.value);
  const tarifa = tarifaActual();
  if (!sede) throw new Error("Elige la sede.");
  if (!material) throw new Error("Elige el material.");
  if (!Number.isFinite(kg) || kg <= 0) throw new Error("Escribe el peso en kilogramos.");
  if (tarifa <= 0) throw new Error("Esta sede no tiene tarifa de " + modo + " para ese material.");
  const total = Math.round(tarifa * kg);
  const base = {
    categoriaId: material.id,
    categoria: material.nombre,
    material: material.nombre,
    peso: kg,
    kg,
    sede: sede.id,
    sedeNombre: sede.nombre,
    tarifaKg: tarifa,
    valor: total,
    monto: total,
    origen: "punto_pago",
    fecha: serverTimestamp(),
  };
  if (modo === "venta") {
    await addDoc(collection(db, "ventas"), {
      ...base,
      tipo: "venta",
      valorVenta: total,
    });
    aviso("Venta guardada. Total " + pesos(total) + ".");
  } else {
    await addDoc(collection(db, "ingresos_material", "punto_pago", "material"), {
      ...base,
      tipo: "compra",
    });
    aviso("Compra guardada en ingresos. Total " + pesos(total) + ".");
  }
  const kgEl = $("pp-kg");
  if (kgEl) kgEl.value = "";
  pintarCobro();
}

function llenarSelect(sel, items, vacioTexto) {
  if (!sel) return;
  const previa = sel.value;
  sel.replaceChildren();
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = vacioTexto;
  sel.appendChild(vacio);
  for (const item of items) {
    const op = document.createElement("option");
    op.value = item.id;
    op.textContent = item.nombre;
    sel.appendChild(op);
  }
  if (previa && items.some((item) => item.id === previa)) sel.value = previa;
}

async function iniciar() {
  if (cargando) {
    pendiente = true;
    return;
  }
  if (!estaRepdimarOnline()) {
    aviso("Pasa a Online para reconocer la sede y cobrar.");
    llenarSelect($("pp-sede"), [], "Pasa a Online");
    return;
  }
  cargando = true;
  try {
    const [snapSedes, snapCats] = await Promise.all([
      getDocs(collection(db, "sedes")),
      getDocs(collection(db, "categorias")),
    ]);
    sedes = snapSedes.docs
      .map((d) => ({ id: d.id, nombre: nombreDoc(d.data(), d.id), data: d.data() || {} }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    materiales = snapCats.docs
      .map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          nombre: nombreDoc(data, d.id),
          tarifaCompra: numeroPositivo(data.tarifaCompra ?? data.precioCompra ?? data.precioKg),
          tarifaVenta: numeroPositivo(data.tarifaVenta ?? data.precioVenta),
          referencia: data.referenciaCompra || data.referenciaPlastico || data.referenciaMaterial || null,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    llenarSelect($("pp-sede"), sedes, sedes.length ? "Elige la sede" : "No hay sedes");
    llenarSelect($("pp-material"), materiales, materiales.length ? "Elige el material" : "No hay materiales");
    aviso(sedes.length ? "Elige la sede para cobrar su tarifa." : "No hay sedes en la colección sedes.");
    pintarCobro();
  } catch (e) {
    llenarSelect($("pp-sede"), [], "No se pudieron cargar");
    aviso(e?.message || "No se pudieron cargar las sedes.");
  } finally {
    cargando = false;
    if (pendiente) {
      pendiente = false;
      void iniciar();
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("pp-compra")?.addEventListener("click", () => marcarModo("compra"));
  $("pp-venta")?.addEventListener("click", () => marcarModo("venta"));
  $("pp-sede")?.addEventListener("change", pintarCobro);
  $("pp-material")?.addEventListener("change", pintarCobro);
  $("pp-kg")?.addEventListener("input", pintarCobro);
  $("pp-form")?.addEventListener("submit", (ev) => {
    void guardar(ev).catch((e) => aviso(e?.message || "No se pudo guardar el movimiento."));
  });
  window.addEventListener("repdimar-online-change", () => void iniciar());
  onAuthStateChanged(auth, () => void iniciar());
  void iniciar();
});
