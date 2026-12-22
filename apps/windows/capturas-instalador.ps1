# Solo para GitHub Actions: abre el instalador, va pulsando "Siguiente" y guarda
# una captura de cada pantalla en ./capturas, para revisarlas sin un PC con Windows.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Ventana {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[Ventana]::SetProcessDPIAware() | Out-Null
New-Item -ItemType Directory -Force capturas | Out-Null

function Capturar($proc, $nombre) {
  $proc.Refresh()
  $h = $proc.MainWindowHandle
  $r = New-Object Ventana+RECT
  if ($h -eq [IntPtr]::Zero -or -not [Ventana]::GetWindowRect($h, [ref]$r)) {
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $r.L = $b.Left; $r.T = $b.Top; $r.R = $b.Right; $r.B = $b.Bottom
  }
  $w = $r.R - $r.L; $alto = $r.B - $r.T
  $bmp = New-Object System.Drawing.Bitmap $w, $alto
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
  $bmp.Save("capturas/$nombre.png", [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Host "Captura: $nombre ($w x $alto)"
}

function Pulsar($proc, $tecla) {
  $proc.Refresh()
  [Ventana]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
  Start-Sleep -Milliseconds 400
  [System.Windows.Forms.SendKeys]::SendWait($tecla)
}

# Si hay una versión anterior descargada, se instala primero (en silencio) para
# comprobar que la nueva la quita.
$anterior = Get-ChildItem anterior/*.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if ($anterior) {
  Start-Process -FilePath $anterior.FullName -ArgumentList '/S' -Wait
  Start-Sleep -Seconds 3
  Get-ChildItem "$env:LOCALAPPDATA" -Directory | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { Write-Host "Antes: $($_.FullName)" }
}
$exe = Get-ChildItem salida/*.exe | Select-Object -First 1
$p = Start-Process -FilePath $exe.FullName -PassThru
Start-Sleep -Seconds 6
Capturar $p '1-bienvenida'
Pulsar $p '{ENTER}'; Start-Sleep -Seconds 2
Capturar $p '2-carpeta'
Pulsar $p '{ENTER}'; Start-Sleep -Seconds 2
Capturar $p '3-paso'
# Si esta pantalla era la del menú Inicio, sigue; si ya instaló, es la final.
Pulsar $p '{ENTER}'; Start-Sleep -Seconds 15
Capturar $p '4-paso'
Pulsar $p '{ENTER}'; Start-Sleep -Seconds 8
Capturar $p '5-paso'
if (-not $p.HasExited) { Pulsar $p '{ENTER}'; Start-Sleep -Seconds 8 }
# La app recién instalada (se abre sola al terminar).
$app = Get-Process | Where-Object { $_.MainWindowTitle -like '*Taller*' } | Select-Object -First 1
if ($app) {
  Start-Sleep -Seconds 8; Capturar $app '6-app-abierta'
  # Imprimir: la hoja se abre en una ventana propia «Imprimir» con la vista previa.
  # Para la prueba se vuelve a abrir la app con el puerto de depuración del WebView2
  # (solo aquí: el instalador abre la app sin él, a través del Explorador).
  $exeImp = (Get-ChildItem "$env:LOCALAPPDATA" -Recurse -Filter *.exe -ErrorAction SilentlyContinue | Where-Object { $_.DirectoryName -like '*Gesti*Taller*' -and $_.Name -ne 'uninstall.exe' } | Select-Object -First 1).FullName
  Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2
  # El WebView2 de la sesión anterior debe cerrarse del todo para que lea el puerto.
  Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 3
  $pol = 'HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
  New-Item -Path $pol -Force | Out-Null
  New-ItemProperty -Path $pol -Name (Split-Path $exeImp -Leaf) -Value '--remote-debugging-port=9222' -PropertyType String -Force | Out-Null
  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
  $app = Start-Process -FilePath $exeImp -PassThru
  Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
  Write-Host "App para la prueba: $exeImp"
  Start-Sleep -Seconds 12
  $pw = Join-Path $env:RUNNER_TEMP 'pw'
  New-Item -ItemType Directory -Force $pw | Out-Null
  npm install --prefix $pw --no-save --silent playwright-core 2>&1 | Out-Null
  $env:PW_CORE = Join-Path $pw 'node_modules/playwright-core'
  $salidaImp = node ./prueba-imprimir.cjs 2>&1
  $salidaImp | ForEach-Object { Write-Host $_ }
  Start-Sleep -Seconds 6
  $titulos = Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" }
  $titulos | ForEach-Object { Write-Host "Ventana: $_" }
  $b0 = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp0 = New-Object System.Drawing.Bitmap $b0.Width, $b0.Height
  [System.Drawing.Graphics]::FromImage($bmp0).CopyFromScreen(0, 0, 0, 0, $bmp0.Size)
  $bmp0.Save('capturas/6b-imprimir-ventana-propia.png', [System.Drawing.Imaging.ImageFormat]::Png)
  # Cancelar la vista previa: se cierra solo la ventana de imprimir.
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep -Seconds 4
  $bmp1 = New-Object System.Drawing.Bitmap $b0.Width, $b0.Height
  [System.Drawing.Graphics]::FromImage($bmp1).CopyFromScreen(0, 0, 0, 0, $bmp1.Size)
  $bmp1.Save('capturas/6c-tras-cerrar-imprimir.png', [System.Drawing.Imaging.ImageFormat]::Png)
  $app.Refresh()
  $sigue = if ($app.HasExited) { 'NO: el programa se ha cerrado' } else { 'SI' }
  Write-Host "Programa abierto tras cerrar Imprimir: $sigue"
  @('Prueba de imprimir:') + $salidaImp + $titulos + "Programa abierto tras cerrar Imprimir: $sigue" | Set-Content -Encoding utf8 capturas/imprimir.txt
}
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen(0, 0, 0, 0, $bmp.Size)
$bmp.Save('capturas/7-escritorio.png', [System.Drawing.Imaging.ImageFormat]::Png)
Start-Sleep -Seconds 5
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
function Escritorio($nombre) {
  (New-Object -ComObject Shell.Application).MinimizeAll(); Start-Sleep -Seconds 3
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen(0, 0, 0, 0, $bmp.Size)
  $bmp.Save("capturas/$nombre.png", [System.Drawing.Imaging.ImageFormat]::Png)
}
Escritorio '8-icono-executa'
# Prueba del cambio de icono: el mismo script que lleva la app (main.rs, SCRIPT_ICONO).
$rs = Get-Content src-tauri/src/main.rs -Raw -Encoding utf8
$script = [regex]::Match($rs, 'const SCRIPT_ICONO: &str = r#"(?s)(.*?)"#;').Groups[1].Value
$exeApp = (Get-ChildItem "$env:LOCALAPPDATA" -Recurse -Filter *.exe -ErrorAction SilentlyContinue | Where-Object { $_.DirectoryName -like '*Gesti*Taller*' -and $_.Name -ne 'uninstall.exe' } | Select-Object -First 1).FullName
Write-Host "Ejecutable de la app: $exeApp"
$probar = {
  param($modo)
  $s = $script.Replace('@EXE@', $exeApp.Replace("'", "''")).Replace('@CARPETA@', "$env:LOCALAPPDATA\app.sergiomotosport.taller\iconos").Replace('@MODO@', $modo).Replace('@LOGO@', 'https://suckware.github.io/crm-taller/logo.png')
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($s))
  $p2 = Start-Process powershell.exe -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',$enc -Wait -PassThru -WindowStyle Hidden
  Write-Host "Cambio de icono ($modo): código $($p2.ExitCode)"
  "Cambio de icono ($modo): codigo $($p2.ExitCode)"
}
$res = @()
$res += & $probar 'taller'; Start-Sleep -Seconds 4; Escritorio '9-icono-taller'
$res += & $probar 'executa'; Start-Sleep -Seconds 4; Escritorio '10-icono-executa-otra-vez'
$lista = @() + $res
$lista += Get-ChildItem "$env:LOCALAPPDATA" -Directory | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { "Carpeta: $($_.FullName)" }
$lista += Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { "Menu Inicio: $($_.FullName)" }
$lista += Get-ChildItem "$env:USERPROFILE\Desktop" | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { "Escritorio: $($_.FullName)" }
$lista += Get-ChildItem "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" | Where-Object { $_.PSChildName -like '*Taller*' } | ForEach-Object { "Programa instalado: $($_.PSChildName)" }
$lista | ForEach-Object { Write-Host $_ }
$lista | Set-Content -Encoding utf8 capturas/instalado.txt
