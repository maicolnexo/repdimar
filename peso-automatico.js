/** Muestra un peso guardado en kilos empezando por gramos y subiendo de unidad. */

export function textoPesoDesdeKg(kg) {
  const kilos = Number(kg);
  if (!Number.isFinite(kilos)) return "—";
  const gramos = kilos * 1000;
  const abs = Math.abs(gramos);
  const escalas = [
    { desde: 0, divisor: 1, unidad: "g", decimales: 0 },
    { desde: 1000, divisor: 1000, unidad: "kg", decimales: 2 },
    { desde: 1000000, divisor: 1000000, unidad: "t", decimales: 2 },
    { desde: 1000000000, divisor: 1000000000, unidad: "kt", decimales: 2 },
  ];
  let escala = escalas[0];
  for (const paso of escalas) {
    if (abs >= paso.desde) escala = paso;
  }
  const valor = gramos / escala.divisor;
  const texto = valor.toLocaleString("es-ES", {
    minimumFractionDigits: 0,
    maximumFractionDigits: escala.decimales,
  });
  return `${texto} ${escala.unidad}`;
}
