# Lee la tarjeta del ACR122U por Windows: número, tipo y memoria.
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ScardPuente {
  [DllImport("winscard.dll")]
  public static extern int SCardEstablishContext(int dwScope, IntPtr r1, IntPtr r2, out IntPtr phContext);
  [DllImport("winscard.dll", CharSet=CharSet.Unicode)]
  public static extern int SCardListReaders(IntPtr hContext, string mszGroups, char[] mszReaders, ref int pcchReaders);
  [DllImport("winscard.dll", CharSet=CharSet.Unicode)]
  public static extern int SCardConnect(IntPtr hContext, string szReader, int dwShareMode, int dwPreferredProtocols, out IntPtr phCard, out int pdwActiveProtocol);
  [DllImport("winscard.dll", CharSet=CharSet.Unicode)]
  public static extern int SCardStatus(IntPtr hCard, byte[] szReaderName, ref int pcchReaderLen, out int pdwState, out int pdwProtocol, byte[] pbAtr, ref int pcbAtrLen);
  [DllImport("winscard.dll")]
  public static extern int SCardDisconnect(IntPtr hCard, int dwDisposition);
  [DllImport("winscard.dll")]
  public static extern int SCardReleaseContext(IntPtr hContext);
  [DllImport("winscard.dll")]
  public static extern int SCardTransmit(IntPtr hCard, ref SCARD_IO_REQUEST pioSendPci, byte[] pbSendBuffer, int cbSendLength, IntPtr pioRecvPci, byte[] pbRecvBuffer, ref int pcbRecvLength);
  [StructLayout(LayoutKind.Sequential)]
  public struct SCARD_IO_REQUEST {
    public int dwProtocol;
    public int cbPciLength;
  }
}
"@

$script:cacheUid = ""
$script:cacheObj = $null

