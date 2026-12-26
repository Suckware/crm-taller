# Prueba automática de los avisos de actualización (GitHub Actions, Windows).
# Abre la app de verdad (compilada con --features prueba, que carga la página de
# prueba local en vez del programa) y comprueba lo que se ve en pantalla:
#   aldia → «Actualizada a la versión…» y, al pulsar el botón, «Todo al día».
#   nueva → la app se hace pasar por la 0.0.1: al pulsar, la versión nueva publicada,
#           «Descargando…» y «Actualización … lista».
# La app se cierra a la fuerza al terminar: así no se instala nada.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
New-Item -ItemType Directory -Force capturas-prueba | Out-Null
$exe = (Resolve-Path 'src-tauri/target/release/sms-taller.exe').Path
$fallos = 0

function Captura($nombre) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
  $bmp.Save("capturas-prueba/$nombre.png", [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

foreach ($escenario in 'control', 'aldia', 'nueva') {
  $resultado = "prueba/resultado-$escenario.json"
  Remove-Item $resultado -ErrorAction SilentlyContinue
  $srv = Start-Process node -ArgumentList 'prueba/servidor.mjs', $escenario -PassThru -NoNewWindow
  Start-Sleep -Seconds 2
  if ($escenario -eq 'nueva') { $env:SMS_PRUEBA_DESDE = '0.0.1' } else { Remove-Item Env:SMS_PRUEBA_DESDE -ErrorAction SilentlyContinue }
  $app = Start-Process -FilePath $exe -PassThru
  $t = 0
  while (-not (Test-Path $resultado) -and $t -lt 180) { Start-Sleep -Seconds 2; $t += 2 }
  Start-Sleep -Seconds 1
  Captura $escenario
  Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
  Get-Process sms-taller -ErrorAction SilentlyContinue | Stop-Process -Force
  Stop-Process -Id $srv.Id -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
  if (-not (Test-Path $resultado)) {
    Write-Host "::error title=Prueba $escenario::La página de prueba no mandó resultado en 3 minutos"
    $fallos++
    continue
  }
  $r = Get-Content $resultado -Raw | ConvertFrom-Json
  Write-Host "== $escenario =="
  $r.comprobaciones.PSObject.Properties | ForEach-Object { Write-Host ("  {0}: {1}" -f $_.Name, $_.Value) }
  $r.vistos | ForEach-Object { Write-Host "  visto: $_" }
  if ($r.errores.Count) { $r.errores | ForEach-Object { Write-Host "  error: $_" } }
  if ($r.ok) {
    $todo = ($r.comprobaciones.PSObject.Properties | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ', '
    Write-Host "::notice title=Prueba $escenario::Correcta ($todo)"
  } else {
    $mal = ($r.comprobaciones.PSObject.Properties | Where-Object { -not $_.Value } | ForEach-Object { $_.Name }) -join ', '
    Write-Host "::error title=Prueba $escenario::Falla: $mal $($r.errores -join ' | ')"
    $fallos++
  }
}
exit $fallos
