; Ajustes del instalador de Windows (los incluye la plantilla NSIS de Tauri).
; Archivo en UTF-8 con BOM para que salgan bien las tildes.

; Texto de la barra de título del asistente, como en cualquier instalador de Windows.
Caption "Instalación de Gestión de Taller"
UninstallCaption "Desinstalación de Gestión de Taller"

; Antes de instalar: si siguen instaladas las versiones antiguas con otro nombre
; ("SMS Taller" o "Gestion Taller"), se desinstalan solas para que no queden dos
; carpetas ni dos accesos directos. No borra datos del taller (están en la nube).
!macro QUITAR_VERSION_ANTIGUA NOMBRE ETIQUETA
  ReadRegStr $R9 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NOMBRE}" "UninstallString"
  StrCmp $R9 "" ${ETIQUETA} 0
    DetailPrint "Quitando la versión antigua (${NOMBRE})..."
    ExecWait '$R9 /S'
    Sleep 2000
  ${ETIQUETA}:
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro QUITAR_VERSION_ANTIGUA "SMS Taller" antigua_sms_hecho
  !insertmacro QUITAR_VERSION_ANTIGUA "Gestion Taller" antigua_gestion_hecho
!macroend
