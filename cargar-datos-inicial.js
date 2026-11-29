// cargar-datos-inicial.js
// Este archivo carga las categorías iniciales en Firestore
// INSTRUCCIONES: 
// 1. Abre la consola del navegador en index.html (F12)
// 2. Ejecuta: cargarDatosIniciales()

import {
  db,
  collection,
  addDoc,
  getDocs,
  setDoc,
  doc,
  deleteDoc,
} from "./firebase-init.js?v=actualiza2";

// Datos iniciales de categorías
const CATEGORIAS_INICIALES = [
  { nombre: "Plástico PET", color: "#6B8E23", descripcion: "Botellas de plástico tipo PET" },
  { nombre: "Vidrio", color: "#4A7C7E", descripcion: "Vidrio reciclable" },
  { nombre: "Papel", color: "#8B7355", descripcion: "Papel para reciclar" },
  { nombre: "Cartón", color: "#CD853F", descripcion: "Cartón ondulado" },
  { nombre: "Aluminio", color: "#A9A9A9", descripcion: "Latas y aluminio" },
  { nombre: "Órganicos", color: "#6B8E23", descripcion: "Residuos orgánicos" },
  { nombre: "Cobre", color: "#B87333", descripcion: "Cobre y aleaciones" },
  { nombre: "Hierro", color: "#36454F", descripcion: "Hierro y acero" },
  { nombre: "Polipropileno", color: "#FFD700", descripcion: "Plástico PP" },
  { nombre: "Telas", color: "#8B4789", descripcion: "Telas y textiles" }
];

// Acciones rápidas iniciales
const ACCIONES_INICIALES = [
  { nombre: "Registrar Entrada", icono: "📥", enlace: "recoleccion.html" },
  { nombre: "Registrar Salida", icono: "📤", enlace: "transporte.html" },
  { nombre: "Ver Reportes", icono: "📊", enlace: "estadisticas.html" },
  { nombre: "Pesaje", icono: "⚖️", enlace: "bodega.html" },
  { nombre: "Clasificar", icono: "🗂️", enlace: "clasificacion.html" },
  { nombre: "Transportar", icono: "🚚", enlace: "transporte.html" },
  { nombre: "Procesar", icono: "⚙️", enlace: "procesamiento.html" },
  { nombre: "Revisar NFC", icono: "📱", enlace: "nfc.html" },
  { nombre: "Más opciones", icono: "⋯", enlace: "configuracion.html" }
];

/**
 * Carga todas las categorías iniciales en Firestore
 */
async function cargarDatosIniciales() {
  try {
    console.log("🔄 Iniciando carga de datos...");

    // Verificar si ya existen categorías
    const categoriasSnapshot = await getDocs(collection(db, "categorias"));
    if (!categoriasSnapshot.empty) {
      console.warn("⚠️ Ya existen categorías en la base de datos. Abortando para no duplicar.");
      console.log(`Encontradas ${categoriasSnapshot.size} categorías existentes.`);
      return;
    }

    // Cargar categorías
    for (const catData of CATEGORIAS_INICIALES) {
      const catRef = await addDoc(collection(db, "categorias"), catData);

      // Crear estadísticas iniciales para cada categoría
      const estadisticasRef = doc(db, `categorias/${catRef.id}/estadisticas`, "actual");
      await setDoc(estadisticasRef, {
        cantidad: 0,
        peso: "0 kg",
        ultima_actualizacion: new Date().toLocaleDateString("es-ES")
      });

      console.log(`✓ Categoría creada: ${catData.nombre}`);
    }

    console.log("✅ ¡Todas las categorías han sido cargadas exitosamente!");

    // Cargar acciones rápidas
    console.log("\n🔄 Cargando acciones rápidas...");
    const accionesSnapshot = await getDocs(collection(db, "acciones_rapidas"));
    if (accionesSnapshot.empty) {
      for (const accionData of ACCIONES_INICIALES) {
        await addDoc(collection(db, "acciones_rapidas"), accionData);
        console.log(`✓ Acción creada: ${accionData.nombre}`);
      }
      console.log("✅ ¡Todas las acciones rápidas han sido cargadas!");
    } else {
      console.log("⚠️ Ya existen acciones rápidas, no se cargaron nuevas.");
    }

    console.log("\n📊 Carga completada. Recarga la página para ver los cambios.");
  } catch (error) {
    console.error("❌ Error durante la carga de datos:", error);
  }
}

/**
 * Actualiza las estadísticas de una categoría
 */
async function actualizarEstadisticas(categoriaId, cantidad, peso) {
  try {
    const estadisticasRef = doc(db, `categorias/${categoriaId}/estadisticas`, "actual");

    await setDoc(estadisticasRef, {
      cantidad: cantidad,
      peso: peso,
      ultima_actualizacion: new Date().toLocaleDateString("es-ES")
    }, { merge: true });

    console.log(`✓ Estadísticas actualizadas para: ${categoriaId}`);
    console.log(`  Cantidad: ${cantidad}, Peso: ${peso}`);
  } catch (error) {
    console.error("❌ Error al actualizar estadísticas:", error);
  }
}

/**
 * Agrega una nueva categoría
 */
async function agregarCategoria(nombre, color, descripcion) {
  try {
    const catRef = await addDoc(collection(db, "categorias"), {
      nombre,
      color,
      descripcion
    });

    const estadisticasRef = doc(db, `categorias/${catRef.id}/estadisticas`, "actual");
    await setDoc(estadisticasRef, {
      cantidad: 0,
      peso: "0 kg",
      ultima_actualizacion: new Date().toLocaleDateString("es-ES")
    });

    console.log(`✓ Nueva categoría creada: ${nombre}`);
    return catRef.id;
  } catch (error) {
    console.error("❌ Error al agregar categoría:", error);
  }
}

/**
 * Elimina todos los datos (CUIDADO: operación destructiva)
 */
async function limpiarBaseDatos() {
  if (!confirm("⚠️ Advertencia: Esto eliminará TODOS los datos. ¿Está seguro?")) {
    console.log("Operación cancelada.");
    return;
  }

  try {
    console.log("🔄 Eliminando todos los datos...");

    // Eliminar categorías y sus subcoleções
    const categoriasSnapshot = await getDocs(collection(db, "categorias"));
    for (const catDoc of categoriasSnapshot.docs) {
      // Eliminar estadísticas
      const estadisticasSnapshot = await getDocs(
        collection(db, `categorias/${catDoc.id}/estadisticas`)
      );
      for (const estDoc of estadisticasSnapshot.docs) {
        await deleteDoc(estDoc.ref);
      }
      // Eliminar categoría
      await deleteDoc(catDoc.ref);
      console.log(`✓ Eliminada categoría: ${catDoc.id}`);
    }

    console.log("✅ ¡Base de datos limpiada!");
  } catch (error) {
    console.error("❌ Error al limpiar base de datos:", error);
  }
}

// Exportar funciones para usar en la consola
window.cargarDatosIniciales = cargarDatosIniciales;
window.actualizarEstadisticas = actualizarEstadisticas;
window.agregarCategoria = agregarCategoria;
window.limpiarBaseDatos = limpiarBaseDatos;

console.log("📚 Funciones disponibles en la consola:");
console.log("  cargarDatosIniciales()        - Carga datos iniciales");
console.log("  actualizarEstadisticas(id, cantidad, peso) - Actualiza datos de una categoría");
console.log("  agregarCategoria(nombre, color, descripcion) - Agrega una categoría");
console.log("  limpiarBaseDatos()            - Elimina todos los datos");
