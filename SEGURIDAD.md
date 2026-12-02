# Seguridad REPDIMAR — acciones operativas

Este archivo describe lo que el código ya preparó y lo que **tú** debes aplicar en Google Cloud / Firebase (no se puede hacer solo desde el repo).

## 1. Desplegar reglas (obligatorio)

Con [Firebase CLI](https://firebase.google.com/docs/cli) iniciado sesión:

```bash
firebase login
firebase use repdimarcol
firebase deploy --only firestore:rules,storage,database
```

Si usas Firebase Hosting (cabeceras CSP, X-Frame-Options, etc.):

```bash
firebase deploy --only hosting
```

Sin desplegar las reglas, la base puede seguir abierta a quien tenga la API key.

## 2. Restringir la Browser API key (anti-robo)

1. [Google Cloud Console → Credenciales](https://console.cloud.google.com/apis/credentials?project=repdimarcol)
2. Abre la clave **Browser key** (la que empieza por `AIza…` usada en la web).
3. **Restricciones de aplicación** → Sitios web HTTP:
   - `https://TU-DOMINIO/*`
   - `https://repdimarcol.web.app/*`
   - `https://repdimarcol.firebaseapp.com/*`
   - (opcional local) `http://localhost/*`
4. **Restricciones de API** → solo las que usa la app, por ejemplo:
   - Identity Toolkit API
   - Token Service API
   - Cloud Firestore API
   - Firebase Installation Service
   - (si aplica) Storage / Analytics
5. Guarda. Si GitHub ya alertó la key: **rota** (crear clave nueva, actualizar `firebase-init.js`, restringir, borrar la vieja).

La API key de cliente **siempre** se ve en el navegador; la defensa real es restricción + Auth + reglas.

## 3. Android, POS y otros dispositivos

Las reglas `request.auth != null` **no son exclusivas de la web**.

- Cualquier cliente del mismo proyecto (`repdimarcol`) que **inicie sesión con Firebase Auth** (app Android, POS, otra web) puede leer/escribir igual que antes.
- Lo que se corta es el acceso **sin login** (navegador anónimo, scripts con solo la API key, scrapers).
- La **Browser key** (dominios HTTPS) y la **Android key** (nombre de paquete + SHA-1) son credenciales distintas: restringe cada una en su plataforma; no pongas restricción de sitios web en la key de Android.
- Si un POS hoy habla con Firestore **sin Auth**, hay que hacerle login (mismo Email/contraseña, Google o usuario de dispositivo). Si ya entra con usuario/clave Firebase, no cambia nada al publicar estas reglas.

Comprobación rápida tras publicar reglas: abrir la app Android y el POS, iniciar sesión y hacer una lectura/escritura típica. Si sale `PERMISSION_DENIED`, ese cliente no está autenticado.

## 4. Authentication

En Firebase Console → Authentication:

- Desactiva proveedores que no uses.
- No habilites **Anonymous** si no lo necesitas (salvo que Android/POS dependan de ello; entonces déjalo y asegúrate de que sí crean sesión).
- Revisa usuarios huérfanos.

## 5. Qué ya endurece el código

| Control | Archivo / capa |
|--------|----------------|
| Firestore solo con sesión | `firestore.rules` |
| Storage solo `operators/` + sesión | `storage.rules` |
| Realtime Database cerrado | `database.rules.json` |
| Cabeceras CSP / anti-iframe | `firebase.json` (Hosting) |
| Metas + silencio de consola en HTTPS | `repdimar-seguridad.js` |
| Formulario legado sin guardar claves | `firebaseconect.js`, `firebase-config.js` |
| Diagnóstico sin volcar datos | `diagnostico.js` |
| Cifrado AES-GCM campos sensibles | `repdimar-cifrado.js` |
| Portal Auth + roles | `auth-portal.js` |
| Online/Offline + cierre de sesión | `repdimar-online.js` |

## 6. Límites honestos

- El JavaScript del navegador **se puede inspeccionar**; la ingeniería inversa total no se evita con ofuscación.
- La protección de datos está en **Auth + reglas + API key restringida**.
- Tras desplegar reglas, prueba login y una lectura de bodega/operarios.

## 7. Debug controlado

En producción la consola se silencia. Para depurar:

```js
localStorage.setItem("repdimar-debug", "1");
// recarga con ?debug=1
```
