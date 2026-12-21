// Ventana de escritorio que abre directamente la web del taller.
// No da a la web ningún permiso extra del equipo: es como un navegador
// dedicado, sin barra de direcciones.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

const URL_APP: &str = "https://suckware.github.io/crm-taller/";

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

fn abrir_fuera(destino: &tauri::Url) {
    if ESQUEMAS_EXTERNOS.contains(&destino.scheme()) {
        let _ = tauri_plugin_opener::open_url(destino.as_str(), None::<&str>);
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            use tauri::{WebviewUrl, WebviewWindowBuilder};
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
