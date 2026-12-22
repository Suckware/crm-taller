; Ajustes del instalador de Windows (los incluye la plantilla NSIS de Tauri).
; Archivo en UTF-8 con BOM para que salgan bien las tildes.

; Texto de la barra de título del asistente, como en cualquier instalador de Windows.
Caption "Instalación de Gestión de Taller"
UninstallCaption "Desinstalación de Gestión de Taller"

; Antes de instalar: si sigue instalada la versión antigua con el nombre
; "SMS Taller", se desinstala sola para que no queden dos carpetas ni dos
; accesos directos. No borra datos del taller (están en la nube).
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R9 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SMS Taller" "UninstallString"
  StrCmp $R9 "" sms_taller_hecho 0
    DetailPrint "Quitando la versión antigua (SMS Taller)..."
    ExecWait '$R9 /S'
    Sleep 2000
  sms_taller_hecho:
!macroend
