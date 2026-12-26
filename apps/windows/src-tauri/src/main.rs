// Ventana de escritorio que abre directamente la web del taller.
// No da a la web ningún permiso extra del equipo: es como un navegador
// dedicado, sin barra de direcciones.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(feature = "prueba"))]
const URL_APP: &str = "https://suckware.github.io/crm-taller/";
// Solo para las pruebas automáticas de GitHub (cargo build --features prueba): la app
// abre una página de prueba local en vez del programa. Nunca va en el instalador.
#[cfg(feature = "prueba")]
const URL_APP: &str = "http://127.0.0.1:4321/";
const ORIGEN_APP: &str = "https://suckware.github.io/";

// Solo estos tipos de enlace se mandan al equipo (navegador, correo, teléfono,
// WhatsApp). Cualquier otro (archivos del equipo, programas, protocolos raros)
// se ignora: así un enlace colado en una ficha no puede abrir nada peligroso.
const ESQUEMAS_EXTERNOS: [&str; 6] = ["https", "http", "mailto", "tel", "sms", "whatsapp"];

// Lo que la propia página carga por dentro y no es un enlace: el antibots
// (Cloudflare Turnstile) y los marcos en blanco o internos del navegador.
fn es_de_la_pagina(destino: &tauri::Url) -> bool {
    matches!(destino.scheme(), "about" | "blob" | "data")
        || (destino.scheme() == "https" && destino.host_str() == Some("challenges.cloudflare.com"))
}

// Descargas que hace la propia web (Excel/CSV del registro, fichero SEPA de la
// remesa, plantillas del importador): las genera en el equipo con "blob:" o "data:".
// Cualquier otra descarga se cancela.
fn es_descarga_propia(url: &tauri::Url) -> bool {
    match url.scheme() {
        "data" => true,
        // blob:https://suckware.github.io/… → solo los que crea la web del taller.
        "blob" => url.path().starts_with(ORIGEN_APP),
        _ => false,
    }
}

// Si ya hay un archivo con ese nombre en Descargas, se guarda como "nombre (2).csv"…
// para no pisar uno anterior.
fn nombre_libre(destino: &std::path::Path) -> std::path::PathBuf {
    if !destino.exists() {
        return destino.to_path_buf();
    }
    let carpeta = destino.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    let base = destino.file_stem().and_then(|s| s.to_str()).unwrap_or("descarga");
    let ext = destino.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (2..1000)
        .map(|n| carpeta.join(format!("{base} ({n}){ext}")))
        .find(|p| !p.exists())
        .unwrap_or_else(|| destino.to_path_buf())
}

// Icono del escritorio y del menú Inicio. Al instalar es el de Executa (el de la
// propia app). Desde Configuración › Apariencia se puede poner el logo del taller
// (el mismo que enseña la web) o volver al de Executa. La web lo pide con un enlace
// "gestiontaller://icono/taller" o "gestiontaller://icono/executa": no hay ningún
// otro canal entre la web y el equipo, y no admite parámetros.
const ESQUEMA_PROPIO: &str = "gestiontaller";
// Logo que sube el administrador en Configuración › Logo y colores.
const LOGO_SUBIDO: &str = "https://sxrakoktzmwjmzlmnvts.supabase.co/storage/v1/object/public/marca/logo.png";