function Emitir($obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 6
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

function Hex-Bytes($bytes, $desde, $hasta) {
  if ($hasta -lt $desde) { return "" }
  ($bytes[$desde..$hasta] | ForEach-Object { $_.ToString("X2") }) -join ""
}

function Hex-Espacios($bytes, $desde, $hasta) {
  if ($hasta -lt $desde) { return "" }
  ($bytes[$desde..$hasta] | ForEach-Object { $_.ToString("X2") }) -join " "
}

function Texto-Legible($bytes, $desde, $hasta) {
  $run = ""
  $hallados = @()
  for ($i = $desde; $i -le $hasta; $i++) {
    $b = [int]$bytes[$i]
    if ($b -ge 32 -and $b -le 126) {
      $run += [char]$b
    } else {
      if ($run.Length -ge 3) { $hallados += $run.Trim() }
      $run = ""
    }
  }
  if ($run.Length -ge 3) { $hallados += $run.Trim() }
  return @($hallados | Where-Object { $_ })
}

function Transmitir($card, $proto, $send) {
  $pci = New-Object ScardPuente+SCARD_IO_REQUEST
  $pci.dwProtocol = $proto
  $pci.cbPciLength = 8
  $recv = New-Object byte[] 260
  $n = $recv.Length
  $rc = [ScardPuente]::SCardTransmit($card, [ref]$pci, [byte[]]$send, $send.Length, [IntPtr]::Zero, $recv, [ref]$n)
  return @{ rc = $rc; n = $n; b = $recv }
}

function Tipo-PorSak($sak) {
  switch ($sak) {
    "08" { return "MIFARE Classic 1K" }
    "18" { return "MIFARE Classic 4K" }
    "09" { return "MIFARE Mini" }
    "00" { return "MIFARE Ultralight" }
    "20" { return "ISO 14443-4" }
    default { return "ISO 14443-A" }
  }
}

function Leer-MemoriaClassic($card, $proto, $sectores) {
  $claves = @(
    [byte[]](0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5),
    [byte[]](0xB0, 0xB1, 0xB2, 0xB3, 0xB4, 0xB5),
    [byte[]](0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF),
    [byte[]](0xD3, 0xF7, 0xD3, 0xF7, 0xD3, 0xF7),
    [byte[]](0x00, 0x00, 0x00, 0x00, 0x00, 0x00)
  )
  $bloques = @()
  $textos = @()
  for ($sec = 0; $sec -lt $sectores; $sec++) {
    $base = $sec * 4
    if ($sec -ge 32) { $base = 128 + (($sec - 32) * 16) }
    $abrio = $false
    foreach ($clave in $claves) {
      [void](Transmitir $card $proto (@(0xFF, 0x82, 0x00, 0x00, 0x06) + $clave))
      foreach ($tipo in @(0x60, 0x61)) {
        $auth = Transmitir $card $proto @(0xFF, 0x86, 0x00, 0x00, 0x05, 0x01, 0x00, $base, $tipo, 0x00)
        if ($auth.rc -ne 0 -or $auth.n -lt 2) { continue }
        if ($auth.b[$auth.n - 2] -ne 0x90 -or $auth.b[$auth.n - 1] -ne 0x00) { continue }
        $abrio = $true
        $cuantos = 3
        if ($sec -ge 32) { $cuantos = 15 }
        for ($i = 0; $i -lt $cuantos; $i++) {
          $bl = $base + $i
          $rd = Transmitir $card $proto @(0xFF, 0xB0, 0x00, $bl, 0x10)
          if ($rd.rc -ne 0 -or $rd.n -lt 18) { continue }
          if ($rd.b[$rd.n - 2] -ne 0x90) { continue }
          $datos = $rd.b[0..15]
          $hay = $false
          foreach ($byte in $datos) { if ($byte -ne 0) { $hay = $true; break } }
          if (-not $hay) { continue }
          $txts = @(Texto-Legible $datos 0 15)
          $texto = ($txts -join " ").Trim()
          if ($texto) { $textos += $txts }
          $bloques += @{
            bloque = $bl
            hex    = (Hex-Espacios $datos 0 15)
            texto  = $texto
          }
        }
        break
      }
      if ($abrio) { break }
    }
  }
  return @{ bloques = $bloques; textos = @($textos | Select-Object -Unique) }
}

function Leer-Tarjeta {
  $ctx = [IntPtr]::Zero
  $rc = [ScardPuente]::SCardEstablishContext(2, [IntPtr]::Zero, [IntPtr]::Zero, [ref]$ctx)
  if ($rc -ne 0) { return @{ ok = $true; lector = $false; uid = "" } }
  try {
    $len = 0
    $rcList = [ScardPuente]::SCardListReaders($ctx, $null, $null, [ref]$len)
    if ($rcList -ne 0 -or $len -le 2) { return @{ ok = $true; lector = $false; uid = "" } }
    $buf = New-Object char[] $len
    [void][ScardPuente]::SCardListReaders($ctx, $null, $buf, [ref]$len)
    $nombres = @(((-join $buf).Split([char]0) | Where-Object { $_ -and $_.Trim() -ne "" }))
    if ($nombres.Count -lt 1) { return @{ ok = $true; lector = $false; uid = "" } }
    $lector = [string]$nombres[0]
    $card = [IntPtr]::Zero
    $proto = 0
    $rcCon = [ScardPuente]::SCardConnect($ctx, $lector, 2, 3, [ref]$card, [ref]$proto)
    if ($rcCon -ne 0) {
      $script:cacheUid = ""
      $script:cacheObj = $null
      return @{ ok = $true; lector = $true; uid = "" }
    }
    try {
      $uidTx = Transmitir $card $proto @(0xFF, 0xCA, 0x00, 0x00, 0x00)
      if ($uidTx.rc -ne 0 -or $uidTx.n -lt 4) { return @{ ok = $true; lector = $true; uid = "" } }
      if ($uidTx.b[$uidTx.n - 2] -ne 0x90 -or $uidTx.b[$uidTx.n - 1] -ne 0x00) { return @{ ok = $true; lector = $true; uid = "" } }
      $uid = Hex-Bytes $uidTx.b 0 ($uidTx.n - 3)
      if ($uid -and $uid -eq $script:cacheUid -and $script:cacheObj) { return $script:cacheObj }

      $parcial = @{ ok = $true; lector = $true; uid = $uid; lectorNombre = $lector }
      Emitir $parcial

      $atr = ""
      $nb = New-Object byte[] 100
      $nl = 100
      $st = 0
      $pr = 0
      $rawAtr = New-Object byte[] 40
      $al = 36
      $rs = [ScardPuente]::SCardStatus($card, $nb, [ref]$nl, [ref]$st, [ref]$pr, $rawAtr, [ref]$al)
      if ($rs -eq 0 -and $al -gt 0) { $atr = Hex-Bytes $rawAtr 0 ($al - 1) }

      $atqa = ""
      $sak = ""
      $lista = Transmitir $card $proto @(0xFF, 0x00, 0x00, 0x00, 0x04, 0xD4, 0x4A, 0x01, 0x00)
      if ($lista.rc -eq 0 -and $lista.n -ge 10 -and $lista.b[0] -eq 0xD5 -and $lista.b[1] -eq 0x4B) {
        $atqa = Hex-Espacios $lista.b 4 5
        $sak = $lista.b[6].ToString("X2")
      }
      $tipo = Tipo-PorSak $sak
      $sectores = 16
      if ($sak -eq "18") { $sectores = 40 }
      $mem = Leer-MemoriaClassic $card $proto $sectores
      $bcc = ""
      $fabricante = ""
      foreach ($bl in $mem.bloques) {
        if ([int]$bl.bloque -eq 0) {
          $partes = [string]$bl.hex -split " "
          if ($partes.Count -ge 16) {
            $bcc = $partes[4]
            $fabricante = ($partes[8..15] -join "")
          }
        }
      }
      $codigo = (@($mem.textos) -join " · ").Trim()
      $obj = @{
        ok            = $true
        lector        = $true
        uid           = $uid
        tipo          = $tipo
        atqa          = $atqa
        sak           = $sak
        atr           = $atr
        bcc           = $bcc
        fabricante    = $fabricante
        codigo        = $codigo
        lectorNombre  = $lector
        bloques       = @($mem.bloques)
      }
      $script:cacheUid = $uid
      $script:cacheObj = $obj
      return $obj
    } finally {
      [void][ScardPuente]::SCardDisconnect($card, 0)
    }
  } finally {
    [void][ScardPuente]::SCardReleaseContext($ctx)
  }
}

function Bloques-Datos {
  $lista = @()
  for ($s = 0; $s -lt 16; $s++) {
    $base = $s * 4
    $ini = 0
    if ($s -eq 0) { $ini = 1 }
    for ($i = $ini; $i -lt 3; $i++) { $lista += ($base + $i) }
  }
  return $lista
}

function Byte-Bcd([int]$n) {
  $n = [Math]::Abs($n) % 100
  return [byte]((([int]($n / 10)) -shl 4) -bor ($n % 10))
}

function Texto-Campo($obj, [string]$nombre) {
  if (-not $obj) { return "" }
  $prop = $obj.PSObject.Properties[$nombre]
  if (-not $prop) { return "" }
  return ([string]$prop.Value).Replace("|", " ").Replace("`r", " ").Replace("`n", " ").Trim()
}

function Abrir-TarjetaEscritura {
  $ctx = [IntPtr]::Zero
  $rc = [ScardPuente]::SCardEstablishContext(2, [IntPtr]::Zero, [IntPtr]::Zero, [ref]$ctx)
  if ($rc -ne 0) { throw "No se pudo abrir el lector." }
  $len = 0
  $rcList = [ScardPuente]::SCardListReaders($ctx, $null, $null, [ref]$len)
  if ($rcList -ne 0 -or $len -le 2) {
    [void][ScardPuente]::SCardReleaseContext($ctx)
    throw "No hay lector conectado."
  }
  $buf = New-Object char[] $len
  [void][ScardPuente]::SCardListReaders($ctx, $null, $buf, [ref]$len)
  $nombres = @(((-join $buf).Split([char]0) | Where-Object { $_ -and $_.Trim() -ne "" }))
  if ($nombres.Count -lt 1) {
    [void][ScardPuente]::SCardReleaseContext($ctx)
    throw "No hay lector conectado."
  }
  $card = [IntPtr]::Zero
  $proto = 0
  $rcCon = [ScardPuente]::SCardConnect($ctx, [string]$nombres[0], 2, 3, [ref]$card, [ref]$proto)
  if ($rcCon -ne 0) {
    [void][ScardPuente]::SCardReleaseContext($ctx)
    throw "Acerca la tarjeta al lector."
  }
  return @{ ctx = $ctx; card = $card; proto = $proto }
}

function Cerrar-TarjetaEscritura($sesion) {
  if (-not $sesion) { return }
  try { [void][ScardPuente]::SCardDisconnect($sesion.card, 0) } catch {}
  try { [void][ScardPuente]::SCardReleaseContext($sesion.ctx) } catch {}
}

function Claves-Escritura {
  @(
    @{ id = "FF-A"; k = [byte[]](0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF); t = [byte]0x60 },
    @{ id = "FF-B"; k = [byte[]](0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF); t = [byte]0x61 },
    @{ id = "MAD-A"; k = [byte[]](0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5); t = [byte]0x60 },
    @{ id = "MAD-B"; k = [byte[]](0xB0, 0xB1, 0xB2, 0xB3, 0xB4, 0xB5); t = [byte]0x61 },
    @{ id = "DIR-A"; k = [byte[]](0xD3, 0xF7, 0xD3, 0xF7, 0xD3, 0xF7); t = [byte]0x60 },
    @{ id = "DIR-B"; k = [byte[]](0xD3, 0xF7, 0xD3, 0xF7, 0xD3, 0xF7); t = [byte]0x61 },
    @{ id = "CERO-A"; k = [byte[]](0x00, 0x00, 0x00, 0x00, 0x00, 0x00); t = [byte]0x60 },
    @{ id = "CERO-B"; k = [byte[]](0x00, 0x00, 0x00, 0x00, 0x00, 0x00); t = [byte]0x61 }
  )
}

function Reabrir-Tarjeta($sesion) {
  if (-not $sesion) { return }
  try { [void][ScardPuente]::SCardDisconnect($sesion.card, 1) } catch {}
  try { [void][ScardPuente]::SCardReleaseContext($sesion.ctx) } catch {}
  Start-Sleep -Milliseconds 250
  $nueva = Abrir-TarjetaEscritura
  $sesion.ctx = $nueva.ctx
  $sesion.card = $nueva.card
  $sesion.proto = $nueva.proto
}

function Respuesta-Ok($r) {
  return ($r.rc -eq 0 -and $r.n -ge 2 -and $r.b[$r.n - 2] -eq 0x90 -and $r.b[$r.n - 1] -eq 0x00)
}

function Escribir-ConClave($sesion, [int]$bl, $datos, $clave) {
  $carga = Transmitir $sesion.card $sesion.proto (@([byte]0xFF, 0x82, 0x00, 0x00, 0x06) + $clave.k)
  if ($carga.rc -ne 0) { return "sesion" }
  $auth = Transmitir $sesion.card $sesion.proto @([byte]0xFF, 0x86, 0x00, 0x00, 0x05, 0x01, 0x00, [byte]$bl, $clave.t, 0x00)
  if ($auth.rc -ne 0) { return "sesion" }
  if (-not (Respuesta-Ok $auth)) { return "no" }
  $apdu = @([byte]0xFF, 0xD6, 0x00, [byte]$bl, 0x10) + @($datos)
  $r = Transmitir $sesion.card $sesion.proto $apdu
  if ($r.rc -ne 0) { return "sesion" }
  if (Respuesta-Ok $r) { return "ok" }
  return "bloqueado"
}

function Intentar-EscribirBloque($sesion, [int]$bl, $datos, [bool]$explorar) {
  if ($bl -le 0 -or (($bl % 4) -eq 3)) { return $false }
  $lista = @()
  if ($script:claveEscritura) { $lista += $script:claveEscritura }
  if ($explorar -or -not $script:claveEscritura) { $lista += @(Claves-Escritura) }
  $vistos = @{}
  foreach ($c in $lista) {
    if (-not $c -or $vistos.ContainsKey($c.id)) { continue }
    $vistos[$c.id] = $true
    $r = Escribir-ConClave $sesion $bl $datos $c
    if ($r -ne "ok" -and $r -ne "bloqueado") {
      Reabrir-Tarjeta $sesion
      $r = Escribir-ConClave $sesion $bl $datos $c
    }
    if ($r -eq "ok") {
      $script:claveEscritura = $c
      return $true
    }
    Reabrir-Tarjeta $sesion
  }
  return $false
}

function Escribir-Mapa($sesion, $mapa) {
  $script:bloquesOmitidos = @()
  $script:claveEscritura = $null
  $alguno = $false
  $explorar = $true
  for ($s = 0; $s -lt 16; $s++) {
    $base = $s * 4
    for ($i = 0; $i -lt 3; $i++) {
      $bl = $base + $i
      if ($bl -eq 0) { continue }
      $clave = [string]$bl
      if (-not $mapa.ContainsKey($clave)) { continue }
      if (Intentar-EscribirBloque $sesion $bl $mapa[$clave] $explorar) {
        $alguno = $true
        $explorar = $false
        continue
      }
      $script:bloquesOmitidos += $bl
    }
  }
  if (-not $alguno) { throw "No se pudo escribir la tarjeta." }
}

function Guardar-TextoTarjeta($sesion, [string]$texto) {
  $script:bloquesOmitidos = @()
  $script:claveEscritura = $null
  $explorar = $true
  if (Intentar-EscribirBloque $sesion 1 (Cabecera-Hoy) $explorar) {
    $explorar = $false
  } else {
    $script:bloquesOmitidos += 1
  }
  $bytes = [Text.Encoding]::UTF8.GetBytes($texto)
  $cursor = 0
  foreach ($bl in @((Bloques-Datos) | Where-Object { $_ -ge 2 })) {
    $trozo = New-Object byte[] 16
    $restan = $bytes.Length - $cursor
    if ($restan -gt 0) {
      $n = [Math]::Min(16, $restan)
      [Array]::Copy($bytes, $cursor, $trozo, 0, $n)
    }
    if (-not (Intentar-EscribirBloque $sesion ([int]$bl) $trozo $explorar)) {
      $script:bloquesOmitidos += [int]$bl
      continue
    }
    $explorar = $false
    if ($restan -gt 0) { $cursor += [Math]::Min(16, $restan) }
  }
  if ($cursor -lt $bytes.Length) {
    $escritos = [int]($cursor / 16)
    throw "No se pudo guardar la ficha. La tarjeta solo aceptó $escritos bloques de datos."
  }
}

function Mapa-Ceros {
  return Mapa-Relleno 0x00
}

function Mapa-Relleno([byte]$valor) {
  $mapa = @{}
  foreach ($bl in (Bloques-Datos)) {
    $bloque = New-Object byte[] 16
    for ($i = 0; $i -lt 16; $i++) { $bloque[$i] = $valor }
    $mapa[[string]$bl] = $bloque
  }
  return $mapa
}

function Limpiar-TarjetaProfundo($sesion) {
  foreach ($valor in @([byte]0xFF, [byte]0x00, [byte]0xFF, [byte]0x00)) {
    Escribir-Mapa $sesion (Mapa-Relleno $valor)
  }
}

function Cabecera-Hoy {
  $hoy = Get-Date
  $b = New-Object byte[] 16
  $b[0] = 0x00
  $b[1] = 0x04
  $b[2] = Byte-Bcd $hoy.Day
  $b[3] = Byte-Bcd $hoy.Month
  $b[4] = Byte-Bcd ($hoy.Year % 100)
  $b[5] = 0x0A
  $b[6] = 0x00
  $b[7] = 0x2A
  $b[8] = 0xF9
  $b[9] = 0x00
  $b[10] = Byte-Bcd $hoy.Month
  $b[11] = Byte-Bcd ($hoy.Year % 100)
  $b[12] = 0x00
  $b[13] = 0x01
  return $b
}

function Texto-Operario($campos) {
  $nombre = Texto-Campo $campos "nombre"
  $apellido = Texto-Campo $campos "apellido"
  $cedula = Texto-Campo $campos "cedula"
  $email = Texto-Campo $campos "email"
  $telefono = Texto-Campo $campos "telefono"
  $licencia = Texto-Campo $campos "licencia"
  $direccion = Texto-Campo $campos "direccion"
  $ciudad = Texto-Campo $campos "ciudad"
  $rol = Texto-Campo $campos "rol"
  $estado = Texto-Campo $campos "estado"
  if (-not $estado) { $estado = "activo" }
  $docOp = Texto-Campo $campos "documentoOperador"
  $clave = Texto-Campo $campos "contraseña"
  if (-not $clave) { $clave = Texto-Campo $campos "contrasena" }
  $usuario = ("$nombre $apellido").Trim()
  $fecha = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  $empresa = Texto-Campo $campos "empresa"
  if (-not $empresa) { $empresa = "REPDIMAR" }
  $sede = Texto-Campo $campos "sede"
  $turno = Texto-Campo $campos "turno"
  return "USER_LOGIN:${usuario}:${clave}=`n:${rol}`n:${fecha}:DOID=${docOp}:REPDIMAR|ADDITIONAL:nombre=${nombre}|apellido=${apellido}|cedula=${cedula}|documento=${cedula}|email=${email}|telefono=${telefono}|empresa=${empresa}|licencia=${licencia}|direccion=${direccion}|ciudad=${ciudad}|sede=${sede}|turno=${turno}|rol=${rol}|estado=${estado}|contraseña=${clave}|documentoOperador=${docOp}"
}

function Mapa-ConTexto([string]$texto) {
  $mapa = Mapa-Ceros
  $mapa["1"] = Cabecera-Hoy
  $bytes = [Text.Encoding]::UTF8.GetBytes($texto)
  $destinos = @((Bloques-Datos) | Where-Object { $_ -ge 2 })
  $capacidad = $destinos.Count * 16
  if ($bytes.Length -gt $capacidad) {
    throw "Los datos no caben en la tarjeta."
  }
  for ($i = 0; $i -lt $destinos.Count; $i++) {
    $trozo = New-Object byte[] 16
    $desde = $i * 16
    if ($desde -lt $bytes.Length) {
      $n = [Math]::Min(16, $bytes.Length - $desde)
      [Array]::Copy($bytes, $desde, $trozo, 0, $n)
    }
    $mapa[[string]$destinos[$i]] = $trozo
  }
  return $mapa
}

function Ejecutar-Accion($cmd) {
  $id = [string]$cmd.id
  $accion = [string]$cmd.accion
  $sesion = $null
  try {
    $sesion = Abrir-TarjetaEscritura
    if ($accion -eq "formatear") {
      Limpiar-TarjetaProfundo $sesion
      $mensaje = "Tarjeta limpia. Se barrieron todos los bloques de datos."
      $omitidosLimpieza = @($script:bloquesOmitidos | Select-Object -Unique)
      if ($omitidosLimpieza.Count -gt 0) {
        $listaLimpieza = ($omitidosLimpieza | Sort-Object) -join ", "
        $mensaje = "Tarjeta limpia. Los bloques $listaLimpieza no admiten escritura y se dejaron como estaban."
      }
    } elseif ($accion -eq "guardar") {
      $texto = Texto-Operario $cmd.campos
      Guardar-TextoTarjeta $sesion $texto
      $mensaje = "Tarjeta guardada."
      $omitidos = @($script:bloquesOmitidos | Select-Object -Unique)
      if ($omitidos.Count -gt 0) {
        $lista = ($omitidos | Sort-Object) -join ", "
        $mensaje = "Tarjeta guardada. Los bloques $lista no se pudieron reescribir; la ficha quedó en los bloques libres."
      }
    } else {
      throw "Acción no reconocida."
    }
    $script:cacheUid = ""
    $script:cacheObj = $null
    return @{ ok = $true; cmdId = $id; accion = $accion; mensaje = $mensaje; lector = $true }
  } finally {
    Cerrar-TarjetaEscritura $sesion
  }
}

$script:rutaCmd = Join-Path $env:TEMP "repdimar-nfc-cmd.json"

while ($true) {
  try {
    if (Test-Path $script:rutaCmd) {
      $rawCmd = ""
      try {
        $rawCmd = [System.IO.File]::ReadAllText($script:rutaCmd, (New-Object System.Text.UTF8Encoding $false))
        if ($rawCmd.Length -gt 0 -and [int]$rawCmd[0] -eq 0xFEFF) { $rawCmd = $rawCmd.Substring(1) }
      } catch { $rawCmd = "" }
      Remove-Item $script:rutaCmd -Force -ErrorAction SilentlyContinue
      if ($rawCmd) {
        $cmd = $rawCmd | ConvertFrom-Json
        try {
          Emitir (Ejecutar-Accion $cmd)
        } catch {
          Emitir @{ ok = $false; cmdId = [string]$cmd.id; accion = [string]$cmd.accion; mensaje = $_.Exception.Message; lector = $true }
        }
        continue
      }
    }
    Emitir (Leer-Tarjeta)
  } catch {
    Emitir @{ ok = $true; lector = $false; uid = "" }
  }
  Start-Sleep -Milliseconds 500
}
