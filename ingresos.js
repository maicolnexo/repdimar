import { collection, db, getDocs } from "./firebase-init.js?v=actualiza2";
import { estaRepdimarOnline, REPDIMAR_ONLINE_EVENT } from "./repdimar-online.js?v=actualiza1";
import { suscribirFirestoreAdministracion } from "./firestore-tiempo-real.js";
import { textoPesoDesdeKg } from "./peso-automatico.js";

function pesoDe(data) {
  const d = data || {};
  const carga = d.carga && typeof d.carga === "object" ? d.carga : {};
  const raw =
    d.f ??
    d.F ??
    d.b ??
    d.B ??
    d.peso ??
    d.Peso ??
    d.pesoKg ??
    d.kg ??
    d.kilos ??
    carga.pesoKg ??
    carga.peso ??
    carga.kg ??
    0;
  const n = typeof raw === "number" ? raw : parseFloat(String(raw).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function num(valor, decimales) {
  return new Intl.NumberFormat("es-CO", {
    maximumFractionDigits: decimales,
    minimumFractionDigits: decimales,
  }).format(valor || 0);
}

function aviso(texto) {
  return `<p style="text-align:center;color:#aaa;font-size:0.85em;">${texto}</p>`;
}

function bloque(filas) {
  const celdas = filas
    .map(
      (f) => `
      <div style="background:#1a3a1a;border-left:3px solid #087c0e;border-radius:4px;padding:8px;">
        <p style="margin:0;color:#aaa;font-size:0.72em;">${f.titulo}</p>
        <p style="margin:4px 0 0;color:#dceee0;font-size:1.05em;font-weight:700;">${num(f.docs, 0)} reg.</p>
        <p style="margin:2px 0 0;color:#9fdf9f;font-size:0.85em;">${textoPesoDesdeKg(f.kg)}</p>
      </div>`
    )
    .join("");
  return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;">${celdas}</div>`;
}

async function sumarColeccion(raiz, subnombres) {
  const snap = await getDocs(collection(db, raiz));
  let docs = 0;
  let kg = 0;
  await Promise.all(
    snap.docs.map(async (persona) => {
      let encontrados = 0;
      let kilos = 0;
      for (const nombre of subnombres) {
        try {
          const sub = await getDocs(collection(db, raiz, persona.id, nombre));
          if (sub.empty) continue;
          sub.forEach((d) => {
            encontrados += 1;
            kilos += pesoDe(d.data());
          });
          break;
        } catch {
          /* prueba el siguiente nombre de subcolección */
        }
      }
      if (!encontrados) {
        const propio = pesoDe(persona.data());
        if (propio) {
          encontrados = 1;
          kilos = propio;
        }
      }
      docs += encontrados;
      kg += kilos;
    })
  );
  return { docs, kg };
}

let pintura = 0;

async function pintarResumenes() {
  const ingresos = document.getElementById("resumen-ingresos");
  const transporte = document.getElementById("resumen-transporte");
  const ticket = ++pintura;
  if (!ingresos && !transporte) return;
  if (!estaRepdimarOnline()) {
    const texto = aviso("Pasa a Online para ver los datos actuales de ingresos, bodega y transporte.");
    if (ingresos) ingresos.innerHTML = texto;
    if (transporte) transporte.innerHTML = texto;
    return;
  }
  try {
    const [ing, bod, tra] = await Promise.all([
      sumarColeccion("ingresos_material", ["material", "Material", "registros", "Registros"]),
      sumarColeccion("bodega", ["registros", "Registros", "registro", "Registro"]),
      getDocs(collection(db, "transporte_activos")).catch(() => null),
    ]);
    if (ticket !== pintura) return;
    let docsTra = 0;
    let kgTra = 0;
    tra?.forEach((d) => {
      docsTra += 1;
      kgTra += pesoDe(d.data());
    });
    if (ingresos) {
      ingresos.innerHTML = bloque([
        { titulo: "Ingresos de material", docs: ing.docs, kg: ing.kg },
        { titulo: "Registros de bodega", docs: bod.docs, kg: bod.kg },
      ]);
    }
    if (transporte) {
      transporte.innerHTML = bloque([{ titulo: "Transporte activo", docs: docsTra, kg: kgTra }]);
    }
  } catch (e) {
    if (ticket !== pintura) return;
    const texto = aviso(e?.message || "No se pudieron leer los datos actuales.");
    if (ingresos) ingresos.innerHTML = texto;
    if (transporte) transporte.innerHTML = texto;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  void pintarResumenes();
  window.addEventListener(REPDIMAR_ONLINE_EVENT, () => {
    void pintarResumenes();
  });
  suscribirFirestoreAdministracion(() => pintarResumenes(), { debounceMs: 250 });
});
