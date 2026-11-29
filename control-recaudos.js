// control-recaudos.js — Ventana de control: valor por material, ventas y margen
import { collection, db, doc, getDoc, getDocs } from "./firebase-init.js?v=actualiza2";
import { fechaDesdeCampoIngreso } from "./bodega-panel.js";
import {
  cargarMapaCategoriasPorId,
  coleccionarRegistrosIngresosMaterial,
  etiquetaIngresoMaterial,
  etiquetaMaterialBodega,
  leerPesoKg,
  normalizarClaveMaterial,
} from "./recoleccion.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";

/** @type {any[]} */
let charts = [];

/** @type {{ ingresos: object[], ventas: object[], precios: Record<string, number>, mapCat: Map<string, string> }} */
let fuente = { ingresos: [], ventas: [], precios: {}, mapCat: new Map() };

function $(id) {
  return document.getElementById(id);
}

function escHtml(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

function fmtCop(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "—";
  return (
    "$ " +
    x.toLocaleString("es-CO", { minimumFractionDigits: 0, maximumFractionDigits: 0 })
  );
}

function fmtKg(n) {
  return textoPesoDesdeKg(n);
}

function leerMonto(data, claves) {
  const keys = claves || [
    "valor",
    "Valor",
    "total",
    "Total",
    "monto",
    "Monto",
    "precio",
    "recaudo",
    "valorTotal",
    "valor_total",
    "importe",
  ];
  for (const k of keys) {
    const v = data?.[k];
    if (v == null || v === "") continue;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    const s = String(v).replace(/[^\d.,\-]/g, "").trim();
    if (!s) continue;
    const normalized =
      s.includes(",") && s.includes(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", ".");
    const n = parseFloat(normalized);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function mostrarError(msg) {
  const el = $("cr-error");
  if (!el) return;
  if (msg) {
    el.style.display = "block";
    el.textContent = msg;
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

function inicioPeriodo(clave) {
  const ahora = new Date();
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  if (clave === "hoy") return hoy;
  if (clave === "7") return new Date(hoy.getTime() - 6 * 86400000);
  if (clave === "30") return new Date(hoy.getTime() - 29 * 86400000);
  if (clave === "mes") return new Date(ahora.getFullYear(), ahora.getMonth(), 1);
  return null;
}

function entraEnPeriodo(fecha, desde) {
  if (!desde) return true;
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) return false;
  return fecha.getTime() >= desde.getTime();
}

function tarifaDe(data, material) {
  const precios = fuente.precios || {};
  const ids = [data?.categoriaId, data?.categoria_id, data?.categoryId, data?.idCategoria];
  for (const id of ids) {
    const n = Number(precios[id]);
    if (id != null && Number.isFinite(n) && n > 0) return n;
  }
  const claveMat = normalizarClaveMaterial(material);
  for (const [id, nombre] of fuente.mapCat) {
    if (normalizarClaveMaterial(nombre) === claveMat) {
      const n = Number(precios[id]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return 0;
}

async function leerColeccion(nombre) {
  try {
    const snap = await getDocs(collection(db, nombre));
    return snap.docs.map((d) => ({ id: d.id, ...d.data(), __coleccion: nombre }));
  } catch (e) {
    console.warn("control recaudos", nombre, e);
    return [];
  }
}

async function leerVentasBodega(mapCat) {
  const ventas = [];
  try {
    const raiz = await getDocs(collection(db, "bodega"));
    await Promise.all(
      raiz.docs.map(async (p) => {
        for (const nombre of ["registros", "Registros", "registro", "Registro"]) {
          try {
            const sub = await getDocs(collection(db, "bodega", p.id, nombre));
            sub.forEach((d) => {
              const data = d.data();
              const monto = leerMonto(data, [
                "valorVenta",
                "totalVenta",
                "montoVenta",
                "ventaTotal",
                "precioVenta",
              ]);
              if (monto <= 0) return;
              ventas.push({
                ...data,
                __tipo: "venta",
                __monto: monto,
                __material: etiquetaMaterialBodega(data, mapCat) || "Sin clasificar",
              });
            });
            if (!sub.empty) break;
          } catch (_) {
            /* sigue */
          }
        }
      })
    );
  } catch (e) {
    console.warn("ventas bodega", e);
  }
  return ventas;
}

async function cargarFuente() {
  mostrarError("");
  const mapCat = await cargarMapaCategoriasPorId();
  let precios = {};
  try {
    const snap = await getDoc(doc(db, "config_repdimar", "ajustes"));
    if (snap.exists()) precios = { ...(snap.data()?.preciosPorKg || {}) };
  } catch (e) {
    console.warn("tarifas", e);
  }
  try {
    const cats = await getDocs(collection(db, "categorias"));
    cats.forEach((d) => {
      const n = Number(d.data()?.tarifaCompra);
      if (Number.isFinite(n) && n > 0) precios[d.id] = n;
    });
  } catch (e) {
    console.warn("tarifas materiales", e);
  }

  const ingresos = await coleccionarRegistrosIngresosMaterial();
  const coleccionesVenta = ["ventas", "ventas_material", "salidas_venta", "ventas_bodega"];
  const bloques = await Promise.all(coleccionesVenta.map((n) => leerColeccion(n)));
  const ventasDocs = bloques.flat().map((data) => ({
    ...data,
    __tipo: "venta",
    __monto: leerMonto(data),
    __material: etiquetaIngresoMaterial(data, mapCat) || etiquetaMaterialBodega(data, mapCat) || "Sin clasificar",
  }));
  const ventasBodega = await leerVentasBodega(mapCat);

  fuente = {
    ingresos,
    ventas: [...ventasDocs, ...ventasBodega],
    precios,
    mapCat,
  };
}

function filasDelPeriodo() {
  const desde = inicioPeriodo($("cr-periodo")?.value || "30");
  const busca = String($("cr-buscar")?.value || "")
    .trim()
    .toLowerCase();
  /** @type {Map<string, object>} */
  const map = new Map();
  /** @type {object[]} */
  const movimientos = [];
  let estimado = false;

  const asegurar = (nombre) => {
    const limpio = String(nombre || "Sin clasificar").trim() || "Sin clasificar";
    const key = normalizarClaveMaterial(limpio);
    const cur = map.get(key) || {
      material: limpio,
      kgRecaudo: 0,
      valorRecaudo: 0,
      kgVenta: 0,
      valorVenta: 0,
      opsRecaudo: 0,
      opsVenta: 0,
      estimado: false,
    };
    if (limpio.length > cur.material.length) cur.material = limpio;
    map.set(key, cur);
    return cur;
  };

  const pasaBusqueda = (nombre) => !busca || String(nombre).toLowerCase().includes(busca);

  for (const data of fuente.ingresos) {
    const fecha = fechaDesdeCampoIngreso(data);
    if (!entraEnPeriodo(fecha, desde)) continue;
    const material = etiquetaIngresoMaterial(data, fuente.mapCat) || "Sin clasificar";
    if (!pasaBusqueda(material)) continue;
    const kg = leerPesoKg(data) || 0;
    let valor = leerMonto(data);
    let esEst = false;
    if (valor <= 0 && kg > 0) {
      const tarifa = tarifaDe(data, material);
      if (tarifa > 0) {
        valor = kg * tarifa;
        esEst = true;
        estimado = true;
      }
    }
    const cur = asegurar(material);
    cur.kgRecaudo += kg;
    cur.valorRecaudo += valor;
    cur.opsRecaudo += 1;
    if (esEst) cur.estimado = true;
    movimientos.push({
      fecha,
      tipo: "Recaudo",
      material: cur.material,
      kg,
      valor,
      estimado: esEst,
    });
  }

  for (const data of fuente.ventas) {
    const fecha = fechaDesdeCampoIngreso(data);
    if (!entraEnPeriodo(fecha, desde)) continue;
    const material = data.__material || "Sin clasificar";
    if (!pasaBusqueda(material)) continue;
    const kg = Number(data.kgVenta ?? data.pesoVenta ?? data.cantidadVenta) || leerPesoKg(data) || 0;
    const valor = Number(data.__monto) || leerMonto(data);
    if (valor <= 0 && kg <= 0) continue;
    const cur = asegurar(material);
    cur.kgVenta += kg;
    cur.valorVenta += valor;
    cur.opsVenta += 1;
    movimientos.push({
      fecha,
      tipo: "Venta",
      material: cur.material,
      kg,
      valor,
      estimado: false,
    });
  }

  const filas = [...map.values()].sort((a, b) => b.valorRecaudo - a.valorRecaudo || b.valorVenta - a.valorVenta);
  movimientos.sort((a, b) => (b.fecha?.getTime() || 0) - (a.fecha?.getTime() || 0));
  return { filas, movimientos, estimado };
}

function destruirGraficas() {
  charts.forEach((ch) => {
    try {
      ch.destroy();
    } catch (_) {}
  });
  charts = [];
}

function pintar() {
  const { filas, movimientos, estimado } = filasDelPeriodo();
  const recaudo = filas.reduce((s, r) => s + r.valorRecaudo, 0);
  const ventas = filas.reduce((s, r) => s + r.valorVenta, 0);
  const kgR = filas.reduce((s, r) => s + r.kgRecaudo, 0);
  const kgV = filas.reduce((s, r) => s + r.kgVenta, 0);
  const margen = ventas - recaudo;
  const precioKg = kgR > 0 ? recaudo / kgR : 0;
  const ops = filas.reduce((s, r) => s + r.opsRecaudo + r.opsVenta, 0);

  const cards = $("cr-cards");
  if (cards) {
    const items = [
      ["Recaudo", fmtCop(recaudo), "Valor de ingresos del periodo", "oro"],
      ["Ventas", fmtCop(ventas), "Salidas comerciales registradas", "azul"],
      ["Margen", fmtCop(margen), ventas > 0 ? "Ventas menos recaudo" : "Sin ventas en el periodo", ""],
      ["Precio promedio", fmtCop(precioKg) + " / kg", "Recaudo dividido entre los kg", ""],
      ["Kilogramos", fmtKg(kgR), kgV > 0 ? `Vendidos: ${fmtKg(kgV)}` : "Kg de ingresos", ""],
      ["Operaciones", String(ops), `${filas.length} materiales`, ""],
    ];
    cards.innerHTML = items
      .map(
        ([t, v, s, cls]) => `
        <div class="cr-card ${cls}">
          <h4>${escHtml(t)}</h4>
          <div class="valor">${escHtml(v)}</div>
          <div class="sub">${escHtml(s)}</div>
        </div>`
      )
      .join("");
  }

  const tabla = $("cr-tabla");
  if (tabla) {
    if (!filas.length) {
      tabla.innerHTML = `<p class="cr-nota">No hay movimientos de recaudo ni de venta en este periodo.</p>`;
    } else {
      tabla.innerHTML = `
        <table class="cr-tabla">
          <thead>
            <tr>
              <th>Material</th>
              <th class="num">Kg recaudo</th>
              <th class="num">Valor recaudo</th>
              <th class="num">$ / kg</th>
              <th class="num">Kg venta</th>
              <th class="num">Valor venta</th>
              <th class="num">Margen</th>
              <th class="num">Margen %</th>
            </tr>
          </thead>
          <tbody>
            ${filas
              .map((r) => {
                const pp = r.kgRecaudo > 0 ? r.valorRecaudo / r.kgRecaudo : 0;
                const mg = r.valorVenta - r.valorRecaudo;
                const pct = r.valorRecaudo > 0 ? (mg / r.valorRecaudo) * 100 : r.valorVenta > 0 ? 100 : 0;
                return `
              <tr>
                <td>${escHtml(r.material)}${r.estimado ? '<span class="cr-pill est">estimado</span>' : ""}</td>
                <td class="num">${r.kgRecaudo.toFixed(2)}</td>
                <td class="num">${escHtml(fmtCop(r.valorRecaudo))}</td>
                <td class="num">${escHtml(fmtCop(pp))}</td>
                <td class="num">${r.kgVenta.toFixed(2)}</td>
                <td class="num">${escHtml(fmtCop(r.valorVenta))}</td>
                <td class="num">${escHtml(fmtCop(mg))}</td>
                <td class="num">${pct.toFixed(1)}%</td>
              </tr>`;
              })
              .join("")}
          </tbody>
        </table>`;
    }
  }

  const mov = $("cr-movimientos");
  if (mov) {
    const slice = movimientos.slice(0, 18);
    if (!slice.length) {
      mov.innerHTML = `<p class="cr-nota">Sin movimientos para el filtro actual.</p>`;
    } else {
      mov.innerHTML = `
        <table class="cr-tabla">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Tipo</th>
              <th>Material</th>
              <th class="num">Kg</th>
              <th class="num">Valor</th>
            </tr>
          </thead>
          <tbody>
            ${slice
              .map((m) => {
                const cuando = m.fecha instanceof Date && !Number.isNaN(m.fecha.getTime())
                  ? m.fecha.toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" })
                  : "Sin fecha";
                const pill = m.tipo === "Venta" ? "venta" : "recaudo";
                return `
              <tr>
                <td>${escHtml(cuando)}</td>
                <td><span class="cr-pill ${pill}">${escHtml(m.tipo)}</span>${m.estimado ? '<span class="cr-pill est">estimado</span>' : ""}</td>
                <td>${escHtml(m.material)}</td>
                <td class="num">${Number(m.kg || 0).toFixed(2)}</td>
                <td class="num">${escHtml(fmtCop(m.valor))}</td>
              </tr>`;
              })
              .join("")}
          </tbody>
        </table>`;
    }
  }

  const nota = $("cr-nota");
  if (nota) {
    nota.textContent = estimado
      ? "Parte del recaudo no trae monto en el registro: se estimó con la tarifa de compra por kg guardada en Configuración."
      : "El recaudo sale de los ingresos. Las ventas salen de las colecciones de venta y de los registros de bodega que traen valor de venta.";
  }

  pintarGraficas(filas);
}

function pintarGraficas(filas) {
  destruirGraficas();
  const Chart = globalThis.Chart;
  if (typeof Chart !== "function") return;
  const top = filas.slice(0, 8);
  const labels = top.map((r) => {
    const s = String(r.material);
    return s.length > 18 ? s.slice(0, 16) + "…" : s;
  });
  const c1 = $("cr-chart-valor");
  if (c1 && top.length) {
    charts.push(
      new Chart(c1, {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "Valor recaudo",
              data: top.map((r) => Math.round(r.valorRecaudo)),
              backgroundColor: "rgba(8,124,14,0.8)",
            },
          ],
        },
        options: {
          responsive: true,
          plugins: { legend: { labels: { color: "#ccc" } } },
          scales: {
            x: { ticks: { color: "#aaa", maxRotation: 45 }, grid: { color: "#333" } },
            y: { ticks: { color: "#aaa" }, grid: { color: "#333" } },
          },
        },
      })
    );
  }

  const c2 = $("cr-chart-ventas");
  if (c2 && top.length) {
    charts.push(
      new Chart(c2, {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "Recaudo",
              data: top.map((r) => Math.round(r.valorRecaudo)),
              backgroundColor: "rgba(8,124,14,0.8)",
            },
            {
              label: "Ventas",
              data: top.map((r) => Math.round(r.valorVenta)),
              backgroundColor: "rgba(77,166,255,0.8)",
            },
          ],
        },
        options: {
          responsive: true,
          plugins: { legend: { labels: { color: "#ccc" } } },
          scales: {
            x: { ticks: { color: "#aaa", maxRotation: 45 }, grid: { color: "#333" } },
            y: { ticks: { color: "#aaa" }, grid: { color: "#333" } },
          },
        },
      })
    );
  }
}

async function iniciar() {
  try {
    await cargarFuente();
    pintar();
  } catch (e) {
    console.error(e);
    mostrarError(e?.message || "No se pudo cargar el control de recaudos. Active Online para leer Firestore.");
    const cards = $("cr-cards");
    if (cards) cards.innerHTML = `<p class="cr-nota" style="grid-column:1/-1;">Sin datos mientras la lectura esté bloqueada.</p>`;
    const tabla = $("cr-tabla");
    if (tabla) tabla.innerHTML = "";
    const mov = $("cr-movimientos");
    if (mov) mov.innerHTML = "";
  }
}

function init() {
  $("cr-periodo")?.addEventListener("change", () => pintar());
  $("cr-buscar")?.addEventListener("input", () => pintar());
  $("cr-refrescar")?.addEventListener("click", () => iniciar());
  iniciar();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
