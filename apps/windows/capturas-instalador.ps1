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
  # Imprimir: Ctrl+P abre la misma vista previa que el botón "Imprimir" (window.print).
  Pulsar $app '^p'; Start-Sleep -Seconds 6; Capturar $app '6b-imprimir'
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep -Seconds 2
}
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen(0, 0, 0, 0, $bmp.Size)
$bmp.Save('capturas/7-escritorio.png', [System.Drawing.Imaging.ImageFormat]::Png)
Start-Sleep -Seconds 5
$lista = @()
$lista += Get-ChildItem "$env:LOCALAPPDATA" -Directory | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { "Carpeta: $($_.FullName)" }
$lista += Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { "Menu Inicio: $($_.FullName)" }
$lista += Get-ChildItem "$env:USERPROFILE\Desktop" | Where-Object { $_.Name -like '*Taller*' } | ForEach-Object { "Escritorio: $($_.FullName)" }
$lista += Get-ChildItem "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall" | Where-Object { $_.PSChildName -like '*Taller*' } | ForEach-Object { "Programa instalado: $($_.PSChildName)" }
$lista | ForEach-Object { Write-Host $_ }
$lista | Set-Content -Encoding utf8 capturas/instalado.txt