const SCRIPT_ICONO: &str = r#"
$ErrorActionPreference = 'Stop'
$exe = '@EXE@'; $carpeta = '@CARPETA@'; $modo = '@MODO@'
if ($modo -eq 'taller') {
  Add-Type -AssemblyName System.Drawing
  # El logo que haya subido el administrador; si no hay, el de serie de la web.
  $wc = New-Object System.Net.WebClient
  try { $datos = $wc.DownloadData('@LOGO_SUBIDO@?v=' + [DateTime]::Now.Ticks) } catch { $datos = $wc.DownloadData('@LOGO@') }
  $origen = [System.Drawing.Image]::FromStream((New-Object IO.MemoryStream(, $datos)))
  $bmp = New-Object System.Drawing.Bitmap 256, 256
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($origen, 0, 0, 256, 256); $g.Dispose()
  $ms = New-Object IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $png = $ms.ToArray()
  New-Item -ItemType Directory -Force $carpeta | Out-Null
  Get-ChildItem -LiteralPath $carpeta -Filter 'taller-*.ico' | Remove-Item -Force -ErrorAction SilentlyContinue
  # Nombre nuevo cada vez: Windows guarda los iconos en caché por ruta.
  $ico = Join-Path $carpeta ('taller-' + [DateTime]::Now.ToString('yyyyMMddHHmmss') + '.ico')
  $w = New-Object IO.BinaryWriter([IO.File]::Create($ico))
  $w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]1)
  $w.Write([Byte]0); $w.Write([Byte]0); $w.Write([Byte]0); $w.Write([Byte]0)
  $w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$png.Length); $w.Write([UInt32]22)
  $w.Write($png); $w.Close()
  $icono = "$ico,0"
} else { $icono = "$exe,0" }
$sh = New-Object -ComObject WScript.Shell
$accesos = @()
$accesos += Get-ChildItem -LiteralPath ([Environment]::GetFolderPath('Desktop')) -Filter *.lnk -ErrorAction SilentlyContinue
$accesos += Get-ChildItem -LiteralPath ([Environment]::GetFolderPath('Programs')) -Filter *.lnk -Recurse -ErrorAction SilentlyContinue
$n = 0
foreach ($a in $accesos) {
  $l = $sh.CreateShortcut($a.FullName)
  if ($l.TargetPath -ieq $exe) { $l.IconLocation = $icono; $l.Save(); $n++ }
}
try { Start-Process ie4uinit.exe -ArgumentList '-show' -WindowStyle Hidden } catch { }
if ($n -eq 0) { exit 3 }
"#;

fn base64(datos: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(datos.len().div_ceil(3) * 4);
    for c in datos.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                s.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                s.push('=');
            }
        }
    }
    s
}

// Cambia el icono y avisa a la web con el evento "sms-icono" (ok: true/false).
fn cambiar_icono(app: tauri::AppHandle, modo: &'static str) {
    use tauri::Manager;
    std::thread::spawn(move || {
        let comillas = |p: &std::path::Path| p.to_string_lossy().replace('\'', "''");
        let exe = std::env::current_exe().map(|p| comillas(&p)).unwrap_or_default();
        let carpeta = app.path().app_local_data_dir().map(|p| comillas(&p.join("iconos"))).unwrap_or_default();
        let script = SCRIPT_ICONO
            .replace("@EXE@", &exe)
            .replace("@CARPETA@", &carpeta)
            .replace("@MODO@", modo)
            .replace("@LOGO_SUBIDO@", LOGO_SUBIDO)
            .replace("@LOGO@", &format!("{URL_APP}logo.png"));
        let utf16: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        let mut orden = std::process::Command::new("powershell.exe");
        orden.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &base64(&utf16)]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            orden.creation_flags(0x0800_0000); // sin ventana de consola
        }
        let ok = orden.status().map(|s| s.success()).unwrap_or(false);
        if let Some(v) = app.get_webview_window("principal") {
            let _ = v.eval(format!(
                "window.dispatchEvent(new CustomEvent('sms-icono', {{ detail: {{ ok: {ok}, modo: '{modo}' }} }}))"
            ));
        }
    });
}

fn abrir_fuera(destino: &tauri::Url) {
    if ESQUEMAS_EXTERNOS.contains(&destino.scheme()) {
        let _ = tauri_plugin_opener::open_url(destino.as_str(), None::<&str>);
    }
}

