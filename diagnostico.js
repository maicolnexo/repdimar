// diagnostico.js - Herramienta para verificar conexión a Firestore
import { db, collection, getDocs } from "./firebase-init.js?v=actualiza2";

async function diagnosticar() {
  console.clear();
  console.log("🔍 INICIANDO DIAGNÓSTICO DE FIRESTORE...\n");
  
  try {
    // Paso 1: Verificar conexión a Firebase
    console.log("✓ Firebase inicializado correctamente");
    console.log(`  - Proyecto: ${db.app.options.projectId}`);
    
    // Paso 2: Verificar colección bodega
    console.log("\n📦 Verificando colección 'bodega'...");
    const bodegaRef = collection(db, "bodega");
    const bodegaSnapshot = await getDocs(bodegaRef);
    
    if (bodegaSnapshot.empty) {
      console.warn("  ⚠️ NO HAY DOCUMENTOS EN 'bodega'");
      console.warn("  → Necesitas crear documentos en esta colección");
    } else {
      console.log(`  ✓ Encontrados ${bodegaSnapshot.size} documentos`);
      bodegaSnapshot.forEach(doc => {
        console.log(`    - ${doc.id}:`, doc.data());
      });
    }
    
    // Paso 3: Verificar colección ingresos_material
    console.log("\n📥 Verificando colección 'ingresos_material'...");
    const ingresosRef = collection(db, "ingresos_material");
    const ingresosSnapshot = await getDocs(ingresosRef);
    
    if (ingresosSnapshot.empty) {
      console.warn("  ⚠️ NO HAY DOCUMENTOS EN 'ingresos_material'");
      console.warn("  → Necesitas crear documentos en esta colección");
    } else {
      console.log(`  ✓ Encontrados ${ingresosSnapshot.size} documentos`);
      ingresosSnapshot.forEach(doc => {
        console.log(`    - ${doc.id}:`, doc.data());
      });
    }
    
    // Paso 4: Resumen
    console.log("\n📊 RESUMEN:");
    console.log(`  Bodega: ${bodegaSnapshot.size} documentos`);
    console.log(`  Ingresos: ${ingresosSnapshot.size} documentos`);
    
    if (bodegaSnapshot.empty && ingresosSnapshot.empty) {
      console.error("\n❌ PROBLEMA DETECTADO:");
      console.error("  Las colecciones existen pero están vacías.");
      console.error("  Necesitas agregar datos en Firestore.");
      console.error("\n💡 SOLUCIONES:");
      console.error("  1. Ve a Firebase Console");
      console.error("  2. Crea la colección 'bodega' y agrega documentos");
      console.error("  3. Crea la colección 'ingresos_material' y agrega documentos");
      console.error("  4. Recarga esta página (F5)");
      console.error("\n  O ejecuta: cargarDatosDeEjemplo()");
    } else {
      console.log("\n✅ TODO PARECE CORRECTO!");
      console.log("  Si aún no ves datos en la página, recarga (F5)");
    }
    
  } catch (error) {
    console.error("❌ ERROR CRÍTICO:", error.message);
    console.error("Detalles:", error);
    
    if (error.message.includes("permission")) {
      console.error("\n💡 Parece ser un problema de PERMISOS en Firestore");
      console.error("  Verifica las reglas de seguridad en Firebase Console");
    } else if (error.message.includes("not-found")) {
      console.error("\n💡 La colección o proyecto no se encuentra");
      console.error("  Verifica que el projectId sea correcto");
    }
  }
}

async function cargarDatosDeEjemplo() {
  console.log("\n⚠️ Esta función cargará datos de EJEMPLO en Firestore");
  console.log("Si ya tienes datos, esto los duplicará.\n");
  
  if (!confirm("¿Deseas continuar? Esto agregará 5 documentos a cada colección.")) {
    console.log("Cancelado.");
    return;
  }
  
  try {
    const { addDoc } = await import("https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js");
    
    // Datos de ejemplo para bodega
    const datosBodyega = [
      { categoria: "Plástico PET", cantidad: 125, peso: 250.5, fecha: "2025-04-26" },
      { categoria: "Vidrio", cantidad: 89, peso: 180.0, fecha: "2025-04-26" },
      { categoria: "Papel", cantidad: 200, peso: 300.0, fecha: "2025-04-25" },
      { categoria: "Cartón", cantidad: 150, peso: 400.0, fecha: "2025-04-25" },
      { categoria: "Aluminio", cantidad: 45, peso: 90.5, fecha: "2025-04-24" }
    ];
    
    console.log("📦 Agregando datos a bodega...");
    for (const dato of datosBodyega) {
      const bodegaRef = collection(db, "bodega");
      await addDoc(bodegaRef, dato);
      console.log(`  ✓ ${dato.categoria}`);
    }
    
    // Datos de ejemplo para ingresos
    const datosIngresos = [
      { material: "Plástico PET", peso: 50.0, cantidad: 100, fecha: "2025-04-26", operador: "Carlos" },
      { material: "Vidrio", peso: 35.0, cantidad: 75, fecha: "2025-04-26", operador: "María" },
      { material: "Papel", peso: 40.0, cantidad: 150, fecha: "2025-04-25", operador: "Juan" },
      { material: "Cartón", peso: 60.0, cantidad: 120, fecha: "2025-04-25", operador: "Pedro" },
      { material: "Aluminio", peso: 25.0, cantidad: 50, fecha: "2025-04-24", operador: "Ana" }
    ];
    
    console.log("\n📥 Agregando datos a ingresos_material...");
    for (const dato of datosIngresos) {
      const ingresosRef = collection(db, "ingresos_material");
      await addDoc(ingresosRef, dato);
      console.log(`  ✓ ${dato.material}`);
    }
    
    console.log("\n✅ Datos de ejemplo agregados correctamente!");
    console.log("  Recarga la página (F5) para verlos en el index");
    
  } catch (error) {
    console.error("❌ Error al cargar datos:", error);
  }
}

// Exponer funciones globalmente
window.diagnosticar = diagnosticar;
window.cargarDatosDeEjemplo = cargarDatosDeEjemplo;

console.log("📚 Funciones disponibles:");
console.log("  diagnosticar()              - Verifica conexión y datos");
console.log("  cargarDatosDeEjemplo()      - Carga datos de prueba");

// Ejecutar automáticamente
diagnosticar();
