// index.js - Panel administrativo: una lectura coordinada de Firestore + vistas enlazadas
import { db, collection, getDocs } from "./firebase-init.js?v=actualiza2";
import {
  agruparRegistrosIngresosPorMaterial,
  cargarMapaCategoriasPorId,
  cargarTotalesDesdeAppMovil,
  coleccionarRegistrosIngresosMaterial,
  etiquetaIngresoMaterial,
  etiquetaMaterialBodega,
  leerCantidadDoc,
  leerPesoKg,
  normalizarClaveMaterial,
  obtenerFechaUltimoRegistroApp,
} from "./recoleccion.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";
import {
  calcularTendenciaRecoleccion,
  construirResumenBodega,
  DIAS_VENTANA_TENDENCIA,
  fechaDesdeCampoIngreso,
  filasPorNombreMaterial,
  resumenBodegaConFiltro,
} from "./bodega-panel.js";
import { suscribirFirestoreAdministracion } from "./firestore-tiempo-real.js";
import {
  cargarFilasInventarioBodegaMismaVista,
  normalizarClaveMaterial as normalizarClaveInventario,
} from "./inventario-bodega-filas.js";
import {
  estaRepdimarOnline,
  obtenerEstadoOnline,
  REPDIMAR_ONLINE_EVENT,
} from "./repdimar-online.js?v=actualiza1";
import {
  guardarVistaPrevia,
  jsonAMap,
  leerVistaPrevia,
  mapAJson,
  textoFechaVistaPrevia,
} from "./repdimar-vista-previa.js";

const VISTA_PREVIA_INDEX = "index";

/** Cache del último panel (sin filtrar) para el selector de material. */
let cachePanel = null;

/** @type {{ destroy: () => void } | null} */
let chartInstBodega = null;
/** @type {{ destroy: () => void } | null} */
let chartInstIngresos = null;

function destruirChartInst(ch) {
  if (!ch) return;
  try {
    ch.destroy();
  } catch {
    /* ya destruido */
  }
}

/** Paleta para gráficos (tema oscuro). */
const CHART_COLORS = [
  "#2ecc71",
  "#3498db",
  "#9b59b6",
  "#e67e22",
  "#1abc9c",
  "#e74c3c",
  "#f1c40f",
  "#95a5a6",
];

function actualizarGraficasIndex() {
  try {
  const ChartCtor = /** @type {any} */ (window).Chart;
  if (!ChartCtor || !cachePanel) return;

  const sel = document.getElementById("filtro-material-panel");
  const v = (sel?.value || "").trim();
  const resIng = v
    ? resumenIngConFiltro(cachePanel.resumenIng, v)
    : cachePanel.resumenIng;

  const canvasB = /** @type {HTMLCanvasElement | null} */ (
    document.getElementById("index-chart-bodega")
  );
  const canvasI = /** @type {HTMLCanvasElement | null} */ (
    document.getElementById("index-chart-ingresos")
  );
  if (!canvasB || !canvasI) return;

  destruirChartInst(chartInstBodega);
  destruirChartInst(chartInstIngresos);
  chartInstBodega = null;
  chartInstIngresos = null;

  const comparativo = new Map();
  const sumarComparativo = (fila, campo, cantidad) => {
    const material = String(fila?.material || "—").trim() || "—";
    const key = normalizarClaveMaterial(material);
    const cur =
      comparativo.get(key) || {
        material,
        bodega: 0,
        ingresos: 0,
      };
    cur[campo] += Number(cantidad) || 0;
    if (material.length > String(cur.material).length) cur.material = material;
    comparativo.set(key, cur);
  };
  const filasBodegaInventario = (cachePanel.filasInventarioBodega || []).filter(
    (r) =>
      !v ||
      normalizarClaveInventario(r.material || "") ===
        normalizarClaveInventario(v)
  );
  filasBodegaInventario.forEach((r) =>
    sumarComparativo(r, "bodega", r.kg)
  );
  (resIng.filasMaterial || []).forEach((r) =>
    sumarComparativo(r, "ingresos", r.peso_total)
  );

  const filasB = [...comparativo.values()]
    .filter((r) => r.bodega > 0 || r.ingresos > 0)
    .sort((a, b) => b.bodega + b.ingresos - (a.bodega + a.ingresos))
    .slice(0, v ? 12 : 8);
  const labelsB = filasB.map((r) =>
    String(r.material || "—").length > 18
      ? `${String(r.material).slice(0, 16)}…`
      : String(r.material || "—")
  );
  const dataBodegaComp = filasB.map((r) => Number(r.bodega) || 0);
  const dataIngresosComp = filasB.map((r) => Number(r.ingresos) || 0);

  chartInstBodega = new ChartCtor(canvasB, {
    type: "bar",
    data: {
      labels: labelsB.length ? labelsB : ["Sin datos"],
      datasets: [
        {
          label: "Bodega (kg)",
          data: labelsB.length ? dataBodegaComp : [0],
          backgroundColor: "rgba(46, 204, 113, 0.78)",
          borderColor: "rgba(160, 245, 180, 0.65)",
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: "ingresos_material (kg)",
          data: labelsB.length ? dataIngresosComp : [0],
          backgroundColor: "rgba(255, 107, 107, 0.72)",
          borderColor: "rgba(255, 180, 180, 0.65)",
          borderWidth: 1,
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: "top",
          labels: { color: "#c8d8cc", boxWidth: 10, font: { size: 10 } },
        },
        tooltip: {
          callbacks: {
            label: (ctx) =>
              `${ctx.dataset.label || ""}: ${textoPesoDesdeKg(Number(ctx.raw))}`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: "#c8d8cc", maxRotation: 35, font: { size: 10 } },
          grid: { color: "rgba(255,255,255,0.04)" },
        },
        y: {
          beginAtZero: true,
          ticks: { color: "#9aa", maxTicksLimit: 6 },
          grid: { color: "rgba(255,255,255,0.06)" },
        },
      },
    },
  });

  const filasI = [...(resIng.filasMaterial || [])]
    .sort((a, b) => Number(b.peso_total) - Number(a.peso_total))
    .slice(0, 8);
  const labelsI = filasI.map((r) =>
    String(r.material || "—").length > 14
      ? `${String(r.material).slice(0, 12)}…`
      : String(r.material || "—")
  );
  const dataI = filasI.map((r) => Number(r.peso_total) || 0);
  const colorsI = filasI.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]);

  chartInstIngresos = new ChartCtor(canvasI, {
    type: "doughnut",
    data: {
      labels: labelsI.length ? labelsI : ["Sin datos"],
      datasets: [
        {
          data: labelsI.length ? dataI : [1],
          backgroundColor: labelsI.length
            ? colorsI
            : ["rgba(80,80,80,0.5)"],
          borderColor: "#1a221a",
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "right",
          labels: { color: "#bbb", boxWidth: 10, font: { size: 10 } },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const kg = Number(ctx.raw) || 0;
              return `${ctx.label}: ${textoPesoDesdeKg(kg)}`;
            },
          },
        },
      },
    },
  });
  } catch (e) {
    console.error("actualizarGraficasIndex:", e);
  }
}

