const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const PUERTO = 8791;
const rutaCmd = path.join(os.tmpdir(), "repdimar-nfc-cmd.json");
let ultimo = '{"ok":true,"lector":false,"uid":""}';
const pendientes = new Map();

const ps = spawn(
  "powershell.exe",
  [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.join(__dirname, "lector-puente.ps1"),
  ],
  { windowsHide: true }
);

ps.stdout.setEncoding("utf8");
let resto = "";
ps.stdout.on("data", (chunk) => {
  resto += chunk;
  const lineas = resto.split(/\r?\n/);
  resto = lineas.pop() || "";
  for (const linea of lineas) {
    const t = linea.trim();
    if (!t.startsWith("{") || !t.endsWith("}")) continue;
    let obj = null;
    try {
      obj = JSON.parse(t);
    } catch (_) {
      continue;
    }
    if (obj.cmdId && pendientes.has(obj.cmdId)) {
      const resolver = pendientes.get(obj.cmdId);
      pendientes.delete(obj.cmdId);
      resolver(obj);
      continue;
    }
    ultimo = t;
  }
});
ps.stderr.on("data", (chunk) => {
  process.stderr.write(chunk);
});
ps.on("exit", (code) => {
  console.error("lector-puente.ps1 terminó", code);
  process.exit(code || 1);
});

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    req.on("data", (d) => partes.push(d));
    req.on("end", () => {
      const texto = Buffer.concat(partes).toString("utf8");
      if (!texto) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(texto));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function enviarAccion(accion, campos) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  return new Promise((resolve, reject) => {
    const espera = setTimeout(() => {
      pendientes.delete(id);
      reject(new Error("El lector no respondió. Deja la tarjeta puesta."));
    }, 60000);
    pendientes.set(id, (msg) => {
      clearTimeout(espera);
      resolve(msg);
    });
    fs.writeFileSync(
      rutaCmd,
      "\uFEFF" + JSON.stringify({ id, accion, campos: campos || {} }),
      "utf8"
    );
  });
}

function origenPermitido(origen) {
  if (!origen) return "";
  try {
    const u = new URL(origen);
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h === "127.0.0.1") return origen;
    if (h.endsWith(".web.app") || h.endsWith(".firebaseapp.com")) return origen;
    if (h.endsWith(".github.io")) return origen;
    if (u.protocol === "https:") return origen;
  } catch (_) {
    return "";
  }
  return "";
}

function cabecerasCors(req) {
  const allow = origenPermitido(req.headers.origin || "") || "http://127.0.0.1";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

function responder(res, req, codigo, obj) {
  const cuerpo = JSON.stringify(obj);
  res.writeHead(codigo, {
    "Content-Type": "application/json; charset=utf-8",
    ...cabecerasCors(req),
  });
  res.end(cuerpo);
}

const server = http.createServer(async (req, res) => {
  const cors = cabecerasCors(req);
  for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const ruta = (req.url || "/").split("?")[0];
  if (req.method === "POST" && (ruta === "/formatear" || ruta === "/guardar")) {
    try {
      const cuerpo = ruta === "/guardar" ? await leerCuerpo(req) : {};
      const accion = ruta === "/formatear" ? "formatear" : "guardar";
      const msg = await enviarAccion(accion, cuerpo);
      responder(res, req, msg.ok ? 200 : 400, msg);
    } catch (e) {
      responder(res, req, 500, { ok: false, mensaje: e.message || String(e) });
    }
    return;
  }
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    ...cors,
  });
  res.end(ultimo);
});

server.listen(PUERTO, "127.0.0.1", () => {
  console.log("puente lector en http://127.0.0.1:" + PUERTO + "/uid");
});
