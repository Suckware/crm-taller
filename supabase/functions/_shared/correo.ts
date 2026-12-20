// Envío de correos del taller con el servidor que el administrador pone en
// Configuración › Correo (Gmail, Yahoo, el de su dominio...). La contraseña está
// cifrada en Supabase Vault y solo se lee aquí, con la clave de servicio.
// Si no hay correo configurado y existe el secreto RESEND_API_KEY, se usa Resend.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

export type Correo = { to: string; subject: string; text: string; html: string };

const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? "Taller <onboarding@resend.dev>";

// Devuelve null si se ha enviado, o el motivo del fallo (para el administrador y los registros).
export async function enviarCorreo(servicio: SupabaseClient, c: Correo): Promise<string | null> {
  const { data, error } = await servicio.rpc("correo_smtp_servicio");
  if (error) return `No se ha podido leer la configuración del correo: ${error.message}`;
  const cfg = (data as { host: string; puerto: number; cifrado: string; usuario: string; remitente: string; nombre: string; clave: string }[] | null)?.[0];

  if (cfg) {
    const t = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.puerto,
      secure: cfg.cifrado !== "starttls", // ssl: cifrado desde el principio (465)
      requireTLS: cfg.cifrado === "starttls", // starttls: nunca enviar sin cifrar
      auth: { user: cfg.usuario, pass: cfg.clave.replace(/\s+/g, "") }, // Google la enseña en grupos de 4
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
    });
    try {
      await t.sendMail({ from: { name: cfg.nombre, address: cfg.remitente }, ...c });
      return null;
    } catch (e) {
      const m = String((e as Error).message ?? e);
      return /auth|535|534|credentials|password/i.test(m)
        ? "El servidor de correo no acepta el usuario o la contraseña. Si es Gmail o Yahoo, usa una contraseña de aplicación."
        : `El servidor de correo no ha aceptado el envío: ${m.slice(0, 200)}`;
    }
  }

  if (RESEND_KEY) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ from: RESEND_FROM, to: [c.to], subject: c.subject, text: c.text, html: c.html }),
    });
    return r.ok ? null : `Resend respondió ${r.status}`;
  }
  return "No hay correo configurado. Ponlo en Configuración › Correo.";
}
