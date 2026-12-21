// ============================================================
// Edge Function «leer-factura» · Contabilidad de Servimantos
//
// Lee una foto o un PDF de factura con Claude Haiku y devuelve los
// datos listos para el asiento. Las facturas electrónicas (ZIP/XML)
// NO pasan por aquí: esas las lee el navegador, exactas y sin IA.
//
//   POST { ruta: "<carpeta>/<archivo>" }   (archivo del bucket «contabilidad»)
//     → { datos: {...}, uso: { entrada, salida }, modelo }
//
// Solo administradores. La llave de la IA vive en los secretos de
// Supabase (ANTHROPIC_API_KEY), nunca en el navegador ni en el repo.
// Desplegar con «Verify JWT» APAGADO, igual que «usuarios»: el token
// se valida aquí adentro con auth.getUser().
// ============================================================
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import { jsonSchemaOutputFormat } from "npm:@anthropic-ai/sdk@1.23.0/helpers/json-schema";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "contabilidad";
const MODELO = "claude-haiku-5-5";
const MAX_BYTES = 15 * 1024 * 1024;
const TIPOS_IMAGEN = ["image/jpeg", "image/png", "image/webp"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Lo que la IA debe devolver. Sin null: lo que no se lea va vacío
// ("" o 0) y se explica en «dudas».
const ESQUEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "tipo", "numero", "cufe", "fecha", "proveedor", "items", "subtotal", "iva",
    "otros_impuestos", "total", "forma_pago", "cuenta_sugerida", "legible", "dudas",
  ],
  properties: {
    tipo: { type: "string", enum: ["factura_electronica", "factura_papel", "documento_soporte"] },
    numero: { type: "string" },
    cufe: { type: "string" },
    fecha: { type: "string" },
    proveedor: {
      type: "object",
      additionalProperties: false,
      required: ["nit", "dv", "tipo_doc", "nombre", "direccion", "ciudad", "telefono", "correo"],
      properties: {
        nit: { type: "string" },
        dv: { type: "string" },
        tipo_doc: { type: "string", enum: ["31", "13", "22", ""] },
        nombre: { type: "string" },
        direccion: { type: "string" },
        ciudad: { type: "string" },
        telefono: { type: "string" },
        correo: { type: "string" },
      },
    },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["descripcion", "valor"],
        properties: { descripcion: { type: "string" }, valor: { type: "number" } },
      },
    },
    subtotal: { type: "number" },
    iva: { type: "number" },
    otros_impuestos: { type: "number" },
    total: { type: "number" },
    forma_pago: { type: "string", enum: ["contado", "credito", ""] },
    cuenta_sugerida: { type: "string" },
    legible: { type: "boolean" },
    dudas: { type: "string" },
  },
} as const;

const SISTEMA = `Eres auxiliar contable en Colombia. Lees facturas de compras y gastos de
SERVIMANTOS MV S.A.S. (impermeabilizaciones, Barranquilla; responsable de IVA, no agente de
retención). Copia los datos tal como aparecen en el documento. Si un dato no aparece o no se
lee con seguridad, déjalo vacío ("" o 0) y dilo en «dudas». Nunca inventes un dato.`;

function instrucciones(cuentas: { codigo: string; nombre: string }[]) {
  const lista = cuentas.map((c) => `${c.codigo} ${c.nombre}`).join("\n");
  return `Extrae los datos de esta factura de compra.

- tipo: "factura_electronica" si trae CUFE o dice factura electrónica de venta; "factura_papel"
  para tiquetes POS, recibos o facturas no electrónicas; "documento_soporte" cuando quien vende
  no está obligado a facturar (cuenta de cobro, recibo de una persona natural).
- numero: el número de la factura con su prefijo, tal cual (ej. "FE-1234").
- fecha: la fecha de emisión en formato AAAA-MM-DD.
- proveedor: quien VENDE, no SERVIMANTOS. nit solo con dígitos y sin el dígito de verificación;
  dv aparte. tipo_doc "31" si es NIT, "13" si es cédula.
- Valores en pesos colombianos como números: "1.250.000,50" es 1250000.5.
- subtotal: valor antes de impuestos y después de descuentos. iva: IVA total. otros_impuestos:
  impuesto al consumo (INC), bolsas y similares. total: valor total de la factura. No restes
  retenciones.
- items: hasta 10 líneas principales con su valor antes de impuestos.
- forma_pago: "contado", "credito" o "" si no lo dice.
- cuenta_sugerida: el código de la cuenta que mejor describe la compra, SOLO de esta lista
  (o "" si ninguna sirve):
${lista}
- legible: false si la imagen no deja leer los valores con seguridad.
- dudas: frase corta en español con lo que no se pudo leer; "" si todo está claro.`;
}

