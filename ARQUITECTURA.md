#!/usr/bin/env node
# ARQUITECTURA DEL SISTEMA DINÁMICO REPDIMAR

## Flujo de Datos

```
┌─────────────────────────────────────────────────────────────────┐
│                      USUARIO ABRE index.html                    │
│                                                                 │
│  El navegador descarga:                                         │
│  • index.html (HTML limpio)                                     │
│  • index.js (lógica dinámmica)                                  │
│  • firebase-init.js (config Firebase)                           │
│  • style.css (estilos)                                          │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                  index.js ejecuta...                            │
│                                                                 │
│  window.addEventListener("DOMContentLoaded")                    │
│  → renderizarCategorias()                                       │
│  → renderizarAccionesRapidas()                                  │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│            firebase-init.js se conecta a Firestore             │
│                                                                 │
│  ✓ Autenticación: Configurada                                  │
│  ✓ Firestore: Activo                                           │
│  ✓ Storage: Disponible                                         │
└────────────────────────┬────────────────────────────────────────┘
                         │
        ┌────────────────┼────────────────┐
        │                │                │
        ▼                ▼                ▼
  ┌──────────────┐  ┌──────────────┐  ┌────────────────┐
  │   Carga      │  │   Carga      │  │   Carga        │
  │  Categorías  │  │Estadísticas  │  │  Acciones      │
  │   de DB      │  │   de DB      │  │  Rápidas de DB │
  └──────────────┘  └──────────────┘  └────────────────┘
        │                │                │
        └────────────────┼────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│           Datos se renderizan en el DOM                         │
│                                                                 │
│  ✓ Tabla de Categorías se llena                                │
│  ✓ Botones de Acciones se crean                                │
│  ✓ Datos se muestran en vivo                                   │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
                    ¡USUARIO VE LA PÁGINA!
```

---

## Estructura de Archivos

```
proyecto/
│
├── index.html                      ← Página principal (HTML limpio)
├── index.js                        ← Lógica dinámica (MOTOR)
├── firebase-init.js                ← Configuración Firebase
├── cargar-datos-inicial.js         ← Helper para datos iniciales
├── style.css                       ← Estilos
│
├── (otros archivos del proyecto)
│   ├── recoleccion.html
│   ├── bodega.html
│   ├── transporte.html
│   ├── usuarios.html
│   ├── estadisticas.html
│   └── ...
│
└── DOCUMENTACIÓN
    ├── README_RAPIDO.md            ← Este documento
    ├── GUIA_CARGA_DINAMICA.md      ← Guía técnica completa
    └── ARQUITECTURA.md             ← (Este archivo)
```

---

## Componentes Principales

### 1️⃣ **firebase-init.js**
```javascript
Responsabilidades:
✓ Inicializar Firebase app
✓ Obtener referencias a Firestore, Storage, Auth
✓ Exportar servicios para otros módulos

Uso en otros archivos:
import { db, collection, getDocs } from "./firebase-init.js"
```

### 2️⃣ **index.js** (El Motor)
```javascript
Funciones principales:

• cargarCategorias()
  └─ GET /firestore/categorias
  └─ Retorna array de categorías

• cargarEstadisticas(categoriaId)
  └─ GET /firestore/categorias/{id}/estadisticas
  └─ Retorna cantidad, peso, fecha

• renderizarCategorias()
  └─ Llena tabla con encabezados y datos
  └─ Crea celdas dinámicas

• renderizarAccionesRapidas()
  └─ Crea botones dinámicos
  └─ Asigna eventos click
```

### 3️⃣ **cargar-datos-inicial.js** (Ayudante)
```javascript
Funciones de utilidad:

• cargarDatosIniciales()
  └─ Carga 10 categorías por defecto
  └─ Inicializa estadísticas en 0

• actualizarEstadisticas(id, cantidad, peso)
  └─ Actualiza datos de una categoría

• agregarCategoria(nombre, color, desc)
  └─ Agrega nueva categoría a DB

• limpiarBaseDatos()
  └─ Borra toda la información
```

---

## Flujo de Carga de Datos