// ---------------------------------------------------------------------------
// Actualización automática de la propia app de Windows.
// Al abrirse (y luego cada 6 horas) mira en GitHub si hay una versión nueva
// publicada (latest.json de la última "release"). Si la hay, la descarga en segundo
// plano y la instala sola al cerrar la app. Cada paquete va firmado: la app solo
// instala lo que esté firmado con nuestra clave (la pública va en tauri.conf.json).
// La web enseña los avisos: la app le manda el estado con el evento
// "sms-actualizacion", y la web le pide cosas con enlaces sin parámetros:
//   gestiontaller://actualizacion/buscar   → comprobar ahora (botón «Buscar actualizaciones»)
//   gestiontaller://actualizacion/instalar → instalar ya y volver a abrir
//   gestiontaller://actualizacion/estado   → repetir el último aviso (al recargar la página)
// ---------------------------------------------------------------------------
use std::sync::Mutex;
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
struct Actualizacion {
    // Versión nueva ya descargada y comprobada, lista para instalar.
    lista: Option<(Update, Vec<u8>)>,
    descargando: bool,
    // Se pulsó «Actualizar ahora» antes de terminar la descarga.
    instalar_al_terminar: bool,
    // Último aviso enviado a la web (JSON), para repetirlo si se recarga.
    ultimo: String,
}
struct EstadoAct(Mutex<Actualizacion>);

const CADA_CUANTO: std::time::Duration = std::time::Duration::from_secs(6 * 60 * 60);

fn avisar_web(app: &tauri::AppHandle, aviso: serde_json::Value) {
    use tauri::Manager;
    let json = aviso.to_string();
    if let Some(e) = app.try_state::<EstadoAct>() {
        if let Ok(mut a) = e.0.lock() {
            // Los avisos sueltos (al día, error) no se repiten al recargar.
            if matches!(aviso["estado"].as_str(), Some("descargando" | "lista")) {
                a.ultimo = json.clone();
            }
        }
    }
    if let Some(v) = app.get_webview_window("principal") {
        let _ = v.eval(format!("window.dispatchEvent(new CustomEvent('sms-actualizacion', {{ detail: {json} }}))"));
    }
}

fn notas(u: &Update) -> String {
    u.body.clone().unwrap_or_default().chars().take(2000).collect()
}

// Instala la versión descargada. La app se cierra sola al lanzar el instalador.
fn instalar(app: &tauri::AppHandle, volver_a_abrir: bool) {
    use tauri::Manager;
    let lista = app.try_state::<EstadoAct>().and_then(|e| e.0.lock().ok().and_then(|mut a| a.lista.take()));
    if let Some((u, datos)) = lista {
        if volver_a_abrir {
            avisar_web(app, serde_json::json!({ "estado": "instalando", "version": u.version }));
        }
        if u.restart_after_install(volver_a_abrir).install(&datos).is_err() && volver_a_abrir {
            avisar_web(app, serde_json::json!({ "estado": "error", "texto": "No se pudo instalar la actualización" }));
        }
    }
}

#[cfg(not(feature = "prueba"))]
fn comprobador(app: &tauri::AppHandle) -> tauri_plugin_updater::Result<tauri_plugin_updater::Updater> {
    app.updater()
}

// Pruebas automáticas: con SMS_PRUEBA_DESDE=0.0.1 la app se comporta como si fuera esa
// versión, para probar «hay versión nueva» con la última versión publicada de verdad.
#[cfg(feature = "prueba")]
fn comprobador(app: &tauri::AppHandle) -> tauri_plugin_updater::Result<tauri_plugin_updater::Updater> {
    match std::env::var("SMS_PRUEBA_DESDE") {
        Ok(desde) if !desde.is_empty() => app
            .updater_builder()
            .version_comparator(move |_, remota| remota.version.to_string() != desde)
            .build(),
        _ => app.updater(),
    }
}

