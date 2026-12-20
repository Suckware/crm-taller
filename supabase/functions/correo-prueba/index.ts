// Configuración › Correo › "Enviar correo de prueba". Solo el administrador.
//   POST { para }  -> manda un correo de prueba con el servidor configurado
// y contesta { ok: true } o { ok: false, error } con el motivo, para corregirlo.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { enviarCorreo } from "../_shared/correo.ts";

const ORIGENES = ["https://suckware.github.io", "http://localhost:5173", "http://localhost:4173"];

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENES.includes(o) ? o : ORIGENES[0]!,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  const resp = (status: number, d: unknown) => new Response(JSON.stringify(d), { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return resp(405, { error: "Método no permitido" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const usuario = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: admin } = await usuario.rpc("es_admin");
  if (admin !== true) return resp(403, { error: "Solo el administrador" });

  const body = await req.json().catch(() => ({})) as { para?: unknown };
  const para = String(body.para ?? "").trim().toLowerCase();
  if (!/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(para) || para.length > 200) {
    return resp(400, { error: "Escribe un correo válido" });
  }

  const servicio = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const error = await enviarCorreo(servicio, {
    to: para,
    subject: "Correo de prueba del taller",
    text: "Si lees esto, el correo del taller está bien configurado.",
    html: "<p>Si lees esto, el correo del taller está bien configurado.</p>",
  });
  return resp(200, error ? { ok: false, error } : { ok: true });
});
