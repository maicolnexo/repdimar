# 🔧 Solución de Problemas - Datos No Cargan

Si no ves datos en el index, sigue estos pasos en orden.

---

## 🎯 PASO 1: Verificar la Consola del Navegador

1. **Abre el navegador en tu index.html**
2. **Presiona F12** para abrir Developer Tools (o Click derecho → Inspeccionar)
3. **Ve a la pestaña "Console"** (Consola)
4. **Busca mensajes de error** (en rojo)

¿Ves algún error? Anota exactamente qué dice.

---

## 🔍 PASO 2: Ejecutar Diagnóstico Automático

Si cargas la página, el diagnóstico debería ejecutarse automáticamente.

En la consola verás algo como:

```
🔍 INICIANDO DIAGNÓSTICO DE FIRESTORE...

✓ Firebase inicializado correctamente
  - Proyecto: repdimarcol

📦 Verificando colección 'bodega'...
  ⚠️ NO HAY DOCUMENTOS EN 'bodega'
  → Necesitas crear documentos en esta colección
```

**Lee cuidadosamente lo que dice el diagnóstico.**

---

## 🚀 PASO 3: Cargar Datos de Ejemplo

Si el diagnóstico dice que no hay datos, ejecuta esto en la consola:

```javascript
cargarDatosDeEjemplo()
```

Cuando te pida confirmación, **haz clic en "OK"** (o presiona Enter).

**Espera** a que terminen los mensajes de carga (verás ✓ para cada elemento).

---

## 🔄 PASO 4: Recarga la Página

Después de cargar datos, **presiona:**
```
F5 (o Ctrl+R)
```

Esto descargará el cache y recargará toda la página.

**Ahora deberías ver los datos en el index.**

---

## ✅ Confirmación de Éxito

Si todo funcionó, deberías ver:

```
📦 Resumen Bodega
├─ Total Items: 609
├─ Peso Total: 1321.00 kg
├─ Categorías: 5
└─ Última Entrada: 26/04/2025

📥 Resumen Ingresos de Material
├─ Total Ingresos: 5
├─ Peso Total: 210.00 kg
├─ Peso Promedio: 42.00 kg
└─ Último Ingreso: 26/04/2025
```

---

## ❌ Si aún no funciona...

### Error 1: "Firebase inicializado correctamente" pero sin datos

**Solución:**
```javascript
cargarDatosDeEjemplo()
```

### Error 2: "Error de permiso" (permission-denied)

**Solución:**
1. Ve a https://console.firebase.google.com
2. Selecciona proyecto `repdimarcol`
3. Ve a **Firestore Database** → **Rules**
4. Reemplaza el contenido con:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true;
    }
  }
}
```

5. Haz clic en **Publish**
6. Recarga tu página

### Error 3: "Project not found"

**Solución:**
1. Ve a https://console.firebase.google.com
2. Verifica que el proyecto `repdimarcol` exista
3. Copia el ID exacto del proyecto
4. Abre `firebase-init.js`
5. Verifica que `projectId: "repdimarcol"` sea exacto
6. Si es diferente, cámbialo

### Error 4: "Module not found" o "Cannot find module"

**Solución:**
1. Verifica que estos archivos existan en la carpeta:
   - ✓ `firebase-init.js`
   - ✓ `index.js`
   - ✓ `diagnostico.js`

2. Verifica que NO haya errores de tipeo en los nombres

---

## 📋 Checklist de Solución Rápida

- [ ] Abrir F12 para ver la consola
- [ ] El diagnóstico se ejecuta automáticamente
- [ ] Ejecutar `cargarDatosDeEjemplo()` en la consola
- [ ] Hacer clic en "OK" en la confirmación
- [ ] Esperar a ver ✓ para cada elemento
- [ ] Recarga la página (F5)
- [ ] ¡Datos deberían aparecer!

---

## 🆘 Si nada funciona...

1. **Captura de pantalla de la consola** (F12) con los errores
2. **Verifica:**
   - ¿Ves "Firebase inicializado correctamente"?
   - ¿Dice "NO HAY DOCUMENTOS" o dice "ERROR"?
   - ¿Qué proyecto muestra? (debe ser `repdimarcol`)

3. **Ejecuta en la consola:**
   ```javascript
   diagnosticar()
   ```
   Y comparte la salida completa.

---

## 🎓 Resumen de cómo funciona

```
┌─────────────┐
│ Abres index │
└──────┬──────┘
       │
       ▼
┌──────────────────────┐
│ diagnostico.js corre │
└──────────┬───────────┘
           │
           ▼
    ¿Hay datos en Firestore?
    ├─ SÍ → Se muestran en la página ✓
    └─ NO → Ejecuta cargarDatosDeEjemplo()
                        │
                        ▼
                 Datos se agregan a Firestore
                        │
                        ▼
                 Recarga la página (F5)
                        │
                        ▼
                    ✅ ¡Funciona!
```

---

¿Cuál es el error exacto que ves en la consola? Comparte para ayudarte mejor.
