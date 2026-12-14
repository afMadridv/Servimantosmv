// ============================================================
// Edge Function «usuarios» · cuentas del portal Servimantos
//
// Solo la usa la cuenta dueña (ADMIN_EMAIL, por defecto
// admin@servimantos.com) y además debe tener rol «admin».
//
//   POST { accion: "listar" }
//     → { usuarios: [{ id, email, nombre, rol, ultimo_ingreso }] }
//   POST { accion: "clave", user_id, password }
//     → { ok: true }   cambia la contraseña de otra cuenta
//
// La llave de servicio vive solo aquí, nunca en el navegador.
// Desplegar con «Verify JWT» APAGADO, igual que «notificar»: el
// token se valida aquí adentro con auth.getUser().
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = (Deno.env.get("ADMIN_EMAIL") ?? "admin@servimantos.com").toLowerCase();
const MIN_CLAVE = 8;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // 1. ¿quién llama? debe ser la cuenta dueña y tener rol admin
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return json({ error: "Sesión no válida" }, 401);
  const { data: perfil } = await admin.from("perfiles").select("rol").eq("id", user.id).maybeSingle();
  if ((user.email ?? "").toLowerCase() !== ADMIN_EMAIL || perfil?.rol !== "admin") {
    return json({ error: "Solo el administrador puede gestionar usuarios." }, 403);
  }

  let body: { accion?: string; user_id?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Cuerpo inválido" }, 400);
  }

  // 2. listar cuentas
  if (body.accion === "listar") {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) return json({ error: "No se pudieron leer los usuarios." }, 500);
    const { data: perfiles } = await admin.from("perfiles").select("id, nombre, rol");
    const porId = new Map((perfiles ?? []).map((p) => [p.id, p]));
    const usuarios = data.users
      .map((u) => ({
        id: u.id,
        email: u.email ?? "",
        nombre: (u.user_metadata?.full_name as string) || porId.get(u.id)?.nombre || "",
        rol: porId.get(u.id)?.rol ?? "trabajador",
        ultimo_ingreso: u.last_sign_in_at ?? null,
      }))
      .sort((a, b) => a.email.localeCompare(b.email));
    return json({ usuarios });
  }

  // 3. cambiar la contraseña de otra cuenta
  if (body.accion === "clave") {
    const id = String(body.user_id ?? "");
    const password = String(body.password ?? "");
    if (!id) return json({ error: "Falta el usuario." }, 400);
    if (id === user.id) return json({ error: "Aquí no se cambia tu propia contraseña." }, 400);
    if (password.length < MIN_CLAVE) return json({ error: `La contraseña debe tener al menos ${MIN_CLAVE} caracteres.` }, 400);
    const { error } = await admin.auth.admin.updateUserById(id, { password });
    if (error) return json({ error: "No se pudo cambiar la contraseña." }, 500);
    return json({ ok: true });
  }

  return json({ error: "Acción desconocida" }, 400);
});