fn buscar_actualizacion(app: tauri::AppHandle, manual: bool) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        let Some(estado) = app.try_state::<EstadoAct>() else { return };
        {
            let a = estado.0.lock().unwrap();
            if a.descargando {
                // Ya va: si lo piden a mano, se repite el último aviso (la barra de descarga).
                let ultimo = a.ultimo.clone();
                drop(a);
                if let (true, Ok(v)) = (manual, serde_json::from_str::<serde_json::Value>(&ultimo)) {
                    avisar_web(&app, v);
                }
                return;
            }
            if let Some((u, _)) = &a.lista {
                let aviso = serde_json::json!({ "estado": "lista", "version": u.version, "notas": notas(u), "manual": manual });
                drop(a);
                avisar_web(&app, aviso);
                return;
            }
        }
        let comprobar = match comprobador(&app) {
            Ok(up) => up.check().await,
            Err(e) => Err(e),
        };
        let u = match comprobar {
            Ok(Some(u)) => u,
            // Sin ninguna versión publicada todavía (GitHub contesta 404): también es estar al día.
            Ok(None) | Err(tauri_plugin_updater::Error::ReleaseNotFound) => {
                if manual {
                    avisar_web(&app, serde_json::json!({ "estado": "aldia", "version": env!("CARGO_PKG_VERSION") }));
                }
                return;
            }
            Err(e) => {
                if manual {
                    let texto = match e {
                        tauri_plugin_updater::Error::Reqwest(_) => "No se pudo conectar con el servidor de actualizaciones. Mira la conexión a internet.",
                        _ => "No se pudo comprobar si hay actualizaciones. Inténtalo más tarde.",
                    };
                    avisar_web(&app, serde_json::json!({ "estado": "error", "texto": texto }));
                }
                return;
            }
        };
        if manual {
            avisar_web(&app, serde_json::json!({ "estado": "disponible", "version": u.version, "actual": u.current_version, "notas": notas(&u) }));
        }
        estado.0.lock().unwrap().descargando = true;
        let (mut bajado, mut ultimo_pct) = (0usize, u64::MAX);
        let app_p = app.clone();
        let version = u.version.clone();
        let resultado = u
            .download(
                |trozo, total| {
                    bajado += trozo;
                    if let Some(t) = total.filter(|t| *t > 0) {
                        let pct = (bajado as u64 * 100 / t).min(100);
                        if ultimo_pct == u64::MAX || pct >= ultimo_pct + 5 {
                            ultimo_pct = pct;
                            avisar_web(&app_p, serde_json::json!({ "estado": "descargando", "version": version, "pct": pct }));
                        }
                    }
                },
                || {},
            )
            .await;
        let instalar_ya = {
            let mut a = estado.0.lock().unwrap();
            a.descargando = false;
            match resultado {
                Ok(datos) => {
                    let aviso = serde_json::json!({ "estado": "lista", "version": u.version, "notas": notas(&u) });
                    a.lista = Some((u, datos));
                    drop(a);
                    avisar_web(&app, aviso);
                    std::mem::take(&mut estado.0.lock().unwrap().instalar_al_terminar)
                }
                Err(_) => {
                    a.ultimo.clear();
                    let pedido = std::mem::take(&mut a.instalar_al_terminar);
                    drop(a);
                    if manual || pedido {
                        avisar_web(&app, serde_json::json!({ "estado": "error", "texto": "No se pudo descargar la actualización. Se volverá a intentar más tarde." }));
                    }
                    false
                }
            }
        };
        if instalar_ya {
            instalar(&app, true);
        }
    });
}

fn pedido_actualizacion(app: &tauri::AppHandle, que: &str) {
    use tauri::Manager;
    let Some(estado) = app.try_state::<EstadoAct>() else { return };
    match que {
        "/buscar" => buscar_actualizacion(app.clone(), true),
        "/instalar" => {
            let lista = estado.0.lock().map(|a| a.lista.is_some()).unwrap_or(false);
            if lista {
                instalar(app, true);
            } else {
                if let Ok(mut a) = estado.0.lock() {
                    a.instalar_al_terminar = true;
                }
                buscar_actualizacion(app.clone(), false);
            }
        }
        "/estado" => {
            let ultimo = estado.0.lock().map(|a| a.ultimo.clone()).unwrap_or_default();
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&ultimo) {
                avisar_web(app, v);
            }
        }
        _ => {}
    }
}

// ---------------------------------------------------------------------------
// Aspa de la ventana (y Alt+F4): con una sesión abierta no se cierra directamente.
// Se pide a la web que pregunte «¿Cerrar sesión y salir?» (src/cerrar.js); con Sí, la
// web cierra la sesión y avisa con gestiontaller://sesion/salir, y entonces se cierra
// la ventana (y, si hay una versión nueva descargada, se instala como siempre).
// Sin sesión (pantalla de entrada) el aspa cierra al momento. Si la web no contesta
// (página colgada o sin cargar), un segundo clic en el aspa pasados 3 segundos cierra
// igualmente: nunca se queda nadie sin poder cerrar.
// ---------------------------------------------------------------------------
#[derive(Default)]
struct Cierre {
    sesion: bool,
    preguntado: Option<std::time::Instant>,
    respondio: bool,
    salir: bool,
}
struct EstadoCierre(Mutex<Cierre>);

