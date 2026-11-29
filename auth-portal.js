/**
 * Pantalla de acceso inicial para todas las páginas: bloquea el contenido hasta
 * iniciar sesión con correo/contraseña o Google (no sesión anónima).
 */
import {
  auth,
  collection,
  createUserWithEmailAndPassword,
  db,
  doc,
  getDoc,
  getDocs,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from "./firebase-init.js?v=actualiza2";
import { abrirCampos, descifrarTexto } from "./repdimar-cifrado.js?v=cifrado1";
import {
  SUFIJO_EMAIL_ID_OPERARIO,
  COLECCION_CONFIGURACION,
  DOC_ACCESO_SITIO,
  idOperarioDesdeEmail,
  rolPuedeIniciarSesion,
  accesoYaVerificado,
  guardarAccesoVerificado,
  olvidarAccesoVerificado,
  authPortalMarcarSesionPersistida,
  authPortalTeniaSesionPersistida,
  leerRolDocumento,
  mensajeErrorFirebaseAuth,
  resolverEmailParaAuth,
  textoEtiquetaSesion,
} from "./auth-shared.js?v=acceso12";
import { activarOnline } from "./repdimar-online.js?v=actualiza1";

function $(id) {
  return document.getElementById(id);
}

function correoNormalizado(s) {
  return String(s ?? "").trim().toLowerCase();
}

function setPortalError(msg) {
  const el = $("auth-portal-error");
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.classList.add("is-visible");
  } else {
    el.textContent = "";
    el.classList.remove("is-visible");
  }
}

let authPortalPrimeraResolucion = false;
let accesoConfirmado = false;
let comprobandoPerfil = false;

