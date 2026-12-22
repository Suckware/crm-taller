// Ventana de escritorio que abre directamente la web del taller.
// No da a la web ningún permiso extra del equipo: es como un navegador
// dedicado, sin barra de direcciones.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

const URL_APP: &str = "https://suckware.github.io/crm-taller/";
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

fn abrir_fuera(destino: &tauri::Url) {
    if ESQUEMAS_EXTERNOS.contains(&destino.scheme()) {
        let _ = tauri_plugin_opener::open_url(destino.as_str(), None::<&str>);
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
            let url: tauri::Url = URL_APP.parse().expect("URL válida");
            WebviewWindowBuilder::new(app, "principal", WebviewUrl::External(url))
                .title("Sergio Moto Sport · Taller")
                .inner_size(1366.0, 860.0)
                .min_inner_size(900.0, 600.0)
                .maximized(true)
                // Mismo fondo que la pantalla de carga: sin destello blanco al abrir.
                .background_color(tauri::webview::Color(241, 243, 249, 255))
                // La web enseña qué versión de la app está instalada.
                .initialization_script(concat!(
                    "window.__SMS_APP__ = Object.freeze({ so: 'Windows', version: '",
                    env!("CARGO_PKG_VERSION"),
                    "' });"
                ))
                // Enlaces fuera del taller (WhatsApp, correo, mapas…) se abren
                // en el navegador o programa del equipo, no dentro de la app.
                .on_navigation(|destino| {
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
                // Los enlaces que abren otra ventana (target="_blank") también.
                .on_new_window(|destino, _| {
                    abrir_fuera(&destino);
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("no se pudo abrir la aplicación");
}
