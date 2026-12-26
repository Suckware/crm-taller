// Usuarios desde Configuración › Usuarios (solo administradores).
//   POST { accion: "clave", user_id, clave, cambiar }   -> pone la contraseña a otro usuario
//   POST { accion: "alta", usuario, nombre, rol, clave, cambiar, ... } -> crea un usuario nuevo
// Quien llama tiene que ser administrador con una sesión válida: se comprueba
// con es_admin() usando SU sesión. Solo entonces se usa la clave de servicio
// para tocar la cuenta de acceso. La contraseña nunca se guarda ni se registra.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGENES = ["https://suckware.github.io", "http://localhost:5173", "http://localhost:4173"];
const DOMINIO_USUARIOS = "sergiomotosport.app";

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENES.includes(o) ? o : ORIGENES[0]!,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Misma regla que en la app: mínimo 10 caracteres, con mayúsculas, minúsculas y números.
const claveValida = (c: string) => c.length >= 10 && c.length <= 128 && /[a-z]/.test(c) && /[A-Z]/.test(c) && /\d/.test(c);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class Aviso extends Error {}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const resp = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: h });
  if (req.method !== "POST") return resp({ error: "Método no permitido" }, 405);

  const auth = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/.test(auth)) return resp({ error: "Hay que entrar como administrador" }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  // Cliente con la sesión de quien llama (y su navegador, para saber desde qué equipo entra)
  const yo = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: auth, "User-Agent": req.headers.get("user-agent") ?? "" } },
  });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  try {
    const { data: esAdmin, error: e0 } = await yo.rpc("es_admin");
    if (e0 || esAdmin !== true) return resp({ ok: false, error: "Solo el administrador puede hacer esto" });
    const { data: u0 } = await yo.auth.getUser();
    const miId = u0?.user?.id ?? "";

    const b = await req.json().catch(() => ({})) as Record<string, unknown>;
    const clave = String(b.clave ?? "");
    const cambiar = b.cambiar === true;
    if (!claveValida(clave)) throw new Aviso("La contraseña tiene que tener al menos 10 caracteres, con mayúsculas, minúsculas y números");

    if (b.accion === "clave") {
      const id = String(b.user_id ?? "");
      if (!UUID.test(id)) throw new Aviso("Usuario no válido");
      if (id === miId) throw new Aviso("Tu propia contraseña se cambia en Mi perfil");
      const { data: p } = await admin.from("perfiles").select("id").eq("id", id).maybeSingle();
      if (!p) throw new Aviso("Ese usuario no existe");
      const { error: e1 } = await admin.auth.admin.updateUserById(id, { password: clave });
      if (e1) throw new Aviso(/weak|short|password/i.test(e1.message) ? "La contraseña no es suficientemente segura" : "No se ha podido cambiar la contraseña");
      const { error: e2 } = await yo.rpc("admin_tras_poner_clave", { p_user: id, p_cambiar: cambiar });
      if (e2) throw new Aviso(e2.message);
      return resp({ ok: true });
    }

    if (b.accion === "alta") {
      const usuario = String(b.usuario ?? "").trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,40}$/.test(usuario)) throw new Aviso("El usuario solo puede llevar letras sin acentos, números, punto, guion o guion bajo (de 2 a 40)");
      const { data: ya } = await admin.from("perfiles").select("id").ilike("usuario", usuario).maybeSingle();
      if (ya) throw new Aviso("Ya hay un usuario con ese nombre de usuario");
      const { data: nuevo, error: e1 } = await admin.auth.admin.createUser({
        email: `${usuario}@${DOMINIO_USUARIOS}`, password: clave, email_confirm: true,
      });
      if (e1 || !nuevo?.user) {
        throw new Aviso(/already|exists|registered/i.test(e1?.message ?? "") ? "Ya hay un usuario con ese nombre de usuario"
          : /weak|short|password/i.test(e1?.message ?? "") ? "La contraseña no es suficientemente segura" : "No se ha podido crear el usuario");
      }
      const id = nuevo.user.id;
      const { error: e2 } = await yo.rpc("admin_alta_usuario", {
        p_id: id, p_usuario: usuario, p_nombre: String(b.nombre ?? "").slice(0, 80), p_rol: String(b.rol ?? ""),
        p_color: String(b.color ?? ""), p_precio_hora: Number(b.precio_hora) || 0,
        p_ios: b.acceso_ios === true, p_android: b.acceso_android === true, p_windows: b.acceso_windows === true, p_otros: b.acceso_otros === true,
        p_cambiar: cambiar, p_correo: String(b.correo ?? "").slice(0, 120),
      });
      if (e2) {
        await admin.auth.admin.deleteUser(id); // sin perfil no sirve: se deshace la cuenta
        throw new Aviso(e2.message);
      }
      return resp({ ok: true, id });
    }

    throw new Aviso("Acción no válida");
  } catch (e) {
    if (e instanceof Aviso) return resp({ ok: false, error: e.message });
    console.error(e);
    return resp({ error: "No se ha podido hacer. Inténtalo de nuevo." }, 500);
  }
});