function resumenIngConFiltro(base, valor) {
  const v = (valor || "").trim();
  if (!v) return { ...base, filtroActivo: null };
  const filas = filasPorNombreMaterial(base.filasMaterial, v);
  const total_docs = filas.reduce((s, r) => s + r.num_docs, 0);
  const total_peso = filas.reduce((s, r) => s + r.peso_total, 0);
  const peso_promedio =
    total_docs > 0 ? (total_peso / total_docs).toFixed(2) : "0.00";
  return {
    ...base,
    filasMaterial: filas,
    total_ingresos: total_docs,
    total_peso: total_peso.toFixed(2),
    peso_promedio,
    filtroActivo: v,
  };
}

/** Kilos reales del material: ingresos + bodega. Una categoría vacía cuenta 0. */
function totalesMaterialPanel(nombre, panel) {
  const key = normalizarClaveMaterial(nombre);
  let kgIng = 0;
  let kgBod = 0;
  for (const r of panel?.resumenIng?.filasMaterial || []) {
    if (normalizarClaveMaterial(r.material) !== key) continue;
    kgIng += Number(r.peso_total) || 0;
  }
  for (const r of panel?.filasInventarioBodega || []) {
    if (normalizarClaveMaterial(r.material) !== key) continue;
    kgBod += Number(r.kg) || 0;
    const g = Number(r.gPersistido);
    if (Number.isFinite(g) && g > 0) kgBod = Math.max(kgBod, g);
  }
  if (kgIng <= 0 && kgBod <= 0 && panel) {
    const t = calcularTotalesPlastico(
      panel.registrosIng,
      panel.snapshotBodega,
      panel.appMovil,
      panel.mapCat,
      nombre
    );
    kgIng = Number(t.kg_ingresos) || 0;
    kgBod = Number(t.kg_bodega) || 0;
  }
  return { kgIng, kgBod, total: kgIng + kgBod };
}

function ordenarMaterialesPorDisponibilidad(nombres, panel) {
  return [...nombres].sort((a, b) => {
    const da = totalesMaterialPanel(a, panel).total;
    const db = totalesMaterialPanel(b, panel).total;
    const aTiene = da > 0 ? 1 : 0;
    const bTiene = db > 0 ? 1 : 0;
    if (aTiene !== bTiene) return bTiene - aTiene;
    if (da !== db) return db - da;
    return a.localeCompare(b, "es");
  });
}

function poblarSelectorMaterial(panel) {
  const sel = document.getElementById("filtro-material-panel");
  if (!sel || !panel) return;
  const prev = sel.value;
  const nombres = new Set();
  const mapCat = panel.mapCat instanceof Map ? panel.mapCat : new Map();
  mapCat.forEach((n) => {
    if (n && String(n).trim()) nombres.add(String(n).trim());
  });
  (panel.resumenBodega?.filasBodega || []).forEach((r) => {
    if (r.material) nombres.add(r.material);
  });
  (panel.resumenIng?.filasMaterial || []).forEach((r) => {
    if (r.material) nombres.add(r.material);
  });
  const sorted = ordenarMaterialesPorDisponibilidad(nombres, panel);
  sel.replaceChildren();
  const o0 = document.createElement("option");
  o0.value = "";
  o0.textContent = "Todos los materiales";
  sel.appendChild(o0);
  sorted.forEach((n) => {
    const o = document.createElement("option");
    o.value = n;
    o.textContent = n;
    sel.appendChild(o);
  });
  if ([...sel.options].some((op) => op.value === prev)) sel.value = prev;
}