const SIN_RESPUESTA: std::time::Duration = std::time::Duration::from_secs(3);

// true = se puede cerrar ya; false = se ha pedido a la web que pregunte.
fn al_pulsar_aspa(ventana: &tauri::Window) -> bool {
    use tauri::Manager;
    let Some(estado) = ventana.app_handle().try_state::<EstadoCierre>() else { return true };
    let Ok(mut c) = estado.0.lock() else { return true };
    if c.salir || !c.sesion {
        return true;
    }
    if let Some(t) = c.preguntado {
        if !c.respondio && t.elapsed() >= SIN_RESPUESTA {
            return true;
        }
    }
    c.preguntado = Some(std::time::Instant::now());
    c.respondio = false;
    drop(c);
    match ventana.app_handle().get_webview_window("principal") {
        Some(v) => v.eval("window.dispatchEvent(new CustomEvent('sms-cerrar'))").is_err(),
        None => true,
    }
}

fn pedido_sesion(app: &tauri::AppHandle, que: &str) {
    use tauri::Manager;
    let Some(estado) = app.try_state::<EstadoCierre>() else { return };
    let Ok(mut c) = estado.0.lock() else { return };
    match que {
        "/abierta" => c.sesion = true,
        "/cerrada" => c.sesion = false,
        "/preguntando" => c.respondio = true,
        "/salir" => {
            c.salir = true;
            drop(c);
            if let Some(v) = app.get_webview_window("principal") {
                let _ = v.close();
            }
        }
        _ => {}
    }
}