function aBase64(buf: Uint8Array) {
  let s = "";
  const TROZO = 0x8000;
  for (let i = 0; i < buf.length; i += TROZO) s += String.fromCharCode(...buf.subarray(i, i + TROZO));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // 1. ¿quién llama? debe tener rol admin
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return json({ error: "Sesión no válida" }, 401);
  const { data: perfil } = await admin.from("perfiles").select("rol").eq("id", user.id).maybeSingle();
  if (perfil?.rol !== "admin") return json({ error: "Solo los administradores usan Contabilidad." }, 403);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return json({ error: "Falta la llave de la IA (ANTHROPIC_API_KEY) en los secretos de Supabase." }, 503);
  }

  // 2. el archivo: solo del bucket de contabilidad, sin rutas raras
  let ruta = "";
  try {
    ruta = String((await req.json()).ruta ?? "");
  } catch {
    return json({ error: "Cuerpo inválido" }, 400);
  }
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(ruta) || ruta.includes("..")) {
    return json({ error: "Archivo no válido." }, 400);
  }
  const { data: blob, error: errDescarga } = await admin.storage.from(BUCKET).download(ruta);
  if (errDescarga || !blob) return json({ error: "No se encontró el archivo." }, 404);
  if (blob.size > MAX_BYTES) return json({ error: "El archivo pesa más de 15 MB." }, 413);

  const tipo = (blob.type || "").split(";")[0].trim().toLowerCase();
  const datos = aBase64(new Uint8Array(await blob.arrayBuffer()));
  let bloque: Anthropic.ContentBlockParam;
  if (tipo === "application/pdf") {
    bloque = { type: "document", source: { type: "base64", media_type: "application/pdf", data: datos } };
  } else if (TIPOS_IMAGEN.includes(tipo)) {
    bloque = {
      type: "image",
      source: { type: "base64", media_type: tipo as "image/jpeg" | "image/png" | "image/webp", data: datos },
    };
  } else {
    return json({ error: "La IA solo lee fotos (JPG, PNG, WEBP) o PDF." }, 415);
  }

  // 3. cuentas que la IA puede sugerir (las de gasto y costo activas)
  const { data: cuentas } = await admin
    .from("conta_cuentas").select("codigo, nombre")
    .eq("activa", true).in("uso", ["gasto", "costo"]).order("codigo");

  // 4. la lectura
  const cliente = new Anthropic({ apiKey });
  try {
    const resp = await cliente.messages.parse({
      model: MODELO,
      max_tokens: 8000,
      system: SISTEMA,
      output_config: { effort: "low", format: jsonSchemaOutputFormat(ESQUEMA) },
      messages: [{ role: "user", content: [bloque, { type: "text", text: instrucciones(cuentas ?? []) }] }],
    });
    if (resp.stop_reason === "refusal") {
      return json({ error: "La IA no quiso leer este documento. Escribe los datos a mano." }, 422);
    }
    if (resp.stop_reason === "max_tokens" || !resp.parsed_output) {
      return json({ error: "La lectura quedó incompleta. Vuelve a intentarlo o escribe los datos a mano." }, 502);
    }
    return json({
      datos: resp.parsed_output,
      uso: { entrada: resp.usage.input_tokens, salida: resp.usage.output_tokens },
      modelo: MODELO,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      return json({ error: "La llave de la IA no es válida. Revisa ANTHROPIC_API_KEY en Supabase." }, 502);
    }
    if (e instanceof Anthropic.PermissionDeniedError) {
      return json({ error: "La llave de la IA no tiene permiso para este modelo." }, 502);
    }
    if (e instanceof Anthropic.RateLimitError) {
      return json({ error: "Demasiadas lecturas seguidas. Espera un minuto y vuelve a intentarlo." }, 429);
    }
    if (e instanceof Anthropic.BadRequestError) {
      // p. ej. sin saldo en la cuenta de la Claude Console
      return json({ error: `La IA rechazó la lectura: ${e.message}` }, 502);
    }
    if (e instanceof Anthropic.APIError) {
      return json({ error: `La IA no respondió (error ${e.status ?? "?"}). Inténtalo de nuevo.` }, 502);
    }
    console.error("leer-factura:", e);
    return json({ error: "No se pudo leer la factura." }, 500);
  }
});
