// bodega.js — Vista Bodega/Pesaje: resumen + control simple de inventario
import { collection, db, doc, getDocs, setDoc } from "./firebase-init.js?v=actualiza2";
import {
  cargarMapaCategoriasPorId,
  coleccionarRegistrosIngresosMaterial,
  etiquetaIngresoMaterial,
  etiquetaMaterialBodega,
  leerCantidadDoc,
  leerPesoKg,
  normalizarClaveMaterial,
  parsePesoFlexible,
} from "./recoleccion.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";
import { suscribirFirestoreAdministracion } from "./firestore-tiempo-real.js";
import {
  estaRepdimarOnline,
  REPDIMAR_ONLINE_EVENT,
} from "./repdimar-online.js?v=actualiza1";
import {
  guardarVistaPrevia,
  leerVistaPrevia,
  textoFechaVistaPrevia,
} from "./repdimar-vista-previa.js";

const VISTA_PREVIA_BODEGA = "bodega";

/** Mensaje bajo el panel: neutral | ok | err */
function setBodegaInventarioMsg(el, texto, tipo = "neutral") {
  if (!el) return;
  el.textContent = texto ?? "";
  el.classList.remove("bdg-msg-ok", "bdg-msg-err");
  if (tipo === "ok") el.classList.add("bdg-msg-ok");
  else if (tipo === "err") el.classList.add("bdg-msg-err");
}