function normPerfil(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function leerRolOperador(data) {
  return leerRolDocumento(data);
}

async function leerRolesAcceso() {
  const snap = await getDoc(doc(db, COLECCION_CONFIGURACION, DOC_ACCESO_SITIO));
  if (!snap.exists()) return null;
  const lista = snap.data()?.roles;
  return Array.isArray(lista) ? lista.map((x) => String(x)) : [];
}

function perfilEstaBloqueado(data) {
  const estado = String(data?.estado ?? data?.Estado ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  return estado === "bloqueado" || estado === "inactivo";
}

async function perfilPuedeEntrar(rol) {
  return rolPuedeIniciarSesion(rol, await leerRolesAcceso());
}

let correoValidado = "";

function numeroTarjetaOperador(data) {
  const d = data || {};
  const valor = d.numeroTarjeta ?? d.NumeroTarjeta ?? d.uidTarjeta ?? d.uidNfc ?? "";
  return String(valor).replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
}

function mostrarPasoClave(abierto) {
  const correo = $("auth-portal-paso-correo");
  const clave = $("auth-portal-paso-clave");
  if (correo) correo.hidden = abierto;
  if (clave) clave.hidden = !abierto;
  if (!abierto) {
    const usuario = /** @type {HTMLInputElement | null} */ ($("auth-portal-usuario"));
    const pass = /** @type {HTMLInputElement | null} */ ($("auth-portal-password"));
    if (usuario) usuario.value = "";
    if (pass) pass.value = "";
  }
}

async function operadorPorCampoEmail(correo) {
  const bus = correoNormalizado(correo);
  if (!bus.includes("@")) return null;
  const lista = await listarOperadores();
  return lista.find((op) => correoNormalizado(op.data?.email) === bus) || null;
}

function leerClaveOperador(data) {
  if (!data || typeof data !== "object") return "";
  for (const [clave, valor] of Object.entries(data)) {
    const n = normPerfil(clave).replace(/[^a-z]/g, "");
    if (n === "contrasena" || n === "password" || n === "clave") return String(valor ?? "");
  }
  return "";
}

function abrirVentanaError(msg) {
  const caja = $("auth-portal-ventana");
  const texto = $("auth-portal-ventana-msg");
  if (texto) texto.textContent = msg || "No puedes entrar a esta aplicación.";
  if (caja) caja.hidden = false;
  setPortalError("");
}

function cerrarVentanaError() {
  const caja = $("auth-portal-ventana");
  if (caja) caja.hidden = true;
}

async function listarOperadores() {
  const snap = await getDocs(collection(db, "operators"));
  return snap.docs.map((item) => ({ id: item.id, data: item.data() || {} }));
}

function coincideOperador(op, raw, emailFirebase) {
  const bus = correoNormalizado(emailFirebase);
  const crudo = correoNormalizado(raw);
  if (crudo && correoNormalizado(op.id) === crudo) return true;
  const data = op.data || {};
  const campos = [
    "email",
    "Email",
    "correo",
    "Correo",
    "mail",
    "Mail",
    "correoElectronico",
    "emailUsuario",
    "userEmail",
    "documentoOperador",
    "documento",
    "cedula",
    "usuario",
    "user",
  ];
  for (const campo of campos) {
    const valor = correoNormalizado(data[campo]);
    if (valor && (valor === bus || valor === crudo)) return true;
  }
  return false;
}

function correosDeOperador(op) {
  const data = op?.data || {};
  const sintetico = (String(op.id) + SUFIJO_EMAIL_ID_OPERARIO).toLowerCase();
  const lista = [sintetico];
  for (const campo of ["email", "correo", "mail", "correoElectronico", "emailUsuario", "userEmail"]) {
    const valor = String(data[campo] ?? "").trim();
    if (valor.includes("@")) lista.push(valor);
  }
  return [...new Set(lista.filter(Boolean))];
}

function claveParaFirebase(password) {
  const c = String(password ?? "");
  if (c.length >= 6) return c;
  return (c + "000000").slice(0, 6);
}

async function abrirSesionOperador(op, password) {
  const correos = correosDeOperador(op);
  const claveAuth = claveParaFirebase(password);
  const claves = claveAuth === password ? [password] : [password, claveAuth];
  let ultimo = null;
  for (const correo of correos) {
    for (const clave of claves) {
      try {
        await signInWithEmailAndPassword(auth, correo, clave);
        return;
      } catch (e) {
        ultimo = e;
        const code = String(e?.code ?? "");
        if (
          code !== "auth/invalid-credential" &&
          code !== "auth/wrong-password" &&
          code !== "auth/user-not-found" &&
          code !== "auth/invalid-email"
        ) {
          throw e;
        }
      }
    }
  }
  for (const correo of correos) {
    try {
      await createUserWithEmailAndPassword(auth, correo, claveAuth);
      return;
    } catch (e) {
      ultimo = e;
      const code = String(e?.code ?? "");
      if (code !== "auth/email-already-in-use" && code !== "auth/invalid-email") throw e;
    }
  }
  const error = new Error(
    "Encontramos el operario, pero su cuenta de acceso ya existe con otra clave. Tiene que ser la misma contraseña guardada en operators."
  );
  error.code = ultimo?.code || "auth/email-already-in-use";
  throw error;
}

async function buscarOperador(raw, emailFirebase) {
  const id = String(raw || "").trim();
  if (id && !id.includes("@")) {
    const directo = await getDoc(doc(db, "operators", id));
    if (directo.exists()) return abrirPerfil(directo.id, directo.data());
  }
  const lista = await listarOperadores();
  const planos = await Promise.all(
    lista.map(async (op) => ({ id: op.id, data: await abrirCampos(op.data) }))
  );
  const hallado = planos.find((op) => coincideOperador(op, raw, emailFirebase));
  if (hallado) return hallado;
  const ids = [idOperarioDesdeEmail(id), idOperarioDesdeEmail(emailFirebase)];
  if (id && !id.includes("@")) ids.push(id.toLowerCase());
  return planos.find((op) => ids.includes(correoNormalizado(op.id))) || null;
}

async function abrirPerfil(id, data) {
  return { id, data: await abrirCampos(data || {}) };
}

async function operadorDeSesion(u) {
  const email = String(u?.email || "");
  if (email.endsWith(SUFIJO_EMAIL_ID_OPERARIO)) {
    const id = email.slice(0, -SUFIJO_EMAIL_ID_OPERARIO.length);
    const directo = await getDoc(doc(db, "operators", id));
    if (directo.exists()) return abrirPerfil(directo.id, directo.data());
  }
  return buscarOperador(email, email);
}

async function exigirOperadorPermitido(raw, emailFirebase, password) {
  const op = await buscarOperador(raw, emailFirebase);
  if (!op) {
    abrirVentanaError("No encontramos ese operario. El acceso usa el ID o el correo guardado en operators.");
    return null;
  }
  const clave = await descifrarTexto(leerClaveOperador(op.data));
  if (!clave || clave.trim() !== String(password).trim()) {
    abrirVentanaError("La contraseña no coincide con la credencial del operario.");
    return null;
  }
  if (perfilEstaBloqueado(op.data)) {
    abrirVentanaError("Este perfil está bloqueado.");
    return null;
  }
  if (!(await perfilPuedeEntrar(leerRolOperador(op.data)))) {
    abrirVentanaError("🚫 USUARIO NO AUTORIZADO, ACCESO DENEGADO 🔒");
    return null;
  }
  return op;
}

function actualizarVistaPortalAuth() {
  const u = auth.currentUser;
  const overlay = $("repdimar-auth-overlay");

  const permitido = Boolean(u && !u.isAnonymous && accesoConfirmado);

  if (permitido) authPortalMarcarSesionPersistida(true);
  else if (!comprobandoPerfil) authPortalMarcarSesionPersistida(false);

  if (overlay && !authPortalPrimeraResolucion) {
    authPortalPrimeraResolucion = true;
    overlay.classList.remove("repdimar-auth-overlay--boot");
    overlay.classList.remove("repdimar-auth-overlay--optimistic");
  }

  if (overlay) {
    overlay.classList.toggle("repdimar-auth-overlay--espera", comprobandoPerfil);
    overlay.classList.toggle("is-hidden", permitido && !comprobandoPerfil);
  }
  document.documentElement.classList.toggle("repdimar-auth-ok", permitido);

  const form = $("auth-portal-form");
  const ses = $("auth-portal-sesion");
  const emailDisp = $("auth-portal-email-display");
  if (form && ses && u) {
    form.hidden = true;
    ses.hidden = false;
    if (emailDisp) emailDisp.textContent = textoEtiquetaSesion(u);
  } else if (form && ses) {
    form.hidden = false;
    ses.hidden = true;
  }

  window.dispatchEvent(
    new CustomEvent("repdimar-auth-changed", {
      detail: { user: permitido ? u : null },
    })
  );
}

async function portalContinuarCorreo() {
  activarOnline(5);
  const emailIn = /** @type {HTMLInputElement | null} */ ($("auth-portal-email"));
  const btn = /** @type {HTMLButtonElement | null} */ ($("auth-portal-continuar"));
  const correo = String(emailIn?.value ?? "").trim();
  if (!correo || !correo.includes("@")) {
    setPortalError("Escribe el correo guardado en el operario.");
    mostrarPasoClave(false);
    return;
  }
  setPortalError("");
  cerrarVentanaError();
  if (btn) btn.disabled = true;
  try {
    const op = await operadorPorCampoEmail(correo);
    if (!op) {
      correoValidado = "";
      mostrarPasoClave(false);
      abrirVentanaError("Ese correo no está autorizado.");
      return;
    }
    correoValidado = correoNormalizado(op.data.email);
    const aviso = $("auth-portal-correo-ok");
    if (aviso) aviso.textContent = "Correo reconocido. Apoya la tarjeta o escribe el usuario y la clave.";
    mostrarPasoClave(true);
    $("auth-portal-usuario")?.focus();
  } catch (e) {
    console.error("[auth-portal] correo", e);
    mostrarPasoClave(false);
    setPortalError("No se pudo consultar operators. Revisa que la app esté Online.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function portalLeerTarjeta() {
  const btn = /** @type {HTMLButtonElement | null} */ ($("auth-portal-tarjeta"));
  const usuario = /** @type {HTMLInputElement | null} */ ($("auth-portal-usuario"));
  if (!correoValidado) {
    mostrarPasoClave(false);
    setPortalError("Primero valida el correo.");
    return;
  }
  if (btn) btn.disabled = true;
  setPortalError("");
  try {
    const res = await fetch("http://127.0.0.1:8791/uid", { cache: "no-store" });
    const data = await res.json();
    const uid = String(data?.uid || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
    if (!uid) {
      setPortalError("No hay tarjeta en el lector. Puedes escribir el usuario.");
      return;
    }
    const lista = await listarOperadores();
    const op = lista.find((item) => numeroTarjetaOperador(item.data) === uid);
    if (!op || correoNormalizado(op.data?.email) !== correoValidado) {
      setPortalError("La tarjeta no corresponde a ese correo. Puedes escribir el usuario.");
      return;
    }
    if (usuario) usuario.value = op.id;
  } catch (e) {
    console.warn("[auth-portal] tarjeta", e);
    setPortalError("No se pudo leer la tarjeta. Puedes escribir el usuario.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function portalIniciarSesionEmail() {
  activarOnline(5);
  const usuarioIn = /** @type {HTMLInputElement | null} */ ($("auth-portal-usuario"));
  const passIn = /** @type {HTMLInputElement | null} */ ($("auth-portal-password"));
  const btnLogin = /** @type {HTMLButtonElement | null} */ ($("auth-portal-login"));
  const rawLogin = String(usuarioIn?.value ?? "").trim();
  const password = String(passIn?.value ?? "");
  if (!correoValidado) {
    mostrarPasoClave(false);
    setPortalError("Primero valida el correo.");
    return;
  }
  const { emailFirebase } = resolverEmailParaAuth(rawLogin);
  if (!emailFirebase || !password) {
    setPortalError("Escribe el usuario y la clave.");
    return;
  }
  setPortalError("");
  cerrarVentanaError();
  if (btnLogin) btnLogin.disabled = true;
  try {
    const op = await exigirOperadorPermitido(rawLogin, emailFirebase, password);
    if (!op) return;
    if (correoNormalizado(op.data?.email) !== correoValidado) {
      abrirVentanaError("Ese usuario no corresponde al correo validado.");
      return;
    }
    await abrirSesionOperador(op, password);
    if (passIn) passIn.value = "";
    setPortalError("");
  } catch (e) {
    console.error("[auth-portal]", e?.code, e);
    const errCode = String(e?.code ?? "");
    const msg =
      errCode === "auth/email-already-in-use" ||
      errCode === "auth/invalid-credential" ||
      errCode === "auth/wrong-password"
        ? "Encontramos el operario, pero su cuenta de acceso ya existe con otra clave. Tiene que ser la misma contraseña guardada en operators."
        : mensajeErrorFirebaseAuth(e);
    setPortalError(msg);
  } finally {
    if (btnLogin) btnLogin.disabled = false;
  }
}

async function portalGoogle() {
  const btn = /** @type {HTMLButtonElement | null} */ ($("auth-portal-google"));
  setPortalError("");
  if (btn) btn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(auth, provider);
    setPortalError("");
  } catch (e) {
    console.error("[auth-portal google]", e?.code, e);
    setPortalError(mensajeErrorFirebaseAuth(e));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function portalRegistrar() {
  const emailIn = /** @type {HTMLInputElement | null} */ ($("auth-portal-email"));
  const passIn = /** @type {HTMLInputElement | null} */ ($("auth-portal-password"));
  const btn = /** @type {HTMLButtonElement | null} */ ($("auth-portal-registrar"));
  const rawLogin = String(emailIn?.value ?? "").trim();
  const { emailFirebase } = resolverEmailParaAuth(rawLogin);
  const password = String(passIn?.value ?? "");
  if (!emailFirebase || !password) {
    setPortalError("Escribe correo (o ID operario) y contraseña.");
    return;
  }

  cerrarVentanaError();
  setPortalError("");
  if (btn) btn.disabled = true;
  try {
    const op = await exigirOperadorPermitido(rawLogin, emailFirebase, password);
    if (!op) return;
    await abrirSesionOperador(op, password);
    if (passIn) passIn.value = "";
    setPortalError("");
  } catch (e) {
    console.error("[auth-portal registrar]", e?.code, e);
    setPortalError(mensajeErrorFirebaseAuth(e));
  } finally {
    if (btn) btn.disabled = false;
  }
}

function montarDomPortal() {
  if (document.documentElement.dataset.skipAuthPortal === "true") return;
  if ($("repdimar-app-shell")) return;

  const shell = document.createElement("div");
  shell.id = "repdimar-app-shell";
  while (document.body.firstChild) {
    shell.appendChild(document.body.firstChild);
  }
  document.body.appendChild(shell);

  const overlay = document.createElement("div");
  overlay.id = "repdimar-auth-overlay";
  const sesionLocal = authPortalTeniaSesionPersistida();
  overlay.className =
    "repdimar-auth-overlay" +
    (sesionLocal ? " repdimar-auth-overlay--optimistic" : " repdimar-auth-overlay--boot");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Acceso REPDIMAR");
  overlay.innerHTML = `
<div class="repdimar-auth-boot-msg" aria-live="polite">
  <p>Cargando…</p>
  <div class="repdimar-carga" role="progressbar" aria-label="Cargando">
    <div class="repdimar-carga-riel"><span class="repdimar-carga-lleno"></span></div>
    <span class="repdimar-carga-hoja" aria-hidden="true">
      <svg viewBox="0 0 64 64" width="52" height="52">
        <path fill="#d4f7a8" d="M8 40c10-24 32-30 50-27-2 22-18 38-40 41-5 .6-10-5-10-14z"/>
        <path fill="none" stroke="#145c28" stroke-width="2.2" stroke-linecap="round" d="M16 44c14-3 26-12 36-26"/>
        <path fill="none" stroke="#1f7a38" stroke-width="1.6" stroke-linecap="round" d="M30 36c2 6 1 12-3 18M40 28c4 5 5 11 3 18"/>
        <path fill="#8ed45f" d="M8 46c6 2 10 0 12-4-5 0-9 1-12 4z"/>
      </svg>
    </span>
  </div>
</div>
<div class="repdimar-auth-card">
  <div class="repdimar-auth-marca">
    <img src="logorep.png" alt="" width="56" height="56" />
    <h1>REPDIMAR · Acceso</h1>
    <p>Inicia sesión para usar la aplicación</p>
  </div>
  <div id="auth-portal-error" class="repdimar-auth-error"></div>
  <div id="auth-portal-form">
    <div id="auth-portal-paso-correo" class="repdimar-auth-form-grid">
      <label>
        <span>Correo del operario</span>
        <input type="email" id="auth-portal-email" autocomplete="username" spellcheck="false" placeholder="correo@…" />
      </label>
      <button type="button" id="auth-portal-continuar" class="repdimar-auth-btn-prim">Continuar</button>
    </div>
    <div id="auth-portal-paso-clave" class="repdimar-auth-form-grid" hidden>
      <p id="auth-portal-correo-ok" class="repdimar-auth-correo-ok"></p>
      <label>
        <span>Usuario</span>
        <input type="text" id="auth-portal-usuario" autocomplete="username" spellcheck="false" placeholder="ID del operario" />
      </label>
      <label>
        <span>Clave</span>
        <input type="password" id="auth-portal-password" autocomplete="current-password" placeholder="Clave" />
      </label>
      <div class="repdimar-auth-botones">
        <button type="button" id="auth-portal-tarjeta" class="repdimar-auth-btn-sec">Leer tarjeta</button>
        <button type="button" id="auth-portal-login" class="repdimar-auth-btn-prim">Entrar</button>
        <button type="button" id="auth-portal-volver" class="repdimar-auth-btn-sec">Otro correo</button>
      </div>
    </div>
  </div>
  <div id="auth-portal-sesion" hidden style="margin-top:12px;">
    <p style="margin:0;font-size:0.78rem;color:#c8f0cc;"><span id="auth-portal-email-display"></span></p>
    <button type="button" id="auth-portal-logout" class="repdimar-auth-btn-sec" style="margin-top:8px;width:100%">Salir</button>
  </div>
  <details class="repdimar-auth-ayuda">
    <summary>Ayuda rápida</summary>
    <p>
      Primero se valida el correo del campo <code>email</code> en <code>operators</code>.
      Si coincide, se abre usuario y clave: puedes apoyar la tarjeta para completar el usuario, o escribirlo.
      Entran los roles marcados en Ajuste globales, hoja Acceso. El administrador siempre entra.
    </p>
  </details>
</div>
<div id="auth-portal-ventana" class="repdimar-auth-ventana" hidden>
  <div class="repdimar-auth-ventana-caja" role="alertdialog" aria-modal="true" aria-labelledby="auth-portal-ventana-titulo">
    <h2 id="auth-portal-ventana-titulo">No puedes entrar</h2>
    <p id="auth-portal-ventana-msg"></p>
    <button type="button" id="auth-portal-ventana-cerrar" class="repdimar-auth-btn-prim">Cerrar</button>
  </div>
</div>`;

  document.body.insertBefore(overlay, shell);

  $("auth-portal-continuar")?.addEventListener("click", () => void portalContinuarCorreo());
  $("auth-portal-tarjeta")?.addEventListener("click", () => void portalLeerTarjeta());
  $("auth-portal-login")?.addEventListener("click", () => void portalIniciarSesionEmail());
  $("auth-portal-volver")?.addEventListener("click", () => {
    correoValidado = "";
    cerrarVentanaError();
    setPortalError("");
    mostrarPasoClave(false);
    $("auth-portal-email")?.focus();
  });
  $("auth-portal-password")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void portalIniciarSesionEmail();
  });
  $("auth-portal-usuario")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void portalIniciarSesionEmail();
  });
  $("auth-portal-email")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void portalContinuarCorreo();
  });
  $("auth-portal-logout")?.addEventListener("click", async () => {
    try {
      olvidarAccesoVerificado();
      authPortalMarcarSesionPersistida(false);
      await signOut(auth);
      setPortalError("");
    } catch (e) {
      console.error(e);
      setPortalError(e?.message || String(e));
    }
  });
  $("auth-portal-ventana-cerrar")?.addEventListener("click", () => cerrarVentanaError());
  onAuthStateChanged(auth, (u) => {
    void confirmarPerfilSesion(u);
  });
  void auth
    .authStateReady()
    .catch((err) => console.warn("[auth-portal] authStateReady", err))
    .finally(() => {
      if (!authPortalPrimeraResolucion) actualizarVistaPortalAuth();
    });
}

async function confirmarPerfilSesion(u) {
  if (!u || u.isAnonymous) {
    accesoConfirmado = false;
    comprobandoPerfil = false;
    olvidarAccesoVerificado();
    actualizarVistaPortalAuth();
    return;
  }
  if (accesoYaVerificado(u.uid)) {
    accesoConfirmado = true;
    comprobandoPerfil = false;
    actualizarVistaPortalAuth();
    return;
  }
  comprobandoPerfil = true;
  accesoConfirmado = false;
  actualizarVistaPortalAuth();
  try {
    const op = await operadorDeSesion(u);
    if (op && perfilEstaBloqueado(op.data)) {
      accesoConfirmado = false;
      olvidarAccesoVerificado();
      await signOut(auth);
      abrirVentanaError("Este perfil está bloqueado.");
      return;
    }
    const permitido = op ? await perfilPuedeEntrar(leerRolOperador(op.data)) : false;
    if (!op || !permitido) {
      accesoConfirmado = false;
      olvidarAccesoVerificado();
      await signOut(auth);
      abrirVentanaError(
        op
          ? "🚫 USUARIO NO AUTORIZADO, ACCESO DENEGADO 🔒"
          : "No hay un operario con estas credenciales de acceso."
      );
      return;
    }
    accesoConfirmado = true;
    guardarAccesoVerificado(u.uid);
  } catch (e) {
    console.warn("[auth-portal] perfil", e);
    accesoConfirmado = false;
    olvidarAccesoVerificado();
    try {
      await signOut(auth);
    } catch {
      /* la sesión ya se cerró */
    }
    abrirVentanaError("No se pudo comprobar el perfil en operators. Pasa a Online e inténtalo de nuevo.");
  } finally {
    comprobandoPerfil = false;
    actualizarVistaPortalAuth();
  }
}

montarDomPortal();
