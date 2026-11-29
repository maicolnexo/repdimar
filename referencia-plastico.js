/** Referencia de compra y margen por material, a partir del precio de venta por kg y del peso de una unidad. */

export const REFERENCIA_MATERIAL_BASE = {
  precioVentaKg: 1500,
  pesoUnitarioG: 1000,
  mermaMin: 0.05,
  mermaMax: 0.1,
};

export const REFERENCIA_PLASTICO_BASE = {
  precioVentaKg: 1500,
  pesoUnitarioG: 48,
  mermaMin: 0.05,
  mermaMax: 0.1,
};

/** Participación de la compra sobre el precio de venta, tomada del ejemplo de $1.500/kg. */
export const ESCENARIOS_PLASTICO = [
  {
    id: "acopio_simple",
    nombre: "Acopio simple (tal cual llega)",
    compraDesde: 1050 / 1500,
    compraHasta: 1100 / 1500,
  },
  {
    id: "con_beneficio",
    nombre: "Con beneficio (material limpio)",
    compraDesde: 900 / 1500,
    compraHasta: 1000 / 1500,
  },
  {
    id: "volumen_alto",
    nombre: "Volumen alto (compra por bulto)",
    compraDesde: 1150 / 1500,
    compraHasta: 1200 / 1500,
  },
];

/** Compra sugerida por unidad cuando la venta de esa unidad es $72. */
const COMPRA_UNIDAD_DESDE = 45 / 72;
const COMPRA_UNIDAD_HASTA = 52 / 72;

function numero(valor, respaldo) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : respaldo;
}

/**
 * @param {{ precioVentaKg?: number, pesoUnitarioG?: number, mermaMin?: number, mermaMax?: number }} [entrada]
 */
export function calcularReferenciaMaterial(entrada = {}) {
  const precioVentaKg = Math.max(0, numero(entrada.precioVentaKg, REFERENCIA_MATERIAL_BASE.precioVentaKg));
  const pesoUnitarioG = Math.max(0, numero(entrada.pesoUnitarioG, REFERENCIA_MATERIAL_BASE.pesoUnitarioG));
  let mermaMin = Math.min(1, Math.max(0, numero(entrada.mermaMin, REFERENCIA_MATERIAL_BASE.mermaMin)));
  let mermaMax = Math.min(1, Math.max(0, numero(entrada.mermaMax, REFERENCIA_MATERIAL_BASE.mermaMax)));
  if (mermaMax < mermaMin) {
    const tmp = mermaMin;
    mermaMin = mermaMax;
    mermaMax = tmp;
  }
  const factor = pesoUnitarioG / 1000;
  const unidadesPorKg = pesoUnitarioG > 0 ? 1000 / pesoUnitarioG : 0;
  const ventaUnidad = precioVentaKg * factor;

  const escenarios = ESCENARIOS_PLASTICO.map((esc) => {
    const compraMin = precioVentaKg * esc.compraDesde;
    const compraMax = precioVentaKg * esc.compraHasta;
    const margenMax = precioVentaKg - compraMin;
    const margenMin = precioVentaKg - compraMax;
    return {
      id: esc.id,
      nombre: esc.nombre,
      compraMin,
      compraMax,
      margenMin,
      margenMax,
      margenMinPct: precioVentaKg > 0 ? margenMin / precioVentaKg : 0,
      margenMaxPct: precioVentaKg > 0 ? margenMax / precioVentaKg : 0,
      compraUnidadMin: compraMin * factor,
      compraUnidadMax: compraMax * factor,
      compraMermaMin: compraMin * (1 - mermaMax),
      compraMermaMax: compraMax * (1 - mermaMin),
      margenMermaMin: precioVentaKg - compraMax * (1 - mermaMin),
      margenMermaMax: precioVentaKg - compraMin * (1 - mermaMax),
    };
  });

  return {
    precioVentaKg,
    pesoUnitarioG,
    mermaMin,
    mermaMax,
    unidadesPorKg,
    botellasPorKg: unidadesPorKg,
    ventaUnidad,
    compraUnidadSugeridaMin: ventaUnidad * COMPRA_UNIDAD_DESDE,
    compraUnidadSugeridaMax: ventaUnidad * COMPRA_UNIDAD_HASTA,
    escenarios,
  };
}

export const calcularReferenciaPlastico = calcularReferenciaMaterial;

export function esMaterialPet(material) {
  if (!material) return false;
  if (String(material.id || "").toLowerCase() === "pet") return true;
  return /\bpet\b/i.test(String(material.nombre || ""));
}
