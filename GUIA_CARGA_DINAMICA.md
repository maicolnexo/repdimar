# 📋 Guía: Carga Dinámica de Datos en REPDIMAR

## ¿Qué se ha hecho?

Se ha transformado el index de REPDIMAR en un sistema **100% dinámico** que carga automáticamente datos desde Firestore. Ya no hay elementos hardcodeados.

### Cambios principales:

✅ **Nuevo archivo `firebase-init.js`**: Configuración centralizada y limpia de Firebase
✅ **Nuevo archivo `index.js`**: Lógica para cargar datos dinámicamente desde Firestore
✅ **HTML mejorado**: Estructura moderna, responsive y bien organizada
✅ **Estilos modernos**: Interfaz más profesional con grid layout y transiciones

---

## 📊 Estructura de datos en Firestore

Para que el sistema funcione correctamente, necesitas crear esta estructura en tu base de datos Firestore:

### 1. Colección: `categorias`

Crea una colección llamada **`categorias`** con documentos para cada tipo de material:

```json
{
  "id": "pet",
  "nombre": "Plástico PET",
  "color": "#6B8E23",
  "descripcion": "Botellas de plástico tipo PET"
}
```

**Ejemplo de documentos a crear:**
- `pet` - Plástico PET
- `vidrio` - Vidrio
- `papel` - Papel
- `carton` - Cartón
- `aluminio` - Aluminio
- `organicos` - Órganicos
- `cobre` - Cobre
- `hierro` - Hierro
- `polipropileno` - Polipropileno
- `telas` - Telas

### 2. Subcolección: `categorias/{categoriaId}/estadisticas`

Dentro de cada categoría, crea una subcolección **`estadisticas`** con datos actualizados:

```json
{
  "cantidad": 125,
  "peso": "250 kg",
  "ultima_actualizacion": "2025-04-26"
}
```

**Ejemplo en estructura de árbol:**
```
categorias/
├── pet/
│   └── estadisticas/
│       └── actual (documento)
│           ├── cantidad: 125
│           ├── peso: "250 kg"
│           └── ultima_actualizacion: "2025-04-26"
├── vidrio/
│   └── estadisticas/
│       └── actual
├── papel/
│   └── estadisticas/
│       └── actual
... (más categorías)
```

### 3. Colección: `acciones_rapidas` (Opcional)

Para personalizar los botones de acciones rápidas, crea una colección **`acciones_rapidas`**:

```json
{
  "nombre": "Registrar Entrada",
  "icono": "📥",
  "enlace": "recoleccion.html"
}
```

Si NO creas esta colección, se usarán acciones por defecto.

---

## 🚀 Cómo agregar datos a Firestore

### Opción 1: Desde la Consola de Firebase (Recomendado para comenzar)

1. Ve a [https://console.firebase.google.com](https://console.firebase.google.com)
2. Selecciona tu proyecto: `repdimarcol`
3. Ve a **Firestore Database**
4. Crea las colecciones y documentos manualmente usando la interfaz visual

### Opción 2: Usando código JavaScript

Crea un archivo temporal (por ej: `cargar-datos-inicial.js`) para cargar datos masivamente:

```javascript
import { db, collection, addDoc } from "./firebase-init.js";

async function cargarDatosIniciales() {
  const categoriasData = [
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

  for (const cat of categoriasData) {
    const catRef = await addDoc(collection(db, "categorias"), cat);
    
    // Agregar estadísticas iniciales
    await addDoc(collection(db, `categorias/${catRef.id}/estadisticas`), {
      cantidad: 0,
      peso: "0 kg",
      ultima_actualizacion: new Date().toLocaleDateString()
    });
    
    console.log(`✓ Categoría creada: ${cat.nombre}`);
  }
}

cargarDatosIniciales();
```

---

## 🔄 Cómo actualizar estadísticas

Para actualizar la cantidad y peso de cada categoría desde tu aplicación, puedes crear funciones así:

```javascript
import { db, collection, getDocs, setDoc, doc } from "./firebase-init.js";

async function actualizarEstadisticas(categoriaId, cantidad, peso) {
  const estadisticasRef = doc(db, `categorias/${categoriaId}/estadisticas`, "actual");
  
  await setDoc(estadisticasRef, {
    cantidad: cantidad,
    peso: peso,
    ultima_actualizacion: new Date().toLocaleDateString()
  }, { merge: true });
  
  console.log(`✓ Estadísticas actualizadas para ${categoriaId}`);
}

// Uso:
actualizarEstadisticas("pet", 150, "300 kg");
```

---

## 📱 Archivos clave

| Archivo | Propósito |
|---------|-----------|
| `firebase-init.js` | Configuración centralizada de Firebase |
| `index.js` | Lógica de carga dinámica y renderizado |
| `index.html` | Estructura HTML moderna y responsive |
| `style.css` | Estilos generales |

---

## ✨ Características del nuevo sistema

- ✅ **Totalmente dinámico**: Los datos se cargan desde Firestore
- ✅ **Responsive**: Se adapta a diferentes tamaños de pantalla
- ✅ **Moderno**: Interfaz mejorada con colores y transiciones
- ✅ **Escalable**: Fácil de agregar más categorías o datos
- ✅ **Sin hardcoding**: No hay elementos fijos en el código
- ✅ **Actualización en tiempo real**: Refleja cambios en Firestore

---

## 🛠️ Próximos pasos sugeridos

1. **Crear las colecciones en Firestore** (datos iniciales)
2. **Probar el index** - Debería mostrar las categorías y estadísticas
3. **Agregar funcionalidad a los botones** - Vincularlos a acciones específicas
4. **Crear un módulo de actualización** - Para modificar datos desde la aplicación
5. **Agregar gráficos** - Mostrar estadísticas visuales

---

## 🐛 Solución de problemas

### "Cargando..." persiste en la página
- Verifica que Firestore esté activo y que la configuración Firebase sea correcta
- Abre la consola del navegador (F12) para ver errores específicos

### No se cargan las categorías
- Asegúrate de que la colección `categorias` exista en Firestore
- Verifica que los documentos tengan la estructura correcta
- Revisa la consola para ver el error exact

### Los datos no se actualizan
- Cambia el `console.log` de la línea 82 en `index.js` para depuración
- Verifica permisos de Firestore (reglas de seguridad)

---

## 📞 Soporte

Para preguntas o problemas, revisa:
- La consola del navegador (F12) - Presionar Ctrl+Shift+J
- Los logs de Firebase en la consola de Firebase
- La estructura de datos en Firestore

¡Éxito! 🚀