// Ventana «Imprimir» que pide la web (src/imprimir.js). Va encima del programa
// (ventana hija de la principal) y dentro solo se ve la hoja y la vista previa de
// Windows. No puede ir a ninguna página ni abrir otras ventanas: su contenido lo
// escribe la propia web del taller, que es quien la abre.
fn ventana_imprimir(
    app: &tauri::AppHandle,
    opciones: tauri::webview::NewWindowFeatures,
) -> Option<tauri::WebviewWindow> {
    use std::sync::atomic::{AtomicU32, Ordering};
    use tauri::Manager;
    static CONTADOR: AtomicU32 = AtomicU32::new(0);
    let etiqueta = format!("imprimir-{}", CONTADOR.fetch_add(1, Ordering::Relaxed));
    let mut b = tauri::WebviewWindowBuilder::new(app, etiqueta, tauri::WebviewUrl::External("about:blank".parse().ok()?))
        .window_features(opciones)
        .title("Imprimir")
        .on_document_title_changed(|ventana, titulo| {
            let titulo = titulo.trim();
            if !titulo.is_empty() && titulo.chars().count() <= 120 {
                let _ = ventana.set_title(titulo);
            }
        })
        .min_inner_size(600.0, 500.0)
        .focused(true)
        .background_color(tauri::webview::Color(255, 255, 255, 255))
        .on_navigation(|destino| matches!(destino.scheme(), "about" | "data" | "blob"))
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_download(|_, _| false);
    if let Some(principal) = app.get_webview_window("principal") {
        b = b.parent(&principal).ok()?;
    }
    b.build().ok()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(EstadoAct(Mutex::new(Actualizacion::default())))
        .manage(EstadoCierre(Mutex::new(Cierre::default())))
        .on_window_event(|ventana, evento| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = evento {
                if ventana.label() == "principal" && !al_pulsar_aspa(ventana) {
                    api.prevent_close();
                }
            }
        })
        .setup(|app| {
            use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
            let url: tauri::Url = URL_APP.parse().expect("URL válida");
            let app_icono = app.handle().clone();
            // Primera comprobación al poco de abrir (sin estorbar el arranque) y luego cada 6 horas.
            let app_act = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(20)).await;
                loop {
                    buscar_actualizacion(app_act.clone(), false);
                    tokio::time::sleep(CADA_CUANTO).await;
                }
            });
            let app_imprimir = app.handle().clone();
            WebviewWindowBuilder::new(app, "principal", WebviewUrl::External(url))
                .title("Gestión de Taller")
                // Luego el título sigue al de la web: "<nombre comercial> · Gestión de Taller".
                .on_document_title_changed(|ventana, titulo| {
                    let titulo = titulo.trim();
                    if !titulo.is_empty() && titulo.chars().count() <= 120 {
                        let _ = ventana.set_title(titulo);
                    }
                })
                .inner_size(1366.0, 860.0)
                .min_inner_size(900.0, 600.0)
                .maximized(true)
                // Mismo fondo que la pantalla de carga: sin destello blanco al abrir.
                .background_color(tauri::webview::Color(241, 243, 249, 255))
                // La web enseña qué versión de la app está instalada.
                .initialization_script(concat!(
                    "window.__SMS_APP__ = Object.freeze({ so: 'Windows', version: '",
                    env!("CARGO_PKG_VERSION"),
                    "', icono: true, imprimir: true, actualiza: true, cierre: true });"
                ))
                // Enlaces fuera del taller (WhatsApp, correo, mapas…) se abren
                // en el navegador o programa del equipo, no dentro de la app.
                .on_navigation(move |destino| {
                    if destino.scheme() == ESQUEMA_PROPIO {
                        if destino.host_str() == Some("icono") {
                            match destino.path() {
                                "/taller" => cambiar_icono(app_icono.clone(), "taller"),
                                "/executa" => cambiar_icono(app_icono.clone(), "executa"),
                                _ => {}
                            }
                        } else if destino.host_str() == Some("actualizacion") {
                            pedido_actualizacion(&app_icono, destino.path());
                        } else if destino.host_str() == Some("sesion") {
                            pedido_sesion(&app_icono, destino.path());
                        }
                        return false;
                    }
                    // También pasan por aquí los marcos de la página (el antibots de
                    // Cloudflare va en uno): esos se cargan dentro, como en el navegador.
                    let propio = destino.as_str().starts_with(URL_APP) || es_de_la_pagina(destino);
                    if !propio {
                        abrir_fuera(destino);
                    }
                    propio
                })
                // Descargas (botón "Descargar Excel (CSV)", fichero SEPA…): se guardan en
                // la carpeta Descargas y al terminar se abre el Explorador con el archivo
                // marcado, para que se vea dónde ha quedado.
                .on_download(|webview, evento| match evento {
                    tauri::webview::DownloadEvent::Requested { url, destination } => {
                        if !es_descarga_propia(&url) {
                            return false;
                        }
                        if destination.as_os_str().is_empty() || destination.parent().is_none() {
                            if let Ok(carpeta) = webview.path().download_dir() {
                                let nombre = destination.file_name().map(|n| n.to_os_string()).unwrap_or_else(|| "descarga".into());
                                *destination = carpeta.join(nombre);
                            }
                        }
                        *destination = nombre_libre(destination);
                        true
                    }
                    tauri::webview::DownloadEvent::Finished { path, success, .. } => {
                        if let (true, Some(archivo)) = (success, path) {
                            let _ = tauri_plugin_opener::reveal_item_in_dir(archivo);
                        }
                        true
                    }
                    _ => true,
                })
                // Imprimir: la web abre una ventana en blanco (about:blank) y escribe en ella
                // solo la hoja. Esa ventana es propia, con su X: cerrarla no cierra el programa.
                // Los enlaces que abren otra ventana (target="_blank") van fuera, como antes.
                .on_new_window(move |destino, opciones| {
                    if destino.as_str() == "about:blank" {
                        if let Some(ventana) = ventana_imprimir(&app_imprimir, opciones) {
                            return tauri::webview::NewWindowResponse::Create { window: ventana };
                        }
                        return tauri::webview::NewWindowResponse::Deny;
                    }
                    abrir_fuera(&destino);
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("no se pudo abrir la aplicación")
        .run(|app, evento| {
            // Al cerrar la app, si hay una versión nueva descargada, se instala sola
            // (ventanita con la barra de progreso) y no se vuelve a abrir.
            if let tauri::RunEvent::Exit = evento {
                instalar(app, false);
            }
        });
}