function aplicarFiltroMaterial(valor) {
  if (!cachePanel) return;
  const v = (valor || "").trim();
  const plastic = calcularTotalesPlastico(
    cachePanel.registrosIng,
    cachePanel.snapshotBodega,
    cachePanel.appMovil,
    cachePanel.mapCat,
    v
  );
  if (!v) {
    renderizarResumenBodega(cachePanel.resumenBodega);
    renderizarResumenIngresos(cachePanel.resumenIng);
  } else {
    renderizarResumenBodega(
      resumenBodegaConFiltro(cachePanel.resumenBodega, v, cachePanel)
    );
    renderizarResumenIngresos(resumenIngConFiltro(cachePanel.resumenIng, v));
  }
  actualizarBannerMaterial(v);
  renderizarVistaTotalizadores(v, plastic);
  actualizarGraficasIndex();
}

function escHtml(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

/** Miles con punto, decimales con coma (norma española). */
function formatearEnteroEs(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return String(n ?? "");
  return Math.round(x).toLocaleString("es-ES", { maximumFractionDigits: 0 });
}

function formatearDecimalEs(n, decimales = 2) {
  const num =
    typeof n === "string"
      ? parseFloat(String(n).trim().replace(/\s/g, "").replace(",", "."))
      : Number(n);
  if (!Number.isFinite(num)) return String(n ?? "");
  return num.toLocaleString("es-ES", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
}

function formatearCantidadEs(val) {
  const x = Number(val);
  if (!Number.isFinite(x)) return String(val ?? "");
  if (Number.isInteger(x))
    return x.toLocaleString("es-ES", { maximumFractionDigits: 0 });
  return x.toLocaleString("es-ES", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function colorHexSeguro(c, fallback = "#888") {
  return typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c.trim())
    ? c.trim()
    : fallback;
}

function esEtiquetaPlastico(texto) {
  if (!texto || typeof texto !== "string") return false;
  const n = texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (n.includes("plastico") || n.includes("plastic")) return true;
  if (
    n.includes("polipropileno") ||
    n.includes("polietileno") ||
    n.includes("poliestireno")
  )
    return true;
  if (n.includes("pvc") || n.includes("hdpe") || n.includes("ldpe")) return true;
  if (/\bpet\b/.test(n)) return true;
  return false;
}

/**
 * Totales para el bloque inferior del índice (sin nuevas lecturas).
 * Sin filtro: solo materiales clasificados como plástico (PET, PE, etc.).
 * Con filtro: peso total de ese nombre en todas las fuentes (Electrónicos, vidrio, etc.).
 */
function calcularTotalesPlastico(
  registrosIng,
  snapshotBodega,
  appMovil,
  categoriasPorId = null,
  materialFiltro = ""
) {
  let kgBodega = 0;
  let kgIngresos = 0;
  let kgAppCategorias = 0;

  const filtro = (materialFiltro || "").trim();
  const modoSoloPlasticoGlobal = !filtro;

  const coincideMaterialSeleccionado = (nombreEtiqueta) => {
    if (!filtro) return true;
    return (
      normalizarClaveMaterial(nombreEtiqueta || "") ===
      normalizarClaveMaterial(filtro)
    );
  };

  /** Sin selector: solo plásticos. Con material elegido: cuenta cualquier tipo con ese nombre. */
  const pasaReglaTipo = (nombreEtiqueta) => {
    if (!modoSoloPlasticoGlobal) return true;
    return esEtiquetaPlastico(nombreEtiqueta);
  };

  if (snapshotBodega && !snapshotBodega.empty) {
    snapshotBodega.forEach((d) => {
      const data = d.data();
      const nom = etiquetaMaterialBodega(data, categoriasPorId);
      if (!pasaReglaTipo(nom)) return;
      if (!coincideMaterialSeleccionado(nom)) return;
      kgBodega += leerPesoKg(data);
    });
  }

  registrosIng.forEach((data) => {
    const nom = etiquetaIngresoMaterial(data, categoriasPorId);
    if (!pasaReglaTipo(nom)) return;
    if (!coincideMaterialSeleccionado(nom)) return;
    kgIngresos += leerPesoKg(data);
  });

  if (appMovil && !appMovil.vacio && appMovil.filas) {
    appMovil.filas.forEach((r) => {
      const nom = r.material;
      if (!pasaReglaTipo(nom)) return;
      if (!coincideMaterialSeleccionado(nom)) return;
      kgAppCategorias += r.peso_total;
    });
  }

  return {
    kg_bodega: kgBodega + kgAppCategorias,
    kg_ingresos: kgIngresos,
  };
}

function construirResumenIngresos(
  registros,
  appMovil,
  categoriasPorId = null
) {
  try {
    if (!registros.length) {
      if (appMovil && !appMovil.vacio && appMovil.filas?.length) {
        let total_peso = 0;
        appMovil.filas.forEach((r) => {
          total_peso += r.peso_total;
        });
        const n = appMovil.filas.length;
        const peso_promedio =
          appMovil.docs_global > 0
            ? (total_peso / appMovil.docs_global).toFixed(2)
            : n > 0
              ? (total_peso / n).toFixed(2)
              : "0.00";
        return {
          total_ingresos: appMovil.docs_global || n,
          total_peso: total_peso.toFixed(2),
          peso_promedio,
          ultimo_ingreso: "App → Firestore",
          filasMaterial: appMovil.filas,
          fuente: "app",
        };
      }
      return {
        total_ingresos: 0,
        total_peso: "0.00",
        peso_promedio: "0.00",
        ultimo_ingreso: "N/A",
        filasMaterial: [],
        fuente: "vacío",
      };
    }

    let total_peso = 0;
    let ultimo_ingreso = new Date(0);

    registros.forEach((data) => {
      total_peso += leerPesoKg(data);
      const fecha = fechaDesdeCampoIngreso(data);
      if (fecha && !Number.isNaN(fecha.getTime()) && fecha > ultimo_ingreso) {
        ultimo_ingreso = fecha;
      }
    });

    const n = registros.length;
    const peso_promedio = n > 0 ? (total_peso / n).toFixed(2) : "0.00";
    const aggMat = agruparRegistrosIngresosPorMaterial(
      registros,
      categoriasPorId
    );

    return {
      total_ingresos: n,
      total_peso: total_peso.toFixed(2),
      peso_promedio,
      ultimo_ingreso:
        ultimo_ingreso > new Date(0)
          ? ultimo_ingreso.toLocaleDateString("es-ES")
          : "N/A",
      filasMaterial: aggMat.filas,
      fuente: "ingresos_material",
    };
  } catch (error) {
    console.error("Error al cargar ingresos:", error);
    return {
      total_ingresos: 0,
      total_peso: "0.00",
      peso_promedio: "0.00",
      ultimo_ingreso: "Error",
      filasMaterial: [],
      fuente: "error",
      error,
    };
  }
}

function renderizarTotalizadorPlastico(
  { kg_bodega, kg_ingresos },
  materialFiltro = ""
) {
  const contenedor = document.getElementById("totalizador-plastico");
  if (!contenedor) {
    console.error("No se encontró #totalizador-plastico");
    return;
  }

  const tituloSeccion = document.getElementById("titulo-seccion-plastico");
  const filtroTitulo = (materialFiltro || "").trim();
  if (tituloSeccion) {
    if (!filtroTitulo) {
      tituloSeccion.textContent = "♻️ Total plástico reunido";
    } else if (esEtiquetaPlastico(filtroTitulo)) {
      tituloSeccion.textContent = `♻️ Plástico reunido · ${filtroTitulo}`;
    } else {
      tituloSeccion.textContent = `⚖️ Peso total · ${filtroTitulo}`;
    }
  }

  const reunido = textoPesoDesdeKg(kg_ingresos);
  const bodega = textoPesoDesdeKg(kg_bodega);
  const filtro = (materialFiltro || "").trim();
  const filtroEsPlastico = !filtro || esEtiquetaPlastico(filtro);

  const bloqueTipo = filtro
    ? `<p style="margin:0 0 10px 0;color:#cfe8ff;font-size:0.9em;font-weight:600;">Material seleccionado: <span style="color:#7ecbff;">${escHtml(filtro)}</span>${filtroEsPlastico ? "" : " <span style=\"font-size:0.78em;color:#9ab;font-weight:400;\">(no solo plástico)</span>"}</p>`
    : `<p style="margin:0 0 10px 0;color:#9ec9e8;font-size:0.8em;">Todos los materiales <strong style="color:#b8d9f0;">plásticos</strong> detectados en los datos (PET, PE, PVC, etc.)</p>`;

  const lineaIng = filtro
    ? `Peso en <strong>ingresos_material</strong> · ${escHtml(filtro)}`
    : `Peso en <strong>ingresos_material</strong> (solo registros clasificados como plástico)`;

  const lineaBod = filtro
    ? `<strong>Bodega</strong> + estadísticas app · mismo material`
    : `Plástico en <strong>bodega</strong> + estadísticas app`;

  const alcance = filtro
    ? `Suma el peso (p. ej. campo <code>b</code>) de todos los registros con el nombre «${escHtml(filtro)}» en ingresos, bodega y app.`
    : `Suma todos los registros que el panel clasifica como plástico.`;

  contenedor.innerHTML = `
      ${bloqueTipo}
      <p style="margin:0;color:#9ec9e8;font-size:0.78em;">${lineaIng}</p>
      <p class="valor-principal">${reunido}</p>
      <p class="sub-linea">${lineaBod}: <span style="color:#cfe8ff;font-weight:600;">${bodega}</span></p>
      <p class="leyenda" style="margin-top:10px;">${alcance} El selector de arriba actualiza este bloque.</p>
    `;
}

/** Lista única de nombres de material (mismo criterio que el selector). */
function listaMaterialesDesdePanel(panel) {
  if (!panel) return [];
  const nombres = new Set();
  panel.mapCat.forEach((n) => {
    if (n && String(n).trim()) nombres.add(String(n).trim());
  });
  (panel.resumenBodega.filasBodega || []).forEach((r) => {
    if (r.material) nombres.add(String(r.material).trim());
  });
  (panel.resumenIng.filasMaterial || []).forEach((r) => {
    if (r.material) nombres.add(String(r.material).trim());
  });
  const conPeso = [...nombres].filter((n) => totalesMaterialPanel(n, panel).total > 0);
  return ordenarMaterialesPorDisponibilidad(conPeso, panel);
}

/** Tarjeta compacta estilo totalizador para un material concreto. */
function tarjetaMaterialMiniHtml(nombre, kgIng, kgBod) {
  const esPl = esEtiquetaPlastico(nombre);
  const icon = esPl ? "♻️" : "⚖️";
  const reunido = textoPesoDesdeKg(kgIng);
  const bodega = textoPesoDesdeKg(kgBod);
  const lineaIng = `Peso en <strong>ingresos_material</strong> · ${escHtml(nombre)}`;
  const lineaBod = `<strong>Bodega</strong> + estadísticas app · mismo material`;
  const ley = `Suma el peso de los registros con el nombre «${escHtml(nombre)}». Elija este nombre en el selector para ver solo este material en las tablas.`;
  return `
    <article class="idx-tot-mat-card totalizador-plastico-card">
      <p style="margin:0 0 6px;color:#cfe8ff;font-size:0.78em;font-weight:700;">${icon} ${escHtml(nombre)}</p>
      <p style="margin:0;color:#9ec9e8;font-size:0.68em;">${lineaIng}</p>
      <p class="valor-principal">${reunido}</p>
      <p class="sub-linea">${lineaBod}: <span style="color:#cfe8ff;font-weight:600;">${bodega}</span></p>
      <p class="leyenda">${ley}</p>
      <div class="idx-links">
        <a href="historial.html">Historial</a>
        <a href="transporte.html">Transporte</a>
        <a href="ayuda.html">Ayuda</a>
      </div>
    </article>`;
}

function actualizarBannerMaterial(valorFiltro) {
  const el = document.getElementById("idx-material-filtro-banner");
  if (!el) return;
  const v = (valorFiltro || "").trim();
  if (!v) {
    el.innerHTML =
      "Material: <strong>todos los materiales</strong> — una tarjeta por cada nombre detectado en datos.";
  } else {
    el.innerHTML = `Material: <strong>${escHtml(v)}</strong> — vista detallada y total compacto.`;
  }
}

/**
 * Con filtro vacío: cuadrícula de tarjetas (una por material).
 * Con material elegido: una sola tarjeta (totalizador clásico).
 * @param {{ kg_bodega: number; kg_ingresos: number }} plastic
 */
function renderizarVistaTotalizadores(valorFiltro, plastic) {
  const grid = document.getElementById("totalizadores-materiales-grid");
  const singleWrap = document.getElementById("totalizador-single-wrap");
  const v = (valorFiltro || "").trim();

  if (!v) {
    if (singleWrap) singleWrap.hidden = true;
    if (!grid || !cachePanel) return;
    grid.hidden = false;
    const mats = listaMaterialesDesdePanel(cachePanel);
    if (!mats.length) {
      grid.innerHTML =
        '<p class="idx-tot-empty">No hay materiales listados en <code>categorias</code>, bodega ni ingresos.</p>';
      return;
    }
    const parts = mats.map((m) => {
      const t = totalesMaterialPanel(m, cachePanel);
      return tarjetaMaterialMiniHtml(m, t.kgIng, t.kgBod);
    });
    grid.innerHTML = parts.join("");
    return;
  }

  if (grid) {
    grid.hidden = true;
    grid.innerHTML = "";
  }
  if (singleWrap) singleWrap.hidden = false;
  renderizarTotalizadorPlastico(plastic, v);
}

function tablaBodegaHtml(filas) {
  const filasTabla = filas
    .map(
      (r) => `
        <tr>
          <td style="text-align:left;padding:8px 10px;border-bottom:1px solid #243;color:#eee;">${escHtml(r.material)}</td>
          <td style="text-align:right;padding:8px 10px;border-bottom:1px solid #243;color:#9f9;font-weight:600;">${formatearEnteroEs(r.num_docs)}</td>
          <td style="text-align:right;padding:8px 10px;border-bottom:1px solid #243;color:#9fdf9f;">${textoPesoDesdeKg(r.peso_total)}</td>
          <td style="text-align:right;padding:8px 10px;border-bottom:1px solid #243;color:#aaa;">${formatearCantidadEs(r.cantidad_total)}</td>
        </tr>`
    )
    .join("");

  return `
      <div id="bodega" style="margin-top:14px;padding:12px 14px;background:#152515;border-radius:6px;border:1px solid #2a5a2a;">
        <p style="margin:0 0 10px 0;color:#9fdf9f;font-size:0.82em;font-weight:bold;">Por nombre en bodega / inventario (registros + kg + cantidad)</p>
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:0.85em;">
            <thead>
              <tr>
                <th style="text-align:left;padding:8px 10px;background:#1a3a1a;color:#ccc;border-bottom:2px solid #087c0e;">Material / categoría</th>
                <th style="text-align:right;padding:8px 10px;background:#1a3a1a;color:#ccc;border-bottom:2px solid #087c0e;">Registros</th>
                <th style="text-align:right;padding:8px 10px;background:#1a3a1a;color:#ccc;border-bottom:2px solid #087c0e;">Peso</th>
                <th style="text-align:right;padding:8px 10px;background:#1a3a1a;color:#ccc;border-bottom:2px solid #087c0e;">valor total</th>
              </tr>
            </thead>
            <tbody>${filasTabla}</tbody>
          </table>
        </div>
      </div>`;
}

function resumenBodegaDesdeInventarioReal(resumenBase, filasInventarioBodega) {
  const filas = (filasInventarioBodega || []).map((r) => ({
    material: r.material,
    peso_total: Number(r.kg) || 0,
    cantidad_total: Number(r.cant) || 0,
    num_docs: Number(r.docs) || 0,
  }));

  if (!filas.length) return resumenBase;

  const filasConDatos = filas.filter(
    (r) => r.peso_total > 0 || r.cantidad_total > 0 || r.num_docs > 0
  );
  const filasResumen = filasConDatos.length ? filasConDatos : filas;

  return {
    ...resumenBase,
    total_items: filasResumen.reduce((s, r) => s + r.num_docs, 0),
    peso_total: filasResumen.reduce((s, r) => s + r.peso_total, 0).toFixed(2),
    cantidad_global: filasResumen.reduce((s, r) => s + r.cantidad_total, 0),
    categorias: filasResumen.length,
    filasBodega: filasResumen,
    fuente: "bodega_registros",
  };
}

function renderizarResumenBodega(resumen) {
  const contenedor = document.getElementById("resumen-bodega");
  if (!contenedor) {
    console.error("No se encontró #resumen-bodega");
    return;
  }

  const filas = resumen.filasBodega || [];
  const bloqueDetalle =
    filas.length > 0
      ? tablaBodegaHtml(filas)
      : `
      <div id="bodega" style="margin-top:14px;padding:12px 14px;background:#1a1818;border-radius:6px;border:1px solid #444;color:#888;font-size:0.82em;">
        Sin filas por material en <code>bodega</code>. Si la app tiene datos, aparecen arriba los totales vía estadísticas.
      </div>`;

  let sub =
    resumen.fuente === "app"
      ? "Origen: estadísticas de la app (colección <code>bodega</code> vacía)."
      : resumen.fuente === "bodega_registros"
        ? "Origen: registros reales en <code>bodega/{persona}/registros</code> (peso desde <code>pesoFinal</code> y campos equivalentes)."
      : resumen.fuente === "bodega+app"
        ? "Origen: colección <code>bodega</code> en Firestore + estadísticas de la app (mismos nombres unidos por categoría)."
        : resumen.fuente === "bodega"
          ? "Origen: colección <code>bodega</code> en Firestore."
          : "";

  if (resumen.ingresos_fallback && resumen.filtroActivo) {
    sub =
      "Este material no tiene filas en <code>bodega</code> ni en estadísticas app con ese nombre; los totales mostrados son solo de <strong>ingresos_material</strong> (misma categoría).";
  }

  const avisoFiltro = resumen.filtroActivo
    ? `<p style="margin:0 0 10px 0;padding:8px 10px;background:#1a2a1a;border-radius:4px;font-size:0.78em;color:#9c9;border-left:3px solid #087c0e;">Mostrando solo: <strong>${escHtml(resumen.filtroActivo)}</strong> · los totales de las tarjetas corresponden a ese material.</p>`
    : "";

  const tend = resumen.tendencia_recoleccion;
  const colorTend = colorHexSeguro(tend?.color);
  const textoTend = tend?.texto ?? "—";
  const detalleTend =
    tend?.detalle ??
    `Comparación en ingresos_material: últimos ${DIAS_VENTANA_TENDENCIA} d frente a los ${DIAS_VENTANA_TENDENCIA} d anteriores (necesita fechas en los registros).`;

  contenedor.innerHTML = `
      <div class="idx-dense">
      ${avisoFiltro}
      <p style="margin:0 0 8px 0;color:#8a8;font-size:0.72em;line-height:1.35;">${sub}</p>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 6px;">
        <div style="background-color: #1a3a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #087c0e;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Total registros</p>
          <p style="margin: 2px 0 0 0; color: #0f0; font-size: 1.12em; font-weight: bold;">${formatearEnteroEs(resumen.total_items)}</p>
        </div>
        <div style="background-color: #1a3a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #087c0e;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Peso total (material${resumen.filtroActivo ? " filtrado" : ""})</p>
          <p style="margin: 2px 0 0 0; color: #0f0; font-size: 1.12em; font-weight: bold;">${textoPesoDesdeKg(resumen.peso_total)}</p>
        </div>
        <div style="background-color: #1a3a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #087c0e;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Tipos de material</p>
          <p style="margin: 2px 0 0 0; color: #0f0; font-size: 1.12em; font-weight: bold;">${formatearEnteroEs(resumen.categorias)}</p>
        </div>
        <div style="background-color: #1a3a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #087c0e;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Variación recolección</p>
          <p style="margin: 2px 0 0 0; color: ${colorTend}; font-size: 0.95em; font-weight: bold;line-height:1.25;">${escHtml(String(textoTend))}</p>
          <p style="margin: 4px 0 0 0; color: #888; font-size: 0.64em; line-height: 1.3;">${escHtml(detalleTend)}</p>
        </div>
      </div>
      ${bloqueDetalle}
      </div>`;
}

function renderizarResumenIngresos(resumen) {
  const contenedor = document.getElementById("resumen-ingresos");
  if (!contenedor) {
    console.error("No se encontró #resumen-ingresos");
    return;
  }

  const filas = resumen.filasMaterial || [];
  const filasTabla = filas
    .map(
      (r) => `
        <tr>
          <td style="text-align:left;padding:8px 10px;border-bottom:1px solid #422;color:#eee;">${escHtml(r.material)}</td>
          <td style="text-align:right;padding:8px 10px;border-bottom:1px solid #422;color:#fcc;font-weight:600;">${formatearEnteroEs(r.num_docs)}</td>
          <td style="text-align:right;padding:8px 10px;border-bottom:1px solid #422;color:#9fdf9f;">${textoPesoDesdeKg(r.peso_total)}</td>
        </tr>`
    )
    .join("");

  const bloqueMaterial =
    filas.length > 0
      ? `
      <div id="material" style="margin-top:14px;padding:12px 14px;background:#2d1515;border-radius:6px;border:1px solid #633;">
        <p style="margin:0 0 10px 0;color:#ffb3b3;font-size:0.82em;font-weight:bold;">Material · mismo criterio que Recolección (nombre + registros + kg)</p>
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:0.85em;">
            <thead>
              <tr>
                <th style="text-align:left;padding:8px 10px;background:#3a1a1a;color:#ccc;border-bottom:2px solid #ff6b6b;">Nombre del material</th>
                <th style="text-align:right;padding:8px 10px;background:#3a1a1a;color:#ccc;border-bottom:2px solid #ff6b6b;">Registros</th>
                <th style="text-align:right;padding:8px 10px;background:#3a1a1a;color:#ccc;border-bottom:2px solid #ff6b6b;">Peso</th>
              </tr>
            </thead>
            <tbody>${filasTabla}</tbody>
          </table>
        </div>
      </div>`
      : `
      <div id="material" style="margin-top:14px;padding:12px 14px;background:#251818;border-radius:6px;border:1px solid #444;color:#888;font-size:0.82em;">
        Sin filas por material (sin datos en <code>ingresos_material</code> ni en estadísticas de la app).
      </div>`;

  const subIng =
    resumen.fuente === "ingresos_material"
      ? "Origen: <code>ingresos_material</code> (raíz + subcolecciones / collectionGroup). Los nombres se cruzan con la colección <code>categorias</code> cuando el registro solo trae ID o referencia."
      : resumen.fuente === "app"
        ? "Origen: estadísticas de la app (sin documentos en <code>ingresos_material</code>)."
        : "";

  const avisoFiltroIng = resumen.filtroActivo
    ? `<p style="margin:0 0 10px 0;padding:8px 10px;background:#2a1a1a;border-radius:4px;font-size:0.78em;color:#daa;border-left:3px solid #ff6b6b;">Mostrando solo: <strong>${escHtml(resumen.filtroActivo)}</strong></p>`
    : "";

  contenedor.innerHTML = `
      <div class="idx-dense">
      ${avisoFiltroIng}
      <p style="margin:0 0 8px 0;color:#8a8;font-size:0.72em;line-height:1.35;">${subIng}</p>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 6px;">
        <div style="background-color: #3a1a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #ff6b6b;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Total registros</p>
          <p style="margin: 2px 0 0 0; color: #ff9999; font-size: 1.12em; font-weight: bold;">${formatearEnteroEs(resumen.total_ingresos)}</p>
        </div>
        <div style="background-color: #3a1a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #ff6b6b;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Peso total</p>
          <p style="margin: 2px 0 0 0; color: #ff9999; font-size: 1.12em; font-weight: bold;">${textoPesoDesdeKg(resumen.total_peso)}</p>
        </div>
        <div style="background-color: #3a1a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #ff6b6b;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Peso promedio / registro</p>
          <p style="margin: 2px 0 0 0; color: #ff9999; font-size: 1.12em; font-weight: bold;">${textoPesoDesdeKg(resumen.peso_promedio)}</p>
        </div>
        <div style="background-color: #3a1a1a; padding: 6px 8px; border-radius: 4px; border-left: 3px solid #ff6b6b;">
          <p style="margin: 0; color: #aaa; font-size: 0.68em;">Último ingreso</p>
          <p style="margin: 2px 0 0 0; color: #ff9999; font-size: 0.82em; font-weight: bold;">${escHtml(String(resumen.ultimo_ingreso))}</p>
        </div>
      </div>
      ${bloqueMaterial}
      </div>`;
}

/** Una sola pasada: mismos datos para las tres secciones del índice. */
async function actualizarPanelAdministracion() {
  let registrosIng = [];
  let appMovil = { vacio: true, filas: [], docs_global: 0 };
  let snapshotBodega = null;
  let mapCat = new Map();
  let fechaUltimaApp = null;
  let filasInventarioBodega = [];

  const prevFiltro =
    document.getElementById("filtro-material-panel")?.value?.trim() || "";

  try {
    const [r, app, snap, catMap, fuApp, inventarioBodega] = await Promise.all([
      coleccionarRegistrosIngresosMaterial(),
      cargarTotalesDesdeAppMovil(),
      getDocs(collection(db, "bodega")),
      cargarMapaCategoriasPorId(),
      obtenerFechaUltimoRegistroApp(),
      cargarFilasInventarioBodegaMismaVista().catch((e) => {
        console.warn("Index: inventario real de bodega:", e);
        return { filas: [] };
      }),
    ]);
    registrosIng = r;
    appMovil = app;
    snapshotBodega = snap;
    mapCat = catMap;
    fechaUltimaApp = fuApp;
    filasInventarioBodega = inventarioBodega.filas || [];
  } catch (e) {
    console.error("Panel administración (lectura Firestore):", e);
    if (!estaRepdimarOnline() && restaurarVistaPreviaIndex()) {
      marcarSincronizado();
      return;
    }
  }

  let resumenBodega = construirResumenBodega(
    snapshotBodega || { empty: true, docs: [], size: 0 },
    appMovil,
    mapCat,
    fechaUltimaApp
  );
  resumenBodega = resumenBodegaDesdeInventarioReal(
    resumenBodega,
    filasInventarioBodega
  );
  resumenBodega.tendencia_recoleccion = calcularTendenciaRecoleccion(
    registrosIng,
    mapCat,
    null
  );
  const resumenIng = construirResumenIngresos(registrosIng, appMovil, mapCat);

  cachePanel = {
    resumenBodega,
    resumenIng,
    mapCat,
    registrosIng,
    snapshotBodega,
    appMovil,
    filasInventarioBodega,
  };

  if (estaRepdimarOnline()) {
    guardarVistaPrevia(VISTA_PREVIA_INDEX, {
      resumenBodega,
      resumenIng,
      mapCat: mapAJson(mapCat),
      registrosIng,
      appMovil,
      filasInventarioBodega,
    });
  }

  poblarSelectorMaterial(cachePanel);
  const sel = document.getElementById("filtro-material-panel");
  if (sel && prevFiltro && [...sel.options].some((o) => o.value === prevFiltro)) {
    sel.value = prevFiltro;
  }

  aplicarFiltroMaterial(sel?.value?.trim() || "");
  marcarSincronizado();
}

/** Restaura la última foto Online para trabajar en Offline (solo lectura / filtros). */
function restaurarVistaPreviaIndex() {
  const snap = leerVistaPrevia(VISTA_PREVIA_INDEX);
  if (!snap?.datos) return false;
  const d = snap.datos;
  cachePanel = {
    resumenBodega: d.resumenBodega || {},
    resumenIng: d.resumenIng || {},
    mapCat: jsonAMap(d.mapCat),
    registrosIng: Array.isArray(d.registrosIng) ? d.registrosIng : [],
    snapshotBodega: { empty: true, docs: [], size: 0 },
    appMovil: d.appMovil || { vacio: true, filas: [], docs_global: 0 },
    filasInventarioBodega: Array.isArray(d.filasInventarioBodega)
      ? d.filasInventarioBodega
      : [],
    _vistaPrevia: true,
    _vistaPreviaAt: snap.savedAtMs,
  };
  poblarSelectorMaterial(cachePanel);
  aplicarFiltroMaterial(
    document.getElementById("filtro-material-panel")?.value?.trim() || ""
  );
  return true;
}

function marcarSincronizado() {
  const el = document.getElementById("firebase-sync-status");
  if (!el) return;
  const online = estaRepdimarOnline();
  el.classList.toggle("idx-sync-live", online);
  el.classList.toggle("idx-sync-offline", !online);
  const fecha = new Date().toLocaleString("es-ES");
  if (!online) {
    const prev = textoFechaVistaPrevia(VISTA_PREVIA_INDEX);
    const hay = Boolean(leerVistaPrevia(VISTA_PREVIA_INDEX));
    el.innerHTML = hay
      ? `<span class="idx-sync-pulse">Fuera de línea</span><span class="idx-sync-rest"> · vista previa de la última Online (${escHtml(prev)}) · filtros OK · al reconectar se actualiza · ${escHtml(fecha)}</span>`
      : `<span class="idx-sync-pulse">Fuera de línea</span><span class="idx-sync-rest"> · sin vista previa guardada · active Online para sincronizar · ${escHtml(fecha)}</span>`;
    return;
  }
  const st = obtenerEstadoOnline();
  const mins =
    st.restantesMs > 0 ? ` · ~${Math.max(1, Math.ceil(st.restantesMs / 60000))} min Online` : "";
  el.innerHTML = `<span class="idx-sync-pulse">En vivo</span><span class="idx-sync-rest"> · datos alineados entre bodega, ingresos y plástico${mins} · ${escHtml(fecha)}</span>`;
}

document.addEventListener("DOMContentLoaded", () => {
  console.log("Panel admin: carga coordinada + tiempo real…");

  const selMat = document.getElementById("filtro-material-panel");
  if (selMat) {
    selMat.addEventListener("change", () => {
      aplicarFiltroMaterial(selMat.value);
    });
  }

  marcarSincronizado();
  window.addEventListener(REPDIMAR_ONLINE_EVENT, (ev) => {
    marcarSincronizado();
    if (ev?.detail?.online) {
      actualizarPanelAdministracion()
        .then(() => console.log("✓ Índice actualizado tras reconectar"))
        .catch(console.error);
    } else {
      restaurarVistaPreviaIndex();
      marcarSincronizado();
    }
  });

  if (estaRepdimarOnline()) {
    actualizarPanelAdministracion()
      .then(() => console.log("✓ Índice sincronizado"))
      .catch(console.error);
  } else {
    const ok = restaurarVistaPreviaIndex();
    if (!ok) console.info("Index Offline: no hay vista previa guardada aún.");
    marcarSincronizado();
  }

  suscribirFirestoreAdministracion(() => actualizarPanelAdministracion(), {
    debounceMs: 100,
  });
});

/** Lecturas propias (p. ej. otros módulos): vuelven a consultar Firestore. */
async function cargarTotalesPlastico() {
  const [registrosIng, appMovil, snapshotBodega, mapCat] = await Promise.all([
    coleccionarRegistrosIngresosMaterial(),
    cargarTotalesDesdeAppMovil(),
    getDocs(collection(db, "bodega")),
    cargarMapaCategoriasPorId(),
  ]);
  return calcularTotalesPlastico(
    registrosIng,
    snapshotBodega,
    appMovil,
    mapCat,
    ""
  );
}

async function cargarResumenBodega() {
  const [snapshotBodega, appMovil, mapCat, fechaUltimaApp] = await Promise.all([
    getDocs(collection(db, "bodega")),
    cargarTotalesDesdeAppMovil(),
    cargarMapaCategoriasPorId(),
    obtenerFechaUltimoRegistroApp(),
  ]);
  return construirResumenBodega(
    snapshotBodega,
    appMovil,
    mapCat,
    fechaUltimaApp
  );
}

async function cargarResumenIngresos() {
  const [registrosIng, appMovil, mapCat] = await Promise.all([
    coleccionarRegistrosIngresosMaterial(),
    cargarTotalesDesdeAppMovil(),
    cargarMapaCategoriasPorId(),
  ]);
  return construirResumenIngresos(registrosIng, appMovil, mapCat);
}

export {
  cargarResumenBodega,
  cargarResumenIngresos,
  cargarTotalesPlastico,
  construirResumenBodega,
  construirResumenIngresos,
  calcularTotalesPlastico,
  renderizarResumenBodega,
  renderizarResumenIngresos,
  renderizarTotalizadorPlastico,
  esEtiquetaPlastico,
};
