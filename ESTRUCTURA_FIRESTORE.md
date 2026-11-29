# 📊 Guía: Estructura de Datos Firestore para REPDIMAR

Tu index ahora lee datos de **dos colecciones principales**:

## 1️⃣ Colección: `bodega`

Esta colección debe contener documentos con información del inventario actual.

### Estructura recomendada:

```json
{
  "documento1": {
    "categoria": "Plástico PET",
    "cantidad": 125,
    "peso": 250.5,
    "fecha": "2025-04-26",
    "descripcion": "Botellas de plástico recolectadas"
  },
  "documento2": {
    "categoria": "Vidrio",
    "cantidad": 89,
    "peso": 180.0,
    "fecha": "2025-04-26",
    "descripcion": "Vidrio reciclable"
  }
}
```

### Campos esperados:
| Campo | Tipo | Descripción | Requerido |
|-------|------|-------------|-----------|
| `categoria` | string | Tipo de material | ✓ |
| `cantidad` | number | Cantidad de items | ✓ |
| `peso` | number | Peso en kg | ✓ |
| `fecha` | string o date | Fecha del registro | ✓ |
| `descripcion` | string | Detalles adicionales | ✗ |

### Cómo el sistema los procesa:
✓ **Suma total de items**: Suma todas las cantidades
✓ **Suma total de peso**: Suma todos los pesos
✓ **Cantidad de categorías**: Cuenta categorías únicas
✓ **Última entrada**: La fecha más reciente

---

## 2️⃣ Colección: `ingresos_material`

Esta colección debe contener documentos que registren cada ingreso de material.

### Estructura recomendada:

```json
{
  "ingreso_001": {
    "material": "Plástico PET",
    "peso": 50.0,
    "cantidad": 100,
    "fecha": "2025-04-26",
    "operador": "Carlos",
    "origen": "Recolección urbana"
  },
  "ingreso_002": {
    "material": "Vidrio",
    "peso": 35.0,
    "cantidad": 75,
    "fecha": "2025-04-25",
    "operador": "María",
    "origen": "Centro de distribución"
  }
}
```

### Campos esperados:
| Campo | Tipo | Descripción | Requerido |
|-------|------|-------------|-----------|
| `material` | string | Tipo de material | ✓ |
| `peso` | number | Peso en kg | ✓ |
| `cantidad` | number | Cantidad de items | ✓ |
| `fecha` | string o date | Fecha del ingreso | ✓ |
| `operador` | string | Quién registró | ✗ |
| `origen` | string | De dónde viene | ✗ |

### Cómo el sistema los procesa:
✓ **Total de ingresos**: Cuenta documentos
✓ **Total de peso**: Suma todos los pesos
✓ **Peso promedio**: Divide peso total / total ingresos
✓ **Último ingreso**: La fecha más reciente

---

## 🔧 Cómo agregar datos en Firebase Console

### Paso 1: Ir a Firestore
1. Abre https://console.firebase.google.com
2. Selecciona proyecto `repdimarcol`
3. Ve a **Firestore Database**

### Paso 2: Crear colección `bodega`
1. Haz clic en **"Crear colección"**
2. Nombre: `bodega`
3. Haz clic en **"Siguiente"**
4. **Crear documento** y rellena los campos:
   - Campo: `categoria` → Valor: `"Plástico PET"`
   - Campo: `cantidad` → Valor: `125` (número)
   - Campo: `peso` → Valor: `250.5` (número)
   - Campo: `fecha` → Valor: `"2025-04-26"` (string)

### Paso 3: Agregar más documentos a `bodega`
Repite el proceso para más entradas (vidrio, papel, etc.)

### Paso 4: Crear colección `ingresos_material`
1. Haz clic en **"Crear colección"**
2. Nombre: `ingresos_material`
3. Haz clic en **"Siguiente"**
4. Crea documentos con la estructura anterior

---

## 📋 Ejemplo de datos completos

```
Firestore Database (repdimarcol)

bodega/
  ├── doc1
  │   ├── categoria: "Plástico PET"
  │   ├── cantidad: 125
  │   ├── peso: 250.5
  │   └── fecha: "2025-04-26"
  ├── doc2
  │   ├── categoria: "Vidrio"
  │   ├── cantidad: 89
  │   ├── peso: 180.0
  │   └── fecha: "2025-04-26"
  ├── doc3
  │   ├── categoria: "Papel"
  │   ├── cantidad: 200
  │   ├── peso: 300.0
  │   └── fecha: "2025-04-25"
  └── doc4
      ├── categoria: "Cartón"
      ├── cantidad: 150
      ├── peso: 400.0
      └── fecha: "2025-04-25"

ingresos_material/
  ├── ingreso_1
  │   ├── material: "Plástico PET"
  │   ├── peso: 50.0
  │   ├── cantidad: 100
  │   ├── fecha: "2025-04-26"
  │   ├── operador: "Carlos"
  │   └── origen: "Recolección urbana"
  ├── ingreso_2
  │   ├── material: "Vidrio"
  │   ├── peso: 35.0
  │   ├── cantidad: 75
  │   ├── fecha: "2025-04-26"
  │   ├── operador: "María"
  │   └── origen: "Centro de distribución"
  └── ... más ingresos
```

---

## 📊 Resultados que verás en el index

### Resumen Bodega
Mostrará:
- **Total Items**: 564 (suma de todas las cantidades)
- **Peso Total**: 1130.50 kg (suma de todos los pesos)
- **Categorías**: 4 (plástico, vidrio, papel, cartón)
- **Última Entrada**: 26/04/2025

### Resumen Ingresos de Material
Mostrará:
- **Total Ingresos**: 25 (cantidad de documentos)
- **Peso Total**: 1250.00 kg (suma de pesos)
- **Peso Promedio**: 50.00 kg (peso total / total ingresos)
- **Último Ingreso**: 26/04/2025

---

## 🔄 Actualizar datos en tiempo real

Cada vez que cambies datos en Firestore, recarga la página (F5) para ver los cambios en el index.

---

## ⚙️ Configuración de Permisos

Asegúrate de que tus reglas de Firestore permitan lectura:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /bodega/{document=**} {
      allow read: if true;
    }
    match /ingresos_material/{document=**} {
      allow read: if true;
    }
  }
}
```

---

## 🛠️ Funciones disponibles en consola

```javascript
// Ver resumen de bodega
cargarResumenBodega()

// Ver resumen de ingresos
cargarResumenIngresos()
```

Abre la consola (F12) y ejecuta estas funciones para depuración.

---

## 🐛 Solución de problemas

### "Cargando datos..." persiste
- Verifica que la colección `bodega` exista
- Verifica que la colección `ingresos_material` exista
- Abre F12 y mira los errores en rojo

### Los números son 0
- Asegúrate de que los campos `cantidad` y `peso` sean números, no strings
- Verifica que existan documentos en las colecciones

### Las fechas no se muestran bien
- Las fechas deben estar en formato ISO: `"2025-04-26"` o tipo Date de Firebase

---

## 📞 Ejemplo de inserción desde código

Si quieres agregar datos desde código (en la consola del navegador):

```javascript
// Primero importa en index.html:
// <script type="module" src="cargar-datos-inicial.js"></script>

// Luego en la consola (F12):
import { db, collection, addDoc } from "./firebase-init.js";

const docRef = await addDoc(collection(db, "bodega"), {
  categoria: "Aluminio",
  cantidad: 45,
  peso: 90.5,
  fecha: new Date().toISOString().split('T')[0]
});

console.log("Documento agregado con ID:", docRef.id);
```

¡Listo! Tu index ahora mostrará datos en tiempo real desde Firestore. 🚀