```
┌────────────────────────────────────────────────────────────┐
│  Usuario carga index.html en navegador                     │
└─────────────────────────┬──────────────────────────────────┘
                          │
                          ▼
┌────────────────────────────────────────────────────────────┐
│  Navegador descarga:                                       │
│  1. index.html                                             │
│  2. style.css                                              │
│  3. index.js (script type="module")                        │
└─────────────────────────┬──────────────────────────────────┘
                          │
                          ▼
┌────────────────────────────────────────────────────────────┐
│  index.js importa firebase-init.js                         │
│  Firebase se inicializa                                    │
└─────────────────────────┬──────────────────────────────────┘
                          │
                          ▼
┌────────────────────────────────────────────────────────────┐
│  DOM está listo (DOMContentLoaded)                         │
└─────────────────────────┬──────────────────────────────────┘
                          │
        ┌─────────────────┼─────────────────┐
        │                 │                 │
        ▼                 ▼                 ▼
    ┌────────────┐   ┌────────────┐   ┌─────────────┐
    │ Cargar     │   │ Cargar     │   │ Cargar      │
    │ Categorías │   │ Estadístic │   │ Acciones    │
    │            │   │     as     │   │             │
    └─────┬──────┘   └─────┬──────┘   └──────┬──────┘
          │                │                │
    ┌─────▼─────┐    ┌─────▼─────┐    ┌─────▼──────┐
    │ Firestore │    │ Firestore │    │ Firestore  │
    │ [Query]   │    │ [Query]   │    │ [Query]    │
    └─────┬─────┘    └─────┬─────┘    └─────┬──────┘
          │                │                │
    ┌─────▼─────────────────▼────────────────▼──────┐
    │ Datos obtenidos correctamente                │
    │ Datos listos para renderizar                 │
    └─────┬──────────────────────────────────────────┘
          │
    ┌─────▼──────────────────────────────────────────┐
    │ renderizarCategorias()                        │
    │ • Crea encabezados con nombres               │
    │ • Crea celdas con estadísticas               │
    │ • Inserta en tabla #tabla-categorias         │
    └─────┬──────────────────────────────────────────┘
          │
    ┌─────▼──────────────────────────────────────────┐
    │ renderizarAccionesRapidas()                   │
    │ • Crea botones con íconos                     │
    │ • Asigna event listeners                      │
    │ • Inserta en div #acciones-rapidas           │
    └─────┬──────────────────────────────────────────┘
          │
          ▼
    ¡PÁGINA LISTA Y DINÁMICA!
```

---

## Estructura de Datos en Firestore

```
Firestore Database
│
├── categorias/
│   ├── pet/
│   │   ├── nombre: "Plástico PET"
│   │   ├── color: "#6B8E23"
│   │   ├── descripcion: "Botellas de plástico tipo PET"
│   │   └── estadisticas/
│   │       └── actual/
│   │           ├── cantidad: 125
│   │           ├── peso: "250 kg"
│   │           └── ultima_actualizacion: "26/04/2025"
│   │
│   ├── vidrio/
│   │   ├── nombre: "Vidrio"
│   │   ├── color: "#4A7C7E"
│   │   └── ... (similar a pet)
│   │
│   ├── papel/
│   ├── carton/
│   ├── aluminio/
│   ├── organicos/
│   ├── cobre/
│   ├── hierro/
│   ├── polipropileno/
│   └── telas/
│
├── acciones_rapidas/
│   ├── accion1/
│   │   ├── nombre: "Registrar Entrada"
│   │   ├── icono: "📥"
│   │   └── enlace: "recoleccion.html"
│   │
│   ├── accion2/
│   │   ├── nombre: "Registrar Salida"
│   │   ├── icono: "📤"
│   │   └── enlace: "transporte.html"
│   │
│   └── ... (más acciones)
```

---

## Flujo de Actualización de Datos

```
┌─────────────────────────────────────────────────────────────┐
│ Usuario abre consola y ejecuta:                             │
│ actualizarEstadisticas("pet", 150, "300 kg")                │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────────┐
│ Se actualiza en Firestore:                                  │
│ categorias/pet/estadisticas/actual                          │
│ {                                                           │
│   cantidad: 150,                                            │
│   peso: "300 kg",                                           │
│   ultima_actualizacion: "26/04/2025"                        │
│ }                                                           │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────────┐
│ La próxima vez que recargue la página (F5)                 │
│ index.js volverá a cargar los datos actualizados             │
│ y mostrará los cambios automáticamente                       │
└─────────────────────────────────────────────────────────────┘
```

---

## Manejo de Errores

```javascript
// Si NO hay datos en Firestore:
✓ Se muestran 10 categorías por DEFECTO
✓ Se muestran acciones rápidas por DEFECTO
✓ El usuario verá que funciona sin problemas

// Si HAY ERROR de conexión:
✓ Se muestra "Cargando..." en la página
✓ Abre la consola (F12) para ver el error exacto
✓ Verifica que Firestore esté activo
✓ Verifica que los permisos sean correctos
```

---

## Ventajas del Sistema

✅ **Dinámico**: Cambios en Firestore se reflejan automáticamente
✅ **Escalable**: Agrega categorías sin tocar código HTML
✅ **Modular**: Código bien organizado en funciones
✅ **Robusto**: Maneja errores y datos por defecto
✅ **Performante**: Carga eficiente de datos
✅ **Mainteable**: Fácil de entender y modificar

---

## Próximas Mejoras Recomendadas

1. **Caché en memoria**: Para evitar múltiples queries
2. **Real-time listeners**: Para actualizaciones en vivo
3. **Paginación**: Si hay muchas categorías
4. **Búsqueda**: Filtrar categorías dinámicamente
5. **Gráficos**: Mostrar estadísticas visuales
6. **Exportación**: Descargar datos a CSV/PDF

---

## Contacto

Para problemas o sugerencias, revisa:
- GUIA_CARGA_DINAMICA.md - Documentación técnica
- README_RAPIDO.md - Guía rápida
- Consola del navegador (F12) - Errores y logs

¡Éxito! 🚀
