// estadisticas.js — Panel consolidado: Firestore + gráficas + export PDF / Excel / Word
import { collection, db, getDocs } from "./firebase-init.js?v=actualiza2";
import {
  agruparDocumentosBodegaPorMaterial,
  cargarMapaCategoriasPorId,
  cargarTotalesDesdeAppMovil,
  coleccionarRegistrosIngresosMaterial,
  etiquetaIngresoMaterial,
  etiquetaMaterialBodega,
  leerPesoKg,
  normalizarClaveMaterial,
} from "./recoleccion.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";

/** @type {any[]} */
let chartInstances = [];

/** @type {object | null} */
let ultimoPayload = null;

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
    x.toLocaleString("es-CO", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })
  );
}

function fmtKg(n) {
  return textoPesoDesdeKg(n);
}

/** Intenta leer un valor monetario en COP desde un registro de ingreso. */
function leerValorMonetario(data) {
  const keys = [
    "valor",
    "Valor",
    "total",
    "Total",
    "monto",
    "Monto",
    "precio",
    "Precio",
    "subtotal",
    "Subtotal",
    "pago",
    "Pago",
    "recaudo",
    "valorTotal",
    "valor_total",
    "ValorTotal",
    "importe",
    "Importe",
  ];
  for (const k of keys) {
    const v = data[k];
    if (v == null) continue;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    const s = String(v).replace(/[^\d.,\-]/g, "").trim();
    if (!s) continue;
    const normalized = s.includes(",") && s.includes(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", ".");
    const n = parseFloat(normalized);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

async function cargarDocsBodegaRegistros() {
  const snapRaiz = await getDocs(collection(db, "bodega"));
  /** @type {import("firebase/firestore").QueryDocumentSnapshot[]} */
  const out = [];
  await Promise.all(
    snapRaiz.docs.map(async (p) => {
      const nombres = ["registros", "Registros", "registro", "Registro"];
      for (const nombre of nombres) {
        try {
          const sub = await getDocs(collection(db, "bodega", p.id, nombre));
          sub.docs.forEach((d) => out.push(d));
          if (!sub.empty) break;
        } catch (_) {
          /* sigue */
        }
      }
    })
  );
  return out;
}

/**
 * Suma kg declarados en transporte activo por material (procesamiento / tránsito).
 */
async function cargarKgTransportePorMaterial() {
  /** @type {Map<string, { material: string, kg: number }>} */
  const map = new Map();
  try {
    const snap = await getDocs(collection(db, "transporte_activos"));
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const c = d.carga || {};
      const mat = String(c.material ?? d.cargaMaterial ?? "").trim();
      if (!mat || mat === "—") return;
      const key = normalizarClaveMaterial(mat);
      const kg = Number(c.pesoKg ?? d.cargaPesoKg ?? d.pesoKg ?? 0) || 0;
      const cur = map.get(key) || { material: mat, kg: 0 };
      cur.kg += kg;
      if (mat.length > cur.material.length) cur.material = mat;
      map.set(key, cur);
    });
  } catch (e) {
    console.warn("estadisticas transporte_activos:", e);
  }
  return map;
}

function agruparIngresosKgValor(registros, mapCat) {
  /** @type {Map<string, { material: string, kg: number, valor: number, docs: number }>} */
  const map = new Map();
  for (const data of registros) {
    const etiqueta = etiquetaIngresoMaterial(data, mapCat) || "—";
    const key = normalizarClaveMaterial(etiqueta);
    const cur =
      map.get(key) || {
        material: etiqueta,
        kg: 0,
        valor: 0,
        docs: 0,
      };
    cur.kg += leerPesoKg(data) || 0;
    cur.valor += leerValorMonetario(data);
    cur.docs += 1;
    if (String(etiqueta).length > String(cur.material).length) cur.material = String(etiqueta);
    map.set(key, cur);
  }
  return map;
}

function mapDesdeFilasAgg(filas) {
  /** @type {Map<string, { material: string, kg: number }>} */
  const map = new Map();
  for (const r of filas || []) {
    const key = normalizarClaveMaterial(r.material);
    map.set(key, { material: r.material, kg: r.peso_total || 0 });
  }
  return map;
}

function nombreDisplayPreferido(key, bod, ing, app, tr) {
  const candidatos = [bod?.material, ing?.material, app?.material, tr?.material].filter(Boolean);
  let best = "";
  for (const c of candidatos) {
    if (String(c).length > best.length) best = String(c);
  }
  return best || key;
}

function construirPayload(mapCat, bodAgg, ingMap, appAgg, trMap, costoKgRef, topN) {
  const keys = new Set([
    ...bodAgg.keys(),
    ...ingMap.keys(),
    ...appAgg.keys(),
    ...trMap.keys(),
  ]);

  /** @type {object[]} */
  const filasComparativo = [];
  let kgBod = 0;
  let kgIng = 0;
  let kgApp = 0;
  let kgTr = 0;
  let recaudadoTotal = 0;

  for (const key of keys) {
    const b = bodAgg.get(key);
    const i = ingMap.get(key);
    const a = appAgg.get(key);
    const t = trMap.get(key);
    const kgB = b?.kg ?? 0;
    const kgI = i?.kg ?? 0;
    const kgA = a?.kg ?? 0;
    const kgT = t?.kg ?? 0;
    const valor = i?.valor ?? 0;
    kgBod += kgB;
    kgIng += kgI;
    kgApp += kgA;
    kgTr += kgT;
    recaudadoTotal += valor;

    filasComparativo.push({
      material: nombreDisplayPreferido(key, b, i, a, t),
      key,
      kgBodega: kgB,
      kgIngresos: kgI,
      kgApp: kgA,
      kgTransporte: kgT,
      valorIngresos: valor,
      deltaBodVsTransporte: kgB - kgT,
    });
  }

  filasComparativo.sort((a, b) => {
    const ma = Math.max(a.kgBodega, a.kgIngresos, a.kgApp, a.kgTransporte);
    const mb = Math.max(b.kgBodega, b.kgIngresos, b.kgApp, b.kgTransporte);
    return mb - ma;
  });

  const sumValorExplicito = [...ingMap.values()].reduce((s, r) => s + (r.valor || 0), 0);
  const usarReparto = sumValorExplicito <= 0 && recaudadoTotal > 0;

  /** @type {object[]} */
  const filasMargen = [];
  for (const row of filasComparativo) {
    const kg = row.kgIngresos || row.kgBodega || row.kgApp;
    let valorMat = row.valorIngresos;
    if (usarReparto && kgIng > 0) {
      valorMat = recaudadoTotal * ((row.kgIngresos || 0) / kgIng);
    }
    const costoEst = (Number(costoKgRef) || 0) * (row.kgIngresos || 0);
    const margen = valorMat - costoEst;
    const margenPct = costoEst > 0 ? (margen / costoEst) * 100 : valorMat > 0 ? 100 : 0;
    filasMargen.push({
      material: row.material,
      key: row.key,
      kgReferencia: row.kgIngresos || row.kgBodega,
      valorEstimado: valorMat,
      costoEst,
      margen,
      margenPct,
    });
  }

  filasMargen.sort((a, b) => b.margen - a.margen);

  return {
    generadoEn: new Date(),
    mapCat,
    costoKgRef: Number(costoKgRef) || 0,
    topN: Math.min(50, Math.max(3, Number(topN) || 12)),
    recaudadoTotal,
    sumValorExplicito,
    kgBodegaTotal: kgBod,
    kgIngresosTotal: kgIng,
    kgAppTotal: kgApp,
    kgTransporteTotal: kgTr,
    numMateriales: keys.size,
    filasComparativo,
    filasMargen,
    docsIngresos: [...ingMap.values()].reduce((s, r) => s + r.docs, 0),
  };
}

function renderCards(p) {
  const root = $("stats-resumen-cards");
  if (!root) return;
  const cards = [
    {
      titulo: "Valor recaudado (ingresos)",
      valor: fmtCop(p.recaudadoTotal),
      sub:
        p.sumValorExplicito > 0
          ? "Suma de montos en registros de ingreso"
          : "Si no hay montos por registro, puede ser 0",
      dest: true,
    },
    {
      titulo: "Kg · bodega",
      valor: fmtKg(p.kgBodegaTotal),
      sub: "Inventario acumulado en registros de bodega",
    },
    {
      titulo: "Kg · ingresos",
      valor: fmtKg(p.kgIngresosTotal),
      sub: `≈ ${p.docsIngresos} registros leídos`,
    },
    {
      titulo: "Kg · app (categorías)",
      valor: fmtKg(p.kgAppTotal),
      sub: "Totales reportados en estadísticas de categorías",
    },
    {
      titulo: "Kg · transporte activo",
      valor: fmtKg(p.kgTransporteTotal),
      sub: "Carga declarada en transporte_activos",
    },
    {
      titulo: "Materiales distintos",
      valor: String(p.numMateriales),
      sub: "Claves unificadas por nombre normalizado",
    },
  ];

  root.innerHTML = cards
    .map(
      (c) => `
    <div class="stats-card${c.dest ? " destacado" : ""}">
      <h4>${escHtml(c.titulo)}</h4>
      <div class="valor">${escHtml(c.valor)}</div>
      <div class="sub">${escHtml(c.sub)}</div>
    </div>`
    )
    .join("");
}

function renderTablaComparativo(p) {
  const root = $("stats-comparativo");
  if (!root) return;
  if (!p.filasComparativo.length) {
    root.innerHTML = `<p class="stats-nota">No hay datos suficientes para comparar.</p>`;
    return;
  }
  const rows = p.filasComparativo
    .map(
      (r) => `
    <tr>
      <td>${escHtml(r.material)}</td>
      <td class="num">${textoPesoDesdeKg(r.kgBodega)}</td>
      <td class="num">${textoPesoDesdeKg(r.kgIngresos)}</td>
      <td class="num">${textoPesoDesdeKg(r.kgApp)}</td>
      <td class="num">${textoPesoDesdeKg(r.kgTransporte)}</td>
      <td class="num">${textoPesoDesdeKg(r.deltaBodVsTransporte)}</td>
      <td class="num">${fmtCop(r.valorIngresos).replace("$ ", "")}</td>
    </tr>`
    )
    .join("");
  const maxM = Math.max(...p.filasComparativo.map((r) => Math.max(r.kgBodega, r.kgIngresos, r.kgApp, 1)));
  root.innerHTML = `
    <table class="stats-tabla">
      <thead>
        <tr>
          <th>Material</th>
          <th class="num">Bodega</th>
          <th class="num">Ingresos</th>
          <th class="num">App</th>
          <th class="num">Transporte</th>
          <th class="num">Bodega − transp.</th>
          <th class="num">Valor ing.</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="stats-nota">Barras relativas al máximo de la tabla (${textoPesoDesdeKg(maxM)}).</p>
  `;
}

function renderRanking(p) {
  const root = $("stats-ranking");
  if (!root) return;
  const top = [...p.filasComparativo].sort((a, b) => {
    const ta = a.kgBodega + a.kgIngresos + a.kgApp;
    const tb = b.kgBodega + b.kgIngresos + b.kgApp;
    return tb - ta;
  });
  const max = Math.max(...top.map((r) => r.kgBodega + r.kgIngresos + r.kgApp), 1);
  if (!top.length) {
    root.innerHTML = `<p class="stats-nota">Sin datos.</p>`;
    return;
  }
  root.innerHTML = `
    <table class="stats-tabla">
      <thead>
        <tr>
          <th>#</th>
          <th>Material</th>
          <th class="num">Suma kg (bod+ing+app)</th>
          <th>Participación</th>
        </tr>
      </thead>
      <tbody>
        ${top
          .map((r, idx) => {
            const sum = r.kgBodega + r.kgIngresos + r.kgApp;
            const pct = max > 0 ? Math.round((sum / max) * 100) : 0;
            return `
          <tr>
            <td>${idx + 1}</td>
            <td>${escHtml(r.material)}</td>
            <td class="num">${textoPesoDesdeKg(sum)}</td>
            <td>
              <div class="bar-row">
                <div class="bar-fill" style="width:${pct}%;max-width:220px;"></div>
                <span style="font-size:0.78em;color:#888;">${pct}%</span>
              </div>
            </td>
          </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

function renderMargenes(p) {
  const root = $("stats-margenes");
  if (!root) return;
  const n = p.topN;
  const slice = p.filasMargen.slice(0, n);
  if (!slice.length) {
    root.innerHTML = `<p class="stats-nota">Sin filas para margen.</p>`;
    return;
  }
  root.innerHTML = `
    <table class="stats-tabla">
      <thead>
        <tr>
          <th>#</th>
          <th>Material</th>
          <th class="num">Kg ref.</th>
          <th class="num">Valor est.</th>
          <th class="num">Costo est.</th>
          <th class="num">Margen</th>
          <th class="num">Margen %</th>
        </tr>
      </thead>
      <tbody>
        ${slice
          .map((r, i) => {
            return `
          <tr>
            <td>${i + 1}</td>
            <td>${escHtml(r.material)}</td>
            <td class="num">${textoPesoDesdeKg(Number(r.kgReferencia || 0))}</td>
            <td class="num">${fmtCop(r.valorEstimado).replace("$ ", "")}</td>
            <td class="num">${fmtCop(r.costoEst).replace("$ ", "")}</td>
            <td class="num">${fmtCop(r.margen).replace("$ ", "")}</td>
            <td class="num">${Number(r.margenPct || 0).toFixed(1)}%</td>
          </tr>`;
          })
          .join("")}
      </tbody>
    </table>
    <p class="stats-nota">
      Costo estimado = kg ingresos × ${fmtCop(p.costoKgRef)} / kg (referencia). Margen = valor estimado − costo.
    </p>`;
}

function destroyCharts() {
  chartInstances.forEach((ch) => {
    try {
      ch.destroy();
    } catch (_) {}
  });
  chartInstances = [];
}

function renderCharts(p) {
  destroyCharts();
  const Chart = globalThis.Chart;
  if (typeof Chart !== "function") {
    console.warn("Chart.js no cargado");
    return;
  }

  const labels = p.filasComparativo.slice(0, 8).map((r) => {
    const s = String(r.material);
    return s.length > 22 ? s.slice(0, 20) + "…" : s;
  });
  const dsBod = p.filasComparativo.slice(0, 8).map((r) => r.kgBodega);
  const dsIng = p.filasComparativo.slice(0, 8).map((r) => r.kgIngresos);
  const dsApp = p.filasComparativo.slice(0, 8).map((r) => r.kgApp);
  const dsTr = p.filasComparativo.slice(0, 8).map((r) => r.kgTransporte);

  const ctx1 = $("stats-chart-comparativo");
  if (ctx1) {
    chartInstances.push(
      new Chart(ctx1, {
        type: "bar",
        data: {
          labels,
          datasets: [
            { label: "Bodega", data: dsBod, backgroundColor: "rgba(8,124,14,0.75)" },
            { label: "Ingresos", data: dsIng, backgroundColor: "rgba(77,166,255,0.75)" },
            { label: "App", data: dsApp, backgroundColor: "rgba(201,160,39,0.85)" },
            { label: "Transporte", data: dsTr, backgroundColor: "rgba(180,90,220,0.75)" },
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

  const topRec = p.filasMargen.slice(0, 8);
  const ctx2 = $("stats-chart-recaudo");
  if (ctx2 && topRec.length) {
    chartInstances.push(
      new Chart(ctx2, {
        type: "doughnut",
        data: {
          labels: topRec.map((r) => String(r.material).slice(0, 18)),
          datasets: [
            {
              data: topRec.map((r) => Math.max(0, r.valorEstimado)),
              backgroundColor: [
                "#087c0e",
                "#4da6ff",
                "#c9a028",
                "#b45edc",
                "#3ecf5c",
                "#e07b39",
                "#5fd4c0",
                "#d94a4a",
              ],
            },
          ],
        },
        options: {
          responsive: true,
          plugins: { legend: { position: "bottom", labels: { color: "#ccc", boxWidth: 12 } } },
        },
      })
    );
  }

  const topMar = p.filasMargen.slice(0, Math.min(p.topN, 10));
  const ctx3 = $("stats-chart-margen");
  if (ctx3 && topMar.length) {
    chartInstances.push(
      new Chart(ctx3, {
        type: "bar",
        data: {
          labels: topMar.map((r) => String(r.material).slice(0, 16)),
          datasets: [
            {
              label: "Margen COP (est.)",
              data: topMar.map((r) => r.margen),
              backgroundColor: "rgba(46,204,113,0.75)",
            },
          ],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          plugins: { legend: { labels: { color: "#ccc" } } },
          scales: {
            x: { ticks: { color: "#aaa" }, grid: { color: "#333" } },
            y: { ticks: { color: "#aaa" }, grid: { color: "#333" } },
          },
        },
      })
    );
  }
}

/** @type {{ puntos: object[], turnos: object[], nota: string }} */
let recaudosCache = { puntos: [], turnos: [], nota: "", error: false };

const CLAVES_PUNTO = [
  "puntoPago",
  "punto_pago",
  "puntoDePago",
  "puntoDePagoNombre",
  "caja",
  "sede",
  "puntoRecaudo",
  "nombrePunto",
  "punto",
];

const ESTADOS_ACTIVOS = new Set([
  "activo",
  "activa",
  "abierto",
  "abierta",
  "en_curso",
  "en curso",
  "active",
  "open",
]);

const ESTADOS_CERRADOS = new Set([
  "cerrado",
  "cerrada",
  "closed",
  "finalizado",
  "finalizada",
  "inactivo",
  "inactiva",
]);

function primerTexto(data, keys) {
  if (!data) return "";
  for (const k of keys) {
    const v = data[k];
    if (v == null) continue;
    const s = String(v).trim();
    if (s && s !== "—") return s;
  }
  return "";
}

function fmtFecha(v) {
  if (v == null || v === "") return "—";
  let d = null;
  if (typeof v?.toDate === "function") d = v.toDate();
  else if (typeof v === "object" && typeof v.seconds === "number") d = new Date(v.seconds * 1000);
  else if (typeof v === "number" && Number.isFinite(v)) d = new Date(v > 1e12 ? v : v * 1000);
  else d = new Date(String(v));
  if (!d || Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });
}

function leerRecaudoActual(data) {
  const preferidos = ["recaudoActual", "recaudo_actual", "montoActual", "recaudoTurno"];
  for (const k of preferidos) {
    if (data?.[k] == null || data[k] === "") continue;
    const n = leerValorMonetario({ valor: data[k] });
    if (n) return n;
  }
  return leerValorMonetario(data || {});
}

function esTurnoActivo(data, forzar) {
  if (forzar) return true;
  if (!data) return false;
  if (data.activo === true || data.abierto === true) return true;
  if (data.cerrado === true) return false;
  const est = String(data.estado ?? data.status ?? data.Estado ?? "")
    .trim()
    .toLowerCase();
  if (ESTADOS_CERRADOS.has(est)) return false;
  if (ESTADOS_ACTIVOS.has(est)) return true;
  if (data.fechaCierre || data.cierre || data.cerradoEn) return false;
  return false;
}

async function leerColeccion(nombre) {
  try {
    const snap = await getDocs(collection(db, nombre));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.warn("estadisticas recaudos", nombre, e);
    return [];
  }
}

async function primeraColeccionConDatos(nombres) {
  let usada = nombres[0];
  for (const nombre of nombres) {
    const docs = await leerColeccion(nombre);
    if (docs.length) return { nombre, docs };
    usada = nombre;
  }
  return { nombre: usada, docs: [] };
}

function nombrePuntoDoc(data) {
  return (
    primerTexto(data, ["nombre", "Nombre", "name", "titulo", "punto", "puntoPago", "caja"]) ||
    String(data?.id || "Punto")
  );
}

async function cargarTurnos(puntosDocs, coleccionPuntos) {
  const raiz = await leerColeccion("turnos");
  const activos = await leerColeccion("turnos_activos");
  /** @type {Map<string, object>} */
  const map = new Map();
  for (const d of raiz) map.set(d.id, { ...d, __forzarActivo: false });
  for (const d of activos) {
    const prev = map.get(d.id) || {};
    map.set(d.id, { ...prev, ...d, __forzarActivo: true });
  }
  if (map.size || !puntosDocs.length || !coleccionPuntos) return [...map.values()];

  await Promise.all(
    puntosDocs.slice(0, 40).map(async (p) => {
      for (const sub of ["turnos", "turnos_activos"]) {
        try {
          const snap = await getDocs(collection(db, coleccionPuntos, p.id, sub));
          snap.forEach((d) => {
            map.set(`${p.id}/${d.id}`, {
              id: d.id,
              ...d.data(),
              puntoId: d.data()?.puntoId || p.id,
              puntoNombre: d.data()?.puntoNombre || nombrePuntoDoc(p),
              __forzarActivo: sub === "turnos_activos",
            });
          });
        } catch (e) {
          console.warn("estadisticas turnos", p.id, sub, e);
        }
      }
    })
  );
  return [...map.values()];
}

function armarResumenPuntos(puntosDocs, turnos, registros) {
  /** @type {Map<string, { nombre: string, recaudo: number, turnos: number, recaudoPropio: boolean }>} */
  const map = new Map();

  const asegurar = (nombre) => {
    const limpio = String(nombre || "").trim();
    if (!limpio) return null;
    const key = normalizarClaveMaterial(limpio);
    if (!key) return null;
    const cur = map.get(key) || { nombre: limpio, recaudo: 0, turnos: 0, recaudoPropio: false };
    if (limpio.length > cur.nombre.length) cur.nombre = limpio;
    map.set(key, cur);
    return cur;
  };

  for (const p of puntosDocs) {
    const cur = asegurar(nombrePuntoDoc(p));
    if (!cur) continue;
    const propio = leerRecaudoActual(p);
    if (propio > 0) {
      cur.recaudoPropio = true;
      cur.recaudo += propio;
    }
    cur.id = p.id;
  }

  for (const data of registros || []) {
    const nombre = primerTexto(data, CLAVES_PUNTO);
    if (!nombre) continue;
    const cur = asegurar(nombre);
    if (!cur || cur.recaudoPropio) continue;
    cur.recaudo += leerValorMonetario(data);
  }

  const nombresPorId = new Map();
  for (const p of puntosDocs) nombresPorId.set(String(p.id), nombrePuntoDoc(p));

  const turnosActivos = [];
  for (const t of turnos) {
    if (!esTurnoActivo(t, t.__forzarActivo)) continue;
    const punto =
      primerTexto(t, ["puntoNombre", "puntoPago", "punto", "caja", "sede"]) ||
      nombresPorId.get(String(t.puntoId || t.puntoPagoId || "")) ||
      "Sin punto";
    const recaudo = leerRecaudoActual(t);
    const fila = {
      punto,
      operador: primerTexto(t, ["operadorNombre", "operador", "cajero", "usuario", "operadorId"]) || "—",
      inicio: fmtFecha(t.inicio ?? t.fechaInicio ?? t.abiertoEn ?? t.horaInicio ?? t.createdAt),
      recaudo,
      estado: "Activo",
    };
    turnosActivos.push(fila);
    const cur = asegurar(punto === "Sin punto" ? "" : punto);
    if (cur) {
      cur.turnos += 1;
      cur.recaudoTurnos = (cur.recaudoTurnos || 0) + recaudo;
    }
  }

  for (const cur of map.values()) {
    if (!cur.recaudoPropio && cur.recaudo === 0 && cur.recaudoTurnos) cur.recaudo = cur.recaudoTurnos;
  }

  turnosActivos.sort((a, b) => b.recaudo - a.recaudo || a.punto.localeCompare(b.punto, "es"));
  const puntos = [...map.values()].sort((a, b) => b.recaudo - a.recaudo || a.nombre.localeCompare(b.nombre, "es"));
  return { puntos, turnos: turnosActivos };
}

function renderPuntosResumen() {
  const cards = $("stats-puntos-resumen");
  const tabla = $("stats-puntos-tabla");
  if (!cards || !tabla) return;
  const { puntos, turnos, nota, error } = recaudosCache;
  if (error && !puntos.length) {
    cards.innerHTML = `<p class="stats-nota" style="grid-column:1/-1;">${escHtml(nota)}</p>`;
    tabla.innerHTML = "";
    return;
  }
  const total = puntos.reduce((s, p) => s + (Number(p.recaudo) || 0), 0);
  const max = puntos.reduce((m, p) => Math.max(m, Number(p.recaudo) || 0), 0);

  cards.innerHTML = `
    <div class="stats-card destacado">
      <h4>Recaudo total</h4>
      <div class="valor">${escHtml(fmtCop(total))}</div>
      <div class="sub">${puntos.length} punto${puntos.length === 1 ? "" : "s"} de pago</div>
    </div>
    <div class="stats-card">
      <h4>Turnos activos</h4>
      <div class="valor">${turnos.length}</div>
      <div class="sub">Con recaudo en curso</div>
    </div>
    <div class="stats-card">
      <h4>Mayor punto</h4>
      <div class="valor">${escHtml(puntos[0] ? fmtCop(puntos[0].recaudo) : "—")}</div>
      <div class="sub">${escHtml(puntos[0]?.nombre || "Sin datos")}</div>
    </div>`;

  if (!puntos.length) {
    tabla.innerHTML = `<p class="stats-nota">${escHtml(
      nota || "Todavía no hay recaudos por punto de pago."
    )}</p>`;
    return;
  }

  tabla.innerHTML = `
    <table class="stats-tabla">
      <thead>
        <tr>
          <th>Punto de pago</th>
          <th class="num">Recaudo</th>
          <th>Parte del total</th>
          <th class="num">Turnos activos</th>
        </tr>
      </thead>
      <tbody>
        ${puntos
          .map((p) => {
            const parte = total > 0 ? (p.recaudo / total) * 100 : 0;
            const ancho = max > 0 ? Math.max(4, (p.recaudo / max) * 100) : 0;
            return `
          <tr>
            <td>${escHtml(p.nombre)}</td>
            <td class="num">${escHtml(fmtCop(p.recaudo))}</td>
            <td>
              <div class="bar-row">
                <div class="bar-fill" style="width:${ancho.toFixed(1)}%;max-width:160px;"></div>
                <span>${parte.toFixed(1)}%</span>
              </div>
            </td>
            <td class="num">${p.turnos}</td>
          </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

function renderTurnos() {
  const root = $("stats-turnos-tabla");
  if (!root) return;
  const { turnos, nota, error } = recaudosCache;
  if (error && !turnos.length) {
    root.innerHTML = `<p class="stats-nota">${escHtml(nota || "No se pudieron leer los turnos.")}</p>`;
    return;
  }
  if (!turnos.length) {
    root.innerHTML = `<p class="stats-nota">No hay turnos activos en este momento.</p>`;
    return;
  }
  const suma = turnos.reduce((s, t) => s + (Number(t.recaudo) || 0), 0);
  root.innerHTML = `
    <table class="stats-tabla">
      <thead>
        <tr>
          <th>Punto de pago</th>
          <th>Operador</th>
          <th>Inicio</th>
          <th class="num">Recaudo actual</th>
          <th>Estado</th>
        </tr>
      </thead>
      <tbody>
        ${turnos
          .map(
            (t) => `
          <tr>
            <td>${escHtml(t.punto)}</td>
            <td>${escHtml(t.operador)}</td>
            <td>${escHtml(t.inicio)}</td>
            <td class="num">${escHtml(fmtCop(t.recaudo))}</td>
            <td><span class="stats-estado-activo">${escHtml(t.estado)}</span></td>
          </tr>`
          )
          .join("")}
        <tr>
          <td colspan="3"><strong>Total en turnos activos</strong></td>
          <td class="num"><strong>${escHtml(fmtCop(suma))}</strong></td>
          <td></td>
        </tr>
      </tbody>
    </table>`;
}

async function cargarRecaudos(registros) {
  try {
    const cat = await primeraColeccionConDatos(["puntos_pago", "puntosPago", "puntos_de_pago"]);
    const turnos = await cargarTurnos(cat.docs, cat.nombre);
    const resumen = armarResumenPuntos(cat.docs, turnos, registros);
    recaudosCache = {
      ...resumen,
      error: false,
      nota: resumen.puntos.length
        ? ""
        : "Cuando exista la colección puntos_pago, o cada ingreso traiga el punto de pago, el resumen se llena aquí.",
    };
  } catch (e) {
    console.error("cargarRecaudos:", e);
    recaudosCache = {
      puntos: [],
      turnos: [],
      error: true,
      nota: e?.message || "No se pudieron leer los recaudos.",
    };
  }
  renderPuntosResumen();
  if (!$("stats-turnos-panel")?.hidden) renderTurnos();
}

function toggleTurnos() {
  const panel = $("stats-turnos-panel");
  const btn = $("stats-btn-turnos");
  if (!panel || !btn) return;
  const abrir = panel.hidden;
  panel.hidden = !abrir;
  btn.setAttribute("aria-expanded", abrir ? "true" : "false");
  btn.textContent = abrir ? "Ocultar turnos activos" : "Ver turnos activos";
  if (abrir) {
    renderTurnos();
    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function mostrarError(msg) {
  const el = $("stats-error");
  if (!el) return;
  if (msg) {
    el.style.display = "block";
    el.textContent = msg;
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

async function cargarTodo() {
  mostrarError("");
  const costoKg = $("stats-costo-kg")?.value ?? "0";
  const topN = $("stats-top-n")?.value ?? "12";

  try {
    const [mapCat, appAggRaw, registros, bodDocs, trMapRaw] = await Promise.all([
      cargarMapaCategoriasPorId(),
      cargarTotalesDesdeAppMovil(),
      coleccionarRegistrosIngresosMaterial(),
      cargarDocsBodegaRegistros(),
      cargarKgTransportePorMaterial(),
    ]);

    const bodAggResult = agruparDocumentosBodegaPorMaterial(bodDocs, mapCat);
    /** @type {Map<string, { material: string, kg: number }>} */
    const bodAgg = new Map();
    for (const r of bodAggResult.filas) {
      bodAgg.set(normalizarClaveMaterial(r.material), {
        material: r.material,
        kg: r.peso_total,
      });
    }

    const ingMap = agruparIngresosKgValor(registros, mapCat);
    await cargarRecaudos(registros);
    const appMap = mapDesdeFilasAgg(appAggRaw.filas);

    const payload = construirPayload(mapCat, bodAgg, ingMap, appMap, trMapRaw, costoKg, topN);
    ultimoPayload = payload;

    renderCards(payload);
    renderTablaComparativo(payload);
    renderRanking(payload);
    renderMargenes(payload);
    renderCharts(payload);
  } catch (e) {
    console.error(e);
    mostrarError(e?.message || String(e));
    recaudosCache = {
      puntos: [],
      turnos: [],
      error: true,
      nota: "No se pudo cargar el resumen de recaudos. Active Online para leer Firestore.",
    };
    renderPuntosResumen();
  }
}

function exportPdf() {
  const p = ultimoPayload;
  if (!p || !globalThis.jspdf?.jsPDF) {
    alert("No hay datos o falta jsPDF.");
    return;
  }
  const { jsPDF } = globalThis.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const fecha = p.generadoEn.toLocaleString("es-CO");
  doc.setFontSize(14);
  doc.text("REPDIMAR — Informe de estadísticas", 14, 16);
  doc.setFontSize(10);
  doc.text(`Generado: ${fecha}`, 14, 22);
  doc.text(
    `Recaudado total (est.): ${fmtCop(p.recaudadoTotal)} | Costo/kg ref.: ${fmtCop(p.costoKgRef)}`,
    14,
    28
  );

  const bodyComp = p.filasComparativo.map((r) => [
    String(r.material).slice(0, 40),
    r.kgBodega.toFixed(2),
    r.kgIngresos.toFixed(2),
    r.kgApp.toFixed(2),
    r.kgTransporte.toFixed(2),
  ]);

  doc.autoTable({
    startY: 34,
    head: [["Material", "Bodega kg", "Ingresos kg", "App kg", "Transporte kg"]],
    body: bodyComp,
    styles: { fontSize: 8 },
    headStyles: { fillColor: [8, 124, 14] },
  });

  const yAfter = doc.lastAutoTable?.finalY ? doc.lastAutoTable.finalY + 10 : 50;
  const bodyMar = p.filasMargen.slice(0, p.topN).map((r) => [
    String(r.material).slice(0, 36),
    r.kgReferencia.toFixed(2),
    Math.round(r.valorEstimado),
    Math.round(r.costoEst),
    Math.round(r.margen),
    `${r.margenPct.toFixed(1)}%`,
  ]);

  doc.text("Rentabilidad (top materiales)", 14, yAfter);
  doc.autoTable({
    startY: yAfter + 4,
    head: [["Material", "Kg ref.", "Valor est.", "Costo est.", "Margen", "%"]],
    body: bodyMar,
    styles: { fontSize: 8 },
    headStyles: { fillColor: [40, 40, 40] },
  });

  doc.save(`repdimar-estadisticas-${Date.now()}.pdf`);
}

function exportXlsx() {
  const p = ultimoPayload;
  if (!p || typeof globalThis.XLSX === "undefined") {
    alert("No hay datos o falta SheetJS.");
    return;
  }
  const XLSX = globalThis.XLSX;
  const wb = XLSX.utils.book_new();

  const ws1 = XLSX.utils.aoa_to_sheet([
    ["REPDIMAR — Comparativo"],
    ["Generado", p.generadoEn.toISOString()],
    [],
    ["Material", "Bodega kg", "Ingresos kg", "App kg", "Transporte kg", "Bodega - Transp.", "Valor ingresos"],
    ...p.filasComparativo.map((r) => [
      r.material,
      r.kgBodega,
      r.kgIngresos,
      r.kgApp,
      r.kgTransporte,
      r.deltaBodVsTransporte,
      r.valorIngresos,
    ]),
  ]);
  XLSX.utils.book_append_sheet(wb, ws1, "Comparativo");

  const ws2 = XLSX.utils.aoa_to_sheet([
    ["Rentabilidad"],
    ["Costo/kg referencia", p.costoKgRef],
    [],
    ["Material", "Kg ref.", "Valor est.", "Costo est.", "Margen COP", "Margen %"],
    ...p.filasMargen.map((r) => [
      r.material,
      r.kgReferencia,
      r.valorEstimado,
      r.costoEst,
      r.margen,
      r.margenPct / 100,
    ]),
  ]);
  XLSX.utils.book_append_sheet(wb, ws2, "Rentabilidad");

  XLSX.writeFile(wb, `repdimar-estadisticas-${Date.now()}.xlsx`);
}

function exportWord() {
  const p = ultimoPayload;
  if (!p) {
    alert("No hay datos para exportar.");
    return;
  }

  const rowsC = p.filasComparativo
    .map(
      (r) =>
        `<tr><td>${escHtml(r.material)}</td><td>${r.kgBodega.toFixed(2)}</td><td>${r.kgIngresos.toFixed(
          2
        )}</td><td>${r.kgApp.toFixed(2)}</td><td>${r.kgTransporte.toFixed(2)}</td></tr>`
    )
    .join("");
  const rowsM = p.filasMargen
    .slice(0, p.topN)
    .map(
      (r) =>
        `<tr><td>${escHtml(r.material)}</td><td>${r.kgReferencia.toFixed(2)}</td><td>${Math.round(
          r.valorEstimado
        )}</td><td>${Math.round(r.costoEst)}</td><td>${Math.round(r.margen)}</td><td>${r.margenPct.toFixed(
          1
        )}%</td></tr>`
    )
    .join("");

  const html = `
    <h1>REPDIMAR — Estadísticas</h1>
    <p><strong>Generado:</strong> ${escHtml(p.generadoEn.toLocaleString("es-CO"))}</p>
    <p><strong>Recaudado total (est.):</strong> ${escHtml(fmtCop(p.recaudadoTotal))} &nbsp;|&nbsp;
    <strong>Costo/kg ref.:</strong> ${escHtml(fmtCop(p.costoKgRef))}</p>
    <h2>Comparativo</h2>
    <table border="1" cellpadding="4" cellspacing="0">
      <tr><th>Material</th><th>Bodega kg</th><th>Ingresos kg</th><th>App kg</th><th>Transporte kg</th></tr>
      ${rowsC}
    </table>
    <h2>Rentabilidad (top ${p.topN})</h2>
    <table border="1" cellpadding="4" cellspacing="0">
      <tr><th>Material</th><th>Kg ref.</th><th>Valor est.</th><th>Costo est.</th><th>Margen</th><th>%</th></tr>
      ${rowsM}
    </table>
  `;

  const blob = new Blob(
    [`\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Estadísticas REPDIMAR</title></head><body>${html}</body></html>`],
    { type: "application/msword" }
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `repdimar-estadisticas-${Date.now()}.doc`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function mostrarPrincipal(abrir) {
  const modulos = $("stats-modulos");
  const principal = $("stats-principal");
  if (modulos) modulos.hidden = abrir;
  if (principal) principal.hidden = !abrir;
  if (abrir) {
    requestAnimationFrame(() => {
      chartInstances.forEach((ch) => {
        try {
          ch.resize();
        } catch (_) {
          /* gráfica aún no lista */
        }
      });
    });
  }
}

function init() {
  $("stats-abrir-principal")?.addEventListener("click", () => mostrarPrincipal(true));
  $("stats-volver-modulos")?.addEventListener("click", () => mostrarPrincipal(false));
  $("stats-btn-refrescar")?.addEventListener("click", () => cargarTodo());
  $("stats-btn-turnos")?.addEventListener("click", toggleTurnos);
  $("stats-costo-kg")?.addEventListener("change", () => cargarTodo());
  $("stats-top-n")?.addEventListener("change", () => cargarTodo());
  $("stats-export-pdf")?.addEventListener("click", exportPdf);
  $("stats-export-xlsx")?.addEventListener("click", exportXlsx);
  $("stats-export-word")?.addEventListener("click", exportWord);
  cargarTodo();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