function formatearDecimalEs(n, dec = 2) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "—";
  return x.toLocaleString("es-ES", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function formatearEnteroEs(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "—";
  return Math.round(x).toLocaleString("es-ES", { maximumFractionDigits: 0 });
}

function numDesdeInput(el) {
  if (!el) return 0;
  const raw = String(el.value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function parseSoloGgDoc(data) {
  const raw = data?.g ?? data?.G;
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const n = parsePesoFlexible(raw);
  return Number.isFinite(n) ? n : null;
}

/** Si cada doc tiene el mismo `g`, no sumar (evita ×N cuando se replica el mismo valor). */
function gPersistidoPorValores(vals) {
  if (!vals || !vals.length) return null;
  const primera = vals[0];
  if (vals.every((v) => Math.abs(v - primera) < 1e-9)) return Math.round(primera);
  const suma = vals.reduce((a, v) => a + v, 0);
  return Math.round(suma);
}

function construirInventarioPorMaterial(docs, mapCat) {
  /** @type {Map<string, {material: string, kg: number, cant: number, docs: number, valoresG: number[]}>} */
  const map = new Map();
  docs.forEach((docSnap) => {
    const data = docSnap.data();
    const mat = etiquetaMaterialBodega(data, mapCat) || "—";
    const key = normalizarClaveMaterial(mat);
    const cur =
      map.get(key) || {
        material: mat,
        kg: 0,
        cant: 0,
        docs: 0,
        valoresG: [],
      };
    cur.kg += leerPesoKg(data) || 0;
    cur.cant += leerCantidadDoc(data) || 0;
    cur.docs += 1;
    const soloG = parseSoloGgDoc(data);
    if (soloG != null) cur.valoresG.push(soloG);
    if (String(mat).length > String(cur.material).length) cur.material = String(mat);
    map.set(key, cur);
  });
  const filas = Array.from(map.values()).map(({ valoresG, ...rest }) => ({
    ...rest,
    gPersistido: gPersistidoPorValores(valoresG),
  }));
  return filas.sort((a, b) => b.kg - a.kg);
}

async function leerDocsBodegaRegistros() {
  // Estructura real: bodega/{persona}/registros/{registro}
  const snapRaiz = await getDocs(collection(db, "bodega"));
  const registrosSnaps = await Promise.all(
    snapRaiz.docs.map(async (p) => {
      const nombres = ["registros", "Registros", "registro", "Registro"];
      const out = [];
      for (const nombre of nombres) {
        try {
          const sub = await getDocs(collection(db, "bodega", p.id, nombre));
          sub.docs.forEach((d) => {
            out.push({
              id: d.id,
              data: () => ({
                ...d.data(),
                __repdimarPath: d.ref.path,
                __repdimarRefPath: d.ref.path,
                __repdimarSubcoleccion: nombre,
              }),
            });
          });
          if (!sub.empty) break; // si encontró en una variante, no seguir probando
        } catch (e) {
          // seguir intentando otras variantes
        }
      }
      if (!out.length) {
        console.warn("No se pudo leer subcolección de registros:", p.id);
      }
      return out;
    })
  );
  return {
    personas: snapRaiz.docs.length,
    registros: registrosSnaps.flat(),
  };
}

async function leerDocsIngresosMaterial() {
  // Estructura real: ingresos_material/{persona}/material/{registro}
  const snapRaiz = await getDocs(collection(db, "ingresos_material"));
  const registrosSnaps = await Promise.all(
    snapRaiz.docs.map(async (p) => {
      const nombres = ["material", "Material", "materiales", "Materiales"];
      const out = [];
      for (const nombre of nombres) {
        try {
          const sub = await getDocs(collection(db, "ingresos_material", p.id, nombre));
          sub.docs.forEach((d) => {
            out.push({
              id: d.id,
              data: () => ({
                ...d.data(),
                __repdimarPath: d.ref.path,
                __repdimarSubcoleccion: nombre,
              }),
            });
          });
          if (!sub.empty) break;
        } catch (_) {
          // seguir intentando otras variantes
        }
      }
      return out;
    })
  );
  return {
    personas: snapRaiz.docs.length,
    registros: registrosSnaps.flat(),
  };
}

function construirCantidadProduccionDesdeIngresos(docs, mapCat) {
  /** @type {Map<string, number>} */
  const cantPorKey = new Map();
  (docs || []).forEach((docSnap) => {
    const data = docSnap.data();
    const mat = etiquetaIngresoMaterial(data, mapCat) || "—";
    const key = normalizarClaveMaterial(mat);
    const cur = cantPorKey.get(key) || 0;
    cantPorKey.set(key, cur + (leerCantidadDoc(data) || 0));
  });
  return cantPorKey;
}

function construirInventarioDesdeIngresos(registros, mapCat) {
  /** @type {Map<string, {material: string, kg: number, cant: number, docs: number}>} */
  const map = new Map();
  (registros || []).forEach((data) => {
    const mat = etiquetaIngresoMaterial(data, mapCat) || "—";
    const key = normalizarClaveMaterial(mat);
    const cur =
      map.get(key) || { material: mat, kg: 0, cant: 0, docs: 0 };
    cur.kg += leerPesoKg(data) || 0;
    cur.cant += leerCantidadDoc(data) || 0;
    cur.docs += 1;
    if (String(mat).length > String(cur.material).length) cur.material = String(mat);
    map.set(key, cur);
  });
  return Array.from(map.values()).sort((a, b) => b.kg - a.kg);
}

function pintarTablaControlInventario(filas) {
  const root = document.getElementById("bodega-inventario-root");
  if (!root) return;

  if (!filas.length) {
    root.innerHTML = `
      <div class="bdg-empty-state">
        <p style="margin:0 0 8px 0;font-weight:600;color:#aab5af;">Sin materiales en inventario para mostrar</p>
        <p style="margin:0;font-size:0.82rem;line-height:1.45;">
          Cuando haya datos de bodega o de entradas de material sincronizados desde la app, el listado de salida a venta aparecerá aquí.
        </p>
      </div>
    `;
    return;
  }

  const rows = filas
    .map(
      (r) => `
      <tr data-mat="${String(r.material).replace(/"/g, "&quot;")}">
        <td style="text-align:left;">${r.material}</td>
        <td class="num">${textoPesoDesdeKg(r.kg)}</td>
        <td class="num inv-ing-base">${formatearEnteroEs(r.cant)}</td>
        <td class="num">
          <input class="inv-cant-alm" type="number" min="0" step="1" value="0" readonly title="Kg actual: campo g persistido en bodega, menos Kg en venta (si no hay g, igual que Kg en entrada)" />
        </td>
        <td class="num">
          <input class="inv-cant-venta" type="number" min="0" step="1" value="0" />
        </td>
        <td class="num inv-cant-restante">${formatearDecimalEs((Number(r.kg) || 0) - (Number(r.cant) || 0), 0)}</td>
      </tr>
    `
    )
    .join("");

  root.innerHTML = `
    <div class="bdg-inventario-scroll">
      <table class="venta-bodega-tabla" id="bodega-inventario-tabla">
        <thead>
          <tr>
            <th>Material / categoría</th>
            <th class="num">Kg producción</th>
            <th class="num">Kg entrada</th>
            <th class="num">Kg disponible</th>
            <th class="num">Kg → venta</th>
            <th class="num">Saldo (kg)</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function refrescarRestantesYSelector() {
  const tabla = document.getElementById("bodega-inventario-tabla");
  if (!tabla) return;

  /** @type {Map<string, {cant: number, kg: number, gPersistido: number|null}>} */
  const base = globalThis.__repdimarBodegaInventarioBase || new Map();

  tabla.querySelectorAll("tbody tr").forEach((tr) => {
    const mat = tr.getAttribute("data-mat") || "";
    const key = normalizarClaveMaterial(mat);
    const baseRow = base.get(key);
    const kgBase = baseRow?.kg ?? 0;
    const invIngBase = baseRow?.cant ?? 0;
    const gPersistido = baseRow?.gPersistido;
    const inVenta = numDesdeInput(tr.querySelector(".inv-cant-venta"));

    // Kg actual: usar `g` de Firestore si existe para el material; si no, Kg en entrada.
    const baseKgActual =
      gPersistido != null && Number.isFinite(Number(gPersistido))
        ? Math.round(Number(gPersistido))
        : Math.max(0, Math.round(Number(invIngBase) || 0));

    const aAlm = Math.max(0, baseKgActual - (Number(inVenta) || 0));
    const inpAlm = tr.querySelector(".inv-cant-alm");
    if (inpAlm) inpAlm.value = String(Math.round(aAlm));

    // Queda en producción = Kg en producción - (inventario que queda tras venta)
    const restante = Math.max(0, (Number(kgBase) || 0) - aAlm);
    const cel = tr.querySelector(".inv-cant-restante");
    if (cel) cel.textContent = formatearDecimalEs(restante, 0);
  });

  const sel = document.getElementById("inv-mat-select");
  if (sel && sel.value) {
    actualizarCalculadoraValor();
  }
}

function resumenDistribucion() {
  const tabla = document.getElementById("bodega-inventario-tabla");
  if (!tabla) return { ok: true, alm: 0, venta: 0, errores: 0 };

  /** @type {Map<string, {cant: number, kg: number}>} */
  const base = globalThis.__repdimarBodegaInventarioBase || new Map();
  let alm = 0;
  let venta = 0;
  let errores = 0;

  tabla.querySelectorAll("tbody tr").forEach((tr) => {
    const mat = tr.getAttribute("data-mat") || "";
    const key = normalizarClaveMaterial(mat);
    const cantBase = base.get(key)?.cant ?? 0;
    const inVenta = numDesdeInput(tr.querySelector(".inv-cant-venta"));
    // Validación contra "Inventario de ingresos"
    if (inVenta > cantBase + 1e-9) errores += 1;
    const inAlm = Math.max(0, (Number(cantBase) || 0) - (Number(inVenta) || 0));
    alm += Math.max(0, inAlm);
    venta += Math.max(0, inVenta);
  });

  return { ok: errores === 0, alm, venta, errores };
}

function poblarSelectorMaterial(filas, mapCat) {
  const sel = document.getElementById("inv-mat-select");
  if (!sel) return;
  const prev = sel.value;
  const nombres = new Set();
  if (mapCat && typeof mapCat.forEach === "function") {
    mapCat.forEach((n) => {
      if (n && String(n).trim()) nombres.add(String(n).trim());
    });
  }
  (filas || []).forEach((r) => {
    if (r?.material) nombres.add(String(r.material).trim());
  });
  const sorted = [...nombres].sort((a, b) => a.localeCompare(b, "es"));
  sel.innerHTML =
    `<option value="">— Seleccione material para cotizar —</option>` +
    sorted
      .map((n) => `<option value="${String(n).replace(/"/g, "&quot;")}">${n}</option>`)
      .join("");
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function actualizarCalculadoraValor() {
  const sel = document.getElementById("inv-mat-select");
  const outDispCant = document.getElementById("inv-disp-cant");
  const outDispKg = document.getElementById("inv-disp-kg");
  const inCantVenta = document.getElementById("inv-cant-venta");
  const inPrecio = document.getElementById("inv-precio-unit");
  const outTotal = document.getElementById("inv-valor-total");

  const mat = sel?.value?.trim() || "";
  const key = normalizarClaveMaterial(mat);
  const base = globalThis.__repdimarBodegaInventarioBase || new Map();
  const row = base.get(key) || { cant: 0, kg: 0, gPersistido: null };

  if (outDispCant) outDispCant.textContent = formatearEnteroEs(row.cant);
  if (outDispKg) outDispKg.textContent = formatearDecimalEs(row.kg, 2);

  const cantVenta = numDesdeInput(inCantVenta);
  const precio = numDesdeInput(inPrecio);
  const total = Math.max(0, cantVenta) * Math.max(0, precio);
  if (outTotal) outTotal.value = total ? formatearDecimalEs(total, 0) : "";
}

function expandirFilasConCategorias(filas, mapCat) {
  if (!mapCat || typeof mapCat.forEach !== "function") return filas || [];
  const out = new Map();
  (filas || []).forEach((r) => {
    const key = normalizarClaveMaterial(r.material);
    out.set(key, { ...r, material: String(r.material) });
  });
  mapCat.forEach((nombre) => {
    const n = String(nombre || "").trim();
    if (!n) return;
    const key = normalizarClaveMaterial(n);
    if (!out.has(key)) out.set(key, { material: n, kg: 0, cant: 0, docs: 0, gPersistido: null });
  });
  return [...out.values()];
}

function htmlEscape(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function construirDetalleDocsHtml(docs, mapCat) {
  if (!docs || !docs.length) return "";
  const rows = docs
    .map((docSnap) => {
      const data = docSnap.data();
      const mat = etiquetaMaterialBodega(data, mapCat) || "—";
      const eRaw = data?.e ?? data?.E ?? "";
      const sub = data?.__repdimarSubcoleccion ?? "";
      const kg = leerPesoKg(data) || 0;
      const cant = leerCantidadDoc(data) || 0;
      return `
        <tr>
          <td style="text-align:left;">${htmlEscape(docSnap.id)}</td>
          <td style="text-align:left;">${htmlEscape(mat)}</td>
          <td style="text-align:left;color:#aaa;">${htmlEscape(String(eRaw))}</td>
          <td style="text-align:left;color:#777;">${htmlEscape(String(sub))}</td>
          <td class="num">${formatearDecimalEs(kg, 0)}</td>
          <td class="num">${formatearEnteroEs(cant)}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <p class="bdg-detalle-intro">
      Documentos en ruta <code>bodega/…/registros</code>:
      <strong style="color:#dceee0;">${formatearEnteroEs(docs.length)}</strong> registros para trazabilidad y control de salida.
    </p>
    <div class="bdg-inventario-scroll bdg-scroll-tall">
        <table class="venta-bodega-tabla">
          <thead>
            <tr>
              <th>ID documento</th>
              <th>Material</th>
              <th>Campo referencia</th>
              <th>Subcolección</th>
              <th class="num">Peso (kg)</th>
              <th class="num">Cantidad</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
    </div>
  `;
}

async function cargarYRenderizarBodega() {
  const msg = document.getElementById("bodega-inventario-msg");
  const root = document.getElementById("bodega-inventario-root");
  const detalleRoot = document.getElementById("bodega-detalle-root");
  if (msg) setBodegaInventarioMsg(msg, "", "neutral");

  try {
    // Misma lógica que el index para "app" + lectura real de bodega/{persona}/registros/*
    const [bodegaReal, ingresosReal, mapCat] = await Promise.all([
      leerDocsBodegaRegistros(),
      leerDocsIngresosMaterial(),
      cargarMapaCategoriasPorId(),
    ]);
    globalThis.__repdimarBodegaRegistrosRaw = bodegaReal.registros || [];
    globalThis.__repdimarBodegaMapCat = mapCat;

    if (msg) {
      setBodegaInventarioMsg(msg, "", "neutral");
    }
    globalThis.__repdimarBodegaDetalleHtml = construirDetalleDocsHtml(
      bodegaReal.registros || [],
      mapCat
    );
    if (detalleRoot) detalleRoot.innerHTML = globalThis.__repdimarBodegaDetalleHtml || "";

    // Inventario REAL desde bodega/{persona}/registros/*
    let filas = construirInventarioPorMaterial(bodegaReal.registros || [], mapCat);

    // Cantidad en producción desde ingresos_material/{persona}/material/*
    const cantProduccion = construirCantidadProduccionDesdeIngresos(
      ingresosReal.registros || [],
      mapCat
    );
    filas = filas.map((r) => {
      const key = normalizarClaveMaterial(r.material);
      const cant = cantProduccion.get(key);
      return {
        ...r,
        cant: typeof cant === "number" ? cant : r.cant,
      };
    });

    // Si esa fuente está vacía, hacer fallback a ingresos (como inventario “estimado”)
    if (!filas.length) {
      const registros = await coleccionarRegistrosIngresosMaterial();
      filas = construirInventarioDesdeIngresos(registros, mapCat);
    }
    if (detalleRoot) detalleRoot.innerHTML = globalThis.__repdimarBodegaDetalleHtml || "";

    filas = expandirFilasConCategorias(filas, mapCat);
    filas.sort((a, b) => (b.kg || 0) - (a.kg || 0) || String(a.material).localeCompare(String(b.material), "es"));

    if (estaRepdimarOnline()) {
      guardarVistaPrevia(VISTA_PREVIA_BODEGA, {
        filas,
        detalleHtml: globalThis.__repdimarBodegaDetalleHtml || "",
        mapCatEntries:
          mapCat instanceof Map ? Array.from(mapCat.entries()) : [],
      });
    }

    aplicarInventarioBodegaEnUi(filas, mapCat, detalleRoot);
  } catch (e) {
    console.error("bodega control inventario:", e);
    if (!estaRepdimarOnline() && restaurarVistaPreviaBodega()) {
      return;
    }
    const texto = `Error al cargar bodega: ${e?.message || String(e)}`;
    if (msg) {
      setBodegaInventarioMsg(msg, texto, "err");
    }
    if (root) {
      root.innerHTML = `<p style="text-align:center;color:#faa;font-size:0.85em;">${texto}</p>`;
    }
    if (detalleRoot) detalleRoot.innerHTML = "";
  }
}

function aplicarInventarioBodegaEnUi(filas, mapCat, detalleRoot) {
  globalThis.__repdimarBodegaInventarioBase = new Map(
    filas.map((r) => [
      normalizarClaveMaterial(r.material),
      {
        cant: r.cant,
        kg: r.kg,
        gPersistido:
          r.gPersistido != null && Number.isFinite(Number(r.gPersistido))
            ? Math.round(Number(r.gPersistido))
            : null,
      },
    ])
  );

  pintarTablaControlInventario(filas);
  poblarSelectorMaterial(filas, mapCat);

  if (detalleRoot && globalThis.__repdimarBodegaDetalleHtml) {
    detalleRoot.innerHTML = globalThis.__repdimarBodegaDetalleHtml;
  }

  const tabla = document.getElementById("bodega-inventario-tabla");
  if (tabla && !globalThis.__repdimarBodegaInvListeners) {
    globalThis.__repdimarBodegaInvListeners = true;
    tabla.addEventListener("input", (ev) => {
      const t = ev.target;
      if (!(t instanceof HTMLInputElement)) return;
      if (!t.classList.contains("inv-cant-alm") && !t.classList.contains("inv-cant-venta"))
        return;
      refrescarRestantesYSelector();
    });
  }

  const sel = document.getElementById("inv-mat-select");
  if (sel && !globalThis.__repdimarBodegaInvSelListener) {
    globalThis.__repdimarBodegaInvSelListener = true;
    sel.addEventListener("change", () => actualizarCalculadoraValor());
  }
  ["inv-cant-venta", "inv-precio-unit"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.__repdimarBound) return;
    el.__repdimarBound = true;
    el.addEventListener("input", () => actualizarCalculadoraValor());
  });

  actualizarCalculadoraValor();
  refrescarRestantesYSelector();
}

function restaurarVistaPreviaBodega() {
  const snap = leerVistaPrevia(VISTA_PREVIA_BODEGA);
  if (!snap?.datos?.filas) return false;
  const filas = snap.datos.filas;
  const mapCat = new Map(
    Array.isArray(snap.datos.mapCatEntries) ? snap.datos.mapCatEntries : []
  );
  globalThis.__repdimarBodegaMapCat = mapCat;
  globalThis.__repdimarBodegaDetalleHtml = snap.datos.detalleHtml || "";
  const detalleRoot = document.getElementById("bodega-detalle-root");
  aplicarInventarioBodegaEnUi(filas, mapCat, detalleRoot);
  const msg = document.getElementById("bodega-inventario-msg");
  const fecha = textoFechaVistaPrevia(VISTA_PREVIA_BODEGA);
  if (msg) {
    setBodegaInventarioMsg(
      msg,
      `Vista previa Offline (última Online: ${fecha}). Consulta y cálculo locales; al reconectar se actualiza. Guardar en nube requiere Online.`,
      "neutral"
    );
  }
  return true;
}

document.addEventListener("DOMContentLoaded", () => {
  const msg = document.getElementById("bodega-inventario-msg");
  if (msg && !msg.textContent.trim()) {
    setBodegaInventarioMsg(
      msg,
      estaRepdimarOnline()
        ? "Sincronizando existencias con la nube…"
        : "Modo Offline: cargando vista previa…",
      "neutral"
    );
  }

  if (estaRepdimarOnline()) {
    cargarYRenderizarBodega().catch(console.error);
  } else if (!restaurarVistaPreviaBodega()) {
    if (msg) {
      setBodegaInventarioMsg(
        msg,
        "Offline sin vista previa guardada. Active Online una vez para dejar una copia de trabajo.",
        "err"
      );
    }
  }

  window.addEventListener(REPDIMAR_ONLINE_EVENT, (ev) => {
    if (ev?.detail?.online) {
      cargarYRenderizarBodega().catch(console.error);
    } else {
      restaurarVistaPreviaBodega();
    }
  });

  suscribirFirestoreAdministracion(() => cargarYRenderizarBodega(), {
    debounceMs: 250,
  });

  const btnCalc = document.getElementById("inv-btn-calcular");
  const btnOk = document.getElementById("inv-btn-aceptar");
  const out = document.getElementById("inv-resumen");

  const pintarResumen = () => {
    refrescarRestantesYSelector();
    const r = resumenDistribucion();
    if (!out) return;
    out.classList.remove("bdg-resumen-err", "bdg-resumen-ok");
    if (!r.ok) {
      out.classList.add("bdg-resumen-err");
      out.textContent =
        `Revise ${r.errores} fila(s): la cantidad en venta supera el stock de referencia (producción / entrada).`;
      return;
    }
    out.classList.add("bdg-resumen-ok");
    out.textContent = `Resumen: ${formatearEnteroEs(r.alm)} u orientadas a almacén · ${formatearEnteroEs(r.venta)} u comprometidas a salida comercial.`;
  };

  if (btnCalc) btnCalc.addEventListener("click", pintarResumen);
  if (btnOk)
    btnOk.addEventListener("click", async () => {
      pintarResumen();
      const r = resumenDistribucion();
      if (!r.ok) return;

      const tabla = document.getElementById("bodega-inventario-tabla");
      const msg = document.getElementById("bodega-inventario-msg");
      if (!tabla) return;

      /** @type {Map<string, {cant: number, kg: number, gPersistido: number|null}>} */
      const base = globalThis.__repdimarBodegaInventarioBase || new Map();
      const mapCat = globalThis.__repdimarBodegaMapCat || null;

      // Mapa material → nuevo g persistido (= Kg actual tras venta): base `g`/entrada menos Kg en venta
      const nuevoGPorKey = new Map();
      tabla.querySelectorAll("tbody tr").forEach((tr) => {
        const mat = tr.getAttribute("data-mat") || "";
        const key = normalizarClaveMaterial(mat);
        const br = base.get(key);
        const invIngBase = br?.cant ?? 0;
        const gPv = br?.gPersistido;
        const baseKgActual =
          gPv != null && Number.isFinite(Number(gPv))
            ? Math.round(Number(gPv))
            : Math.max(0, Math.round(Number(invIngBase) || 0));
        const inVenta = numDesdeInput(tr.querySelector(".inv-cant-venta"));
        const aAlm = Math.max(0, baseKgActual - (Number(inVenta) || 0));
        nuevoGPorKey.set(key, Math.round(aAlm));
      });

      const registros = globalThis.__repdimarBodegaRegistrosRaw || [];
      let ok = 0;
      let fail = 0;
      if (msg) {
        setBodegaInventarioMsg(msg, "Guardando cambios en Firestore…", "neutral");
      }

      // Actualiza g (minúscula) y también G por compatibilidad.
      await Promise.all(
        registros.map(async (rs) => {
          try {
            const data = rs.data();
            const mat = etiquetaMaterialBodega(data, mapCat) || "—";
            const key = normalizarClaveMaterial(mat);
            if (!nuevoGPorKey.has(key)) return;
            const nuevo = nuevoGPorKey.get(key);
            const refPath = data?.__repdimarRefPath || data?.__repdimarPath;
            if (!refPath) return;
            await setDoc(doc(db, refPath), { g: nuevo, G: nuevo }, { merge: true });
            ok += 1;
          } catch (e) {
            fail += 1;
          }
        })
      );

      if (msg) {
        setBodegaInventarioMsg(
          msg,
          fail
            ? `Guardado parcial: ${ok} actualizado(s), ${fail} error(es).`
            : `Guardado correcto: ${ok} documento(s) actualizado(s).`,
          fail ? "err" : "ok"
        );
      }

      // Limpiar campos "Kg en venta" (inputs) a 0 y recalcular
      tabla.querySelectorAll("tbody tr .inv-cant-venta").forEach((inp) => {
        if (inp instanceof HTMLInputElement) inp.value = "0";
      });
      refrescarRestantesYSelector();
      pintarResumen();

      await cargarYRenderizarBodega();
    });
});

