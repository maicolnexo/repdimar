/**
 * Resumen de bodega y filtro por material — misma lógica que index.js (panel administrativo).
 * Vive en módulo aparte para que Recolección use los mismos datos sin duplicar reglas.
 */
import {
  agruparDocumentosBodegaPorMaterial,
  etiquetaIngresoMaterial,
  etiquetaMaterialBodega,
  leerCantidadDoc,
  leerPesoKg,
  normalizarClaveMaterial,
} from "./recoleccion.js";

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

function fechaDesdeCampoGenerico(data) {
  const raw =
    data.fecha ??
    data.Fecha ??
    data.timestamp ??
    data.createdAt ??
    data.date ??
    data.fechaRegistro ??
    data.fecha_ingreso ??
    data.updatedAt ??
    data.fechaModificacion;
  if (raw == null) return normalizarValorFechaCampo(null);
  const d = normalizarValorFechaCampo(raw);
  return d;
}

function normalizarValorFechaCampo(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw.toDate === "function") {
    try {
      const d = raw.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    } catch (_) {
      return null;
    }
  }
  if (typeof raw === "object") {
    const sec = raw.seconds ?? raw._seconds;
    if (typeof sec === "number") {
      const d = new Date(sec * 1000 + (raw.nanoseconds || raw._nanoseconds || 0) / 1e6);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  }
  if (typeof raw === "number") {
    const d = raw > 1e12 ? new Date(raw) : new Date(raw * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === "string") {
    const s = raw.trim();
    if (!s) return null;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function fechaDesdeCampoIngreso(data) {
  if (!data || typeof data !== "object") return null;
  const camposDirectos = [
    data.fechaRealizacion,
    data.fecha_realizacion,
    data.fechaRealizado,
    data.fecha_realizado,
    data.fechaRecoleccion,
    data.fecha_recoleccion,
    data.fechaOperacion,
    data.fecha_operacion,
    data.fechaRegistro,
    data.fecha_registro,
    data.fechaCreacion,
    data.fecha_creacion,
    data.fechaIngreso,
    data.fecha_ingreso,
    data.fechaEntrada,
    data.fecha_entrada,
    data.fechaCaptura,
    data.fecha_captura,
    data.diaRecoleccion,
    data.dia_recoleccion,
    data.dia,
    data.Dia,
    data.fecha,
    data.Fecha,
    data.date,
    data.Date,
    data.timestamp,
    data.Timestamp,
    data.createdAt,
    data.updatedAt,
    data.fechaModificacion,
    data.fecha_ingreso,
  ];
  for (const raw of camposDirectos) {
    const d = normalizarValorFechaCampo(raw);
    if (d) return d;
  }
  for (const key of Object.keys(data)) {
    if (!/(fecha|date|time|dia|timestamp|created|modified|ingreso)/i.test(key))
      continue;
    const d = normalizarValorFechaCampo(data[key]);
    if (d) return d;
  }
  const anidados = [data.registro, data.datos, data.data, data.payload, data.values];
  for (const o of anidados) {
    if (!o || typeof o !== "object") continue;
    for (const key of Object.keys(o)) {
      if (!/(fecha|date|time|dia|timestamp|created|modified)/i.test(key)) continue;
      const d = normalizarValorFechaCampo(o[key]);
      if (d) return d;
    }
  }
  return null;
}

export function filasPorNombreMaterial(filas, valorSel) {
  if (!valorSel) return filas || [];
  const k = normalizarClaveMaterial(valorSel);
  return (filas || []).filter(
    (r) => normalizarClaveMaterial(r.material) === k
  );
}

function fusionarFilasPorClaveNormalizada(filasA, filasB) {
  const map = new Map();
  const mergeRow = (r) => {
    if (!r || r.material == null || String(r.material).trim() === "") return;
    const k = normalizarClaveMaterial(r.material);
    const cur = map.get(k) || {
      material: String(r.material),
      peso_total: 0,
      cantidad_total: 0,
      num_docs: 0,
    };
    cur.peso_total += Number(r.peso_total) || 0;
    cur.cantidad_total += Number(r.cantidad_total) || 0;
    cur.num_docs += Number(r.num_docs) || 0;
    const nm = String(r.material);
    if (nm.length > String(cur.material).length) cur.material = nm;
    map.set(k, cur);
  };
  (filasA || []).forEach(mergeRow);
  (filasB || []).forEach(mergeRow);
  const filas = Array.from(map.values()).sort(
    (a, b) => b.peso_total - a.peso_total
  );
  const peso_global = filas.reduce((s, r) => s + r.peso_total, 0);
  const docs_global = filas.reduce((s, r) => s + r.num_docs, 0);
  return { filas, peso_global, docs_global };
}

function idsCategoriaPorNombreNormalizado(mapCat, kNorm) {
  const set = new Set();
  if (!mapCat || typeof mapCat.forEach !== "function") return set;
  mapCat.forEach((nombre, id) => {
    if (normalizarClaveMaterial(String(nombre)) === kNorm) set.add(String(id));
  });
  return set;
}

function documentoTieneIdDeCategoria(data, idsCat, depth = 0) {
  if (!data || typeof data !== "object" || idsCat.size === 0 || depth > 8)
    return false;
  if (typeof data.toDate === "function") return false;

  for (const key of Object.keys(data)) {
    const val = data[key];
    if (val == null) continue;
    const t = typeof val;
    if (t === "string" || t === "number") {
      if (idsCat.has(String(val).trim())) return true;
    } else if (t === "object") {
      if (typeof val.toDate === "function") continue;
      if (typeof val.id === "string" && idsCat.has(val.id)) return true;
      if (typeof val.path === "string") {
        const parts = val.path.split("/").filter(Boolean);
        const last = parts[parts.length - 1];
        if (last && idsCat.has(last)) return true;
      }
      if (documentoTieneIdDeCategoria(val, idsCat, depth + 1)) return true;
    }
  }
  return false;
}

function totalesIngresosMaterialFiltrados(registros, mapCat, kNorm) {
  let peso_total = 0;
  let num_docs = 0;
  let cantidad_total = 0;
  let etiqueta = "";
  let ultima = null;
  (registros || []).forEach((data) => {
    const nom = etiquetaIngresoMaterial(data, mapCat);
    if (normalizarClaveMaterial(nom) !== kNorm) return;
    peso_total += leerPesoKg(data);
    cantidad_total += leerCantidadDoc(data);
    num_docs += 1;
    if (String(nom).trim().length > etiqueta.length) etiqueta = String(nom);
    const f = fechaDesdeCampoIngreso(data);
    if (f && !Number.isNaN(f.getTime()) && (!ultima || f > ultima)) ultima = f;
  });
  return { peso_total, num_docs, cantidad_total, etiqueta, ultima };
}

export const DIAS_VENTANA_TENDENCIA = 30;

function sumarPesoYRegistrosEnIntervalo(
  registros,
  mapCat,
  kNorm,
  desde,
  hastaInclusive
) {
  let kg = 0;
  let n = 0;
  const t0 = desde.getTime();
  const t1 = hastaInclusive.getTime();
  for (const data of registros || []) {
    const nom = etiquetaIngresoMaterial(data, mapCat);
    if (kNorm != null && normalizarClaveMaterial(nom) !== kNorm) continue;
    const f = fechaDesdeCampoIngreso(data);
    if (!f || Number.isNaN(f.getTime())) continue;
    const t = f.getTime();
    if (t >= t0 && t <= t1) {
      kg += leerPesoKg(data);
      n += 1;
    }
  }
  return { kg, n };
}

function fechaMasRecienteMaterial(registros, mapCat, kNorm) {
  let max = null;
  for (const data of registros || []) {
    const nom = etiquetaIngresoMaterial(data, mapCat);
    if (kNorm != null && normalizarClaveMaterial(nom) !== kNorm) continue;
    const f = fechaDesdeCampoIngreso(data);
    if (!f || Number.isNaN(f.getTime())) continue;
    if (!max || f > max) max = f;
  }
  return max;
}

export function calcularTendenciaRecoleccion(registros, mapCat, kNorm) {
  const fmtKg = (x) => formatearDecimalEs(x, 1);

  const ahora = new Date();
  const y = ahora.getFullYear();
  const mo = ahora.getMonth();

  const iniMesActual = new Date(y, mo, 1, 0, 0, 0, 0);
  const iniMesAnterior = new Date(y, mo - 1, 1, 0, 0, 0, 0);
  const finMesAnterior = new Date(y, mo, 0, 23, 59, 59, 999);

  let act = sumarPesoYRegistrosEnIntervalo(
    registros,
    mapCat,
    kNorm,
    iniMesActual,
    ahora
  );
  let ant = sumarPesoYRegistrosEnIntervalo(
    registros,
    mapCat,
    kNorm,
    iniMesAnterior,
    finMesAnterior
  );

  let modoEtiqueta = "Mes actual vs mes anterior";
  if (act.kg === 0 && ant.kg === 0 && act.n === 0 && ant.n === 0) {
    const dias = DIAS_VENTANA_TENDENCIA;
    const ms = dias * 86400000;
    const inicioReciente = new Date(ahora.getTime() - ms);
    const inicioPrevio = new Date(ahora.getTime() - 2 * ms);
    const finPrevio = new Date(inicioReciente.getTime() - 1);
    act = sumarPesoYRegistrosEnIntervalo(
      registros,
      mapCat,
      kNorm,
      inicioReciente,
      ahora
    );
    ant = sumarPesoYRegistrosEnIntervalo(
      registros,
      mapCat,
      kNorm,
      inicioPrevio,
      finPrevio
    );
    modoEtiqueta = `Últimos ${dias} d vs ${dias} d previos`;
  }

  const { kg: kgA, n: nA } = act;
  const { kg: kgB, n: nB } = ant;

  if (kgA === 0 && kgB === 0 && nA === 0 && nB === 0) {
    const ult = fechaMasRecienteMaterial(registros, mapCat, kNorm);
    const extra = ult
      ? ` Fecha más reciente leída: ${ult.toLocaleDateString("es-ES")}.`
      : " No se encontró ningún campo de fecha reconocible en los registros.";
    return {
      texto: "—",
      detalle:
        `Sin datos en ${modoEtiqueta.toLowerCase()} para este material.${extra}`,
      color: "#888",
    };
  }

  let pct;
  let baseNombre = "peso (kg)";
  if (kgB > 0 || kgA > 0) {
    if (kgB === 0 && kgA > 0) {
      return {
        texto: "▲ sin histórico",
        detalle: `${fmtKg(kgA)} kg (${formatearEnteroEs(nA)} reg.) · ${modoEtiqueta}`,
        color: "#9fdf9f",
      };
    }
    pct = kgB > 0 ? ((kgA - kgB) / kgB) * 100 : 0;
  } else {
    if (nB === 0 && nA > 0) {
      return {
        texto: "▲ sin histórico",
        detalle: `${formatearEnteroEs(nA)} registros · ${modoEtiqueta}`,
        color: "#9fdf9f",
      };
    }
    pct = nB > 0 ? ((nA - nB) / nB) * 100 : 0;
    baseNombre = "registros";
  }

  const sign = pct > 0 ? "+" : "";
  const pctTxt = `${sign}${pct.toLocaleString("es-ES", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
  const color = pct > 0 ? "#9fdf9f" : pct < 0 ? "#ff6b6b" : "#ccc";

  const detalleKg =
    kgB > 0 || kgA > 0
      ? `${fmtKg(kgB)} → ${fmtKg(kgA)} kg · ${formatearEnteroEs(nB)} → ${formatearEnteroEs(nA)} reg. · ${modoEtiqueta}`
      : `${formatearEnteroEs(nB)} → ${formatearEnteroEs(nA)} reg. · ${modoEtiqueta}`;

  return {
    texto: pctTxt,
    detalle: `${detalleKg} (${baseNombre})`,
    color,
  };
}

function formatoFechaUltimaEntrada(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function construirResumenBodega(
  snapshotBodega,
  appMovil,
  categoriasPorId = null,
  fechaUltimaApp = null
) {
  try {
    const textoUltimaApp =
      fechaUltimaApp instanceof Date
        ? formatoFechaUltimaEntrada(fechaUltimaApp)
        : null;

    if (!snapshotBodega || snapshotBodega.empty) {
      if (appMovil && !appMovil.vacio && appMovil.filas?.length) {
        let peso_total = 0;
        appMovil.filas.forEach((r) => {
          peso_total += r.peso_total;
        });
        const totalRegistros =
          typeof appMovil.docs_global === "number"
            ? appMovil.docs_global
            : appMovil.filas.reduce((s, r) => s + r.num_docs, 0);
        return {
          total_items: totalRegistros,
          peso_total: peso_total.toFixed(2),
          categorias: appMovil.filas.length,
          ultima_entrada:
            textoUltimaApp ??
            "Sin fecha en estadísticas de la app",
          filasBodega: appMovil.filas,
          fuente: "app",
        };
      }
      return {
        total_items: 0,
        peso_total: "0.00",
        categorias: 0,
        ultima_entrada: textoUltimaApp ?? "N/A",
        filasBodega: [],
        fuente: "vacío",
      };
    }

    const agg = agruparDocumentosBodegaPorMaterial(
      snapshotBodega.docs,
      categoriasPorId
    );
    let ultimaBodegaLocal = new Date(0);
    snapshotBodega.forEach((doc) => {
      const f = fechaDesdeCampoGenerico(doc.data());
      if (f && !Number.isNaN(f.getTime()) && f > ultimaBodegaLocal) {
        ultimaBodegaLocal = f;
      }
    });

    const textoUltimaBodega =
      ultimaBodegaLocal > new Date(0)
        ? formatoFechaUltimaEntrada(ultimaBodegaLocal)
        : null;

    let filasBodega = agg.filas;
    let pesoTotal = agg.peso_global;
    let docsTotal = agg.docs_global;
    let fuente = "bodega";

    if (appMovil && !appMovil.vacio && appMovil.filas?.length) {
      const fusion = fusionarFilasPorClaveNormalizada(
        agg.filas,
        appMovil.filas
      );
      filasBodega = fusion.filas;
      pesoTotal = fusion.peso_global;
      docsTotal = fusion.docs_global;
      fuente = "bodega+app";
    }

    return {
      total_items: docsTotal,
      peso_total: pesoTotal.toFixed(2),
      categorias: filasBodega.length,
      ultima_entrada:
        textoUltimaApp ??
        textoUltimaBodega ??
        "N/A",
      filasBodega,
      fuente,
    };
  } catch (error) {
    console.error("Error al cargar bodega:", error);
    return {
      total_items: 0,
      peso_total: "0.00",
      categorias: 0,
      ultima_entrada: "Error",
      filasBodega: [],
      fuente: "error",
      error,
    };
  }
}

export function resumenBodegaConFiltro(base, valor, panel) {
  const v = (valor || "").trim();
  if (!v) return { ...base, filtroActivo: null };

  if (!panel || (!panel.snapshotBodega && !panel.appMovil?.filas?.length)) {
    const filas = filasPorNombreMaterial(base.filasBodega, v);
    const total_items = filas.reduce((s, r) => s + r.num_docs, 0);
    const pesoNum = filas.reduce((s, r) => s + r.peso_total, 0);
    const tendencia_recoleccion = Array.isArray(panel?.registrosIng)
      ? calcularTendenciaRecoleccion(
          panel.registrosIng,
          panel.mapCat || null,
          normalizarClaveMaterial(v)
        )
      : base.tendencia_recoleccion;
    return {
      ...base,
      filasBodega: filas,
      total_items,
      peso_total: pesoNum.toFixed(2),
      categorias: filas.length,
      filtroActivo: v,
      tendencia_recoleccion,
    };
  }

  const k = normalizarClaveMaterial(v);
  let peso_total = 0;
  let num_docs = 0;
  let cantidad_total = 0;
  let etiquetaMejor = v;
  let ultimaDoc = null;

  const snap = panel.snapshotBodega;
  const mapCat = panel.mapCat || null;
  const idsPorNombre = idsCategoriaPorNombreNormalizado(mapCat, k);

  if (snap && !snap.empty) {
    snap.forEach((doc) => {
      const data = doc.data();
      const nom = etiquetaMaterialBodega(data, mapCat);
      const porNombre = normalizarClaveMaterial(nom) === k;
      const porId =
        idsPorNombre.size > 0 &&
        documentoTieneIdDeCategoria(data, idsPorNombre);
      if (!porNombre && !porId) return;
      peso_total += leerPesoKg(data);
      cantidad_total += leerCantidadDoc(data);
      num_docs += 1;
      let etiquetaFila = porNombre ? String(nom) : v;
      if (!porNombre && porId && mapCat) {
        idsPorNombre.forEach((cid) => {
          const nn = mapCat.get(cid);
          if (nn && String(nn).length > etiquetaFila.length) etiquetaFila = String(nn);
        });
      }
      if (etiquetaFila.trim().length > etiquetaMejor.length) etiquetaMejor = etiquetaFila;
      const f = fechaDesdeCampoGenerico(data);
      if (
        f &&
        !Number.isNaN(f.getTime()) &&
        (!ultimaDoc || f > ultimaDoc)
      ) {
        ultimaDoc = f;
      }
    });
  }

  if (panel.appMovil?.filas?.length) {
    panel.appMovil.filas.forEach((r) => {
      if (normalizarClaveMaterial(r.material) !== k) return;
      peso_total += Number(r.peso_total) || 0;
      cantidad_total += Number(r.cantidad_total) || 0;
      num_docs += Number(r.num_docs) || 0;
      if (r.material && String(r.material).length > etiquetaMejor.length) {
        etiquetaMejor = String(r.material);
      }
    });
  }

  let ingresos_fallback = false;
  if (num_docs === 0 && peso_total === 0 && panel.registrosIng?.length) {
    const ti = totalesIngresosMaterialFiltrados(
      panel.registrosIng,
      mapCat,
      k
    );
    if (ti.num_docs > 0 || ti.peso_total > 0) {
      peso_total = ti.peso_total;
      cantidad_total = ti.cantidad_total;
      num_docs = ti.num_docs;
      etiquetaMejor = ti.etiqueta || v;
      ingresos_fallback = true;
      if (ti.ultima && !Number.isNaN(ti.ultima.getTime())) {
        ultimaDoc = ti.ultima;
      }
    }
  }

  const hayDatos = peso_total > 0 || num_docs > 0;
  const filasBodega = hayDatos
    ? [
        {
          material: etiquetaMejor,
          peso_total,
          cantidad_total,
          num_docs,
        },
      ]
    : [];

  let ultima_entrada = base.ultima_entrada;
  if (ultimaDoc && !Number.isNaN(ultimaDoc.getTime())) {
    ultima_entrada = formatoFechaUltimaEntrada(ultimaDoc);
  }

  const tendencia_recoleccion = calcularTendenciaRecoleccion(
    panel.registrosIng || [],
    mapCat,
    k
  );

  return {
    ...base,
    filasBodega,
    total_items: num_docs,
    peso_total: peso_total.toFixed(2),
    categorias: filasBodega.length,
    ultima_entrada,
    filtroActivo: v,
    ingresos_fallback,
    tendencia_recoleccion,
  };
}
