/**
 * LA PUERTA DE ENTRADA.
 * Revisa cada pedido y lo manda a la sala o al panel. Las páginas de /public se sirven solas, sin pasar por acá.
 */
import { autorizado, cerrarCon, claveCorrecta, credencial } from "./acceso.js";
export { Panel } from "./panel.js";
export { Sala } from "./sala.js";

const json = (datos, status = 200, extra = {}) => new Response(typeof datos === "string" ? datos : JSON.stringify(datos), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
const imagenes = new Map(); // copia en memoria, para no molestar a la sala por cada celular

export default {
  async fetch(request, env) {
    const url = new URL(request.url), partes = url.pathname.split("/").slice(1);
    const sala = (codigo) => env.SALA.get(env.SALA.idFromName(codigo));

    if (partes[0] === "ws") return conexion(request, env, url, partes, sala);

    if (partes[0] === "imagenes" && partes.length === 3) {
      const llave = `${partes[1]}/${partes[2]}`;
      if (!/^[A-Z0-9]{3,20}\/[a-z0-9]{8,40}$/.test(llave)) return new Response(null, { status: 404 });
      let paquete = imagenes.get(llave);
      if (!paquete) {
        paquete = await sala(partes[1]).imagenes(partes[2]);
        if (!paquete) return new Response(null, { status: 404 });
        if (imagenes.size >= 5) imagenes.clear();
        imagenes.set(llave, paquete);
      }
      return json(paquete, 200, { "Cache-Control": "public, max-age=86400, immutable" });
    }

    if (partes[0] === "api") return api(request, env, url, partes, sala);
    return new Response("No encontramos esta página.", { status: 404 });
  },
};

async function conexion(request, env, url, [, crudo, rol], sala) {
  if (!["participante", "presentador", "moderador"].includes(rol)) return new Response(null, { status: 404 });
  if (request.headers.get("Upgrade") !== "websocket") return new Response("Esta dirección solo acepta conexiones en vivo.", { status: 426 });
  // Solo aceptamos conexiones que salen de nuestras propias páginas.
  if (request.headers.get("Origin") !== url.origin) return new Response("Origen no permitido.", { status: 403 });

  const codigo = crudo.toUpperCase();
  if (!/^[A-Z0-9]{3,20}$/.test(codigo)) return cerrarCon(4004);
  if (rol !== "participante" && !(await autorizado(request, env.CLAVE_PANEL))) return cerrarCon(4001);
  // El mismo código lleva siempre a la misma sala, esté donde esté la persona.
  return sala(codigo).fetch(request);
}

async function api(request, env, url, [, recurso, id, sub, n], sala) {
  const panel = env.PANEL.get(env.PANEL.idFromName("panel")), { method } = request;
  if (method !== "GET" && request.headers.get("Origin") !== url.origin) return json({ error: "Origen no permitido." }, 403);

  if (recurso === "entrar" && method === "POST") {
    if (!env.CLAVE_PANEL) return json({ error: "Falta definir la clave del panel en Cloudflare. Está explicado en el README." }, 503);
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    if (!(await panel.puedeIntentar(ip))) return json({ error: "Demasiados intentos. Probá de nuevo en 15 minutos." }, 429);
    const { clave } = await request.json().catch(() => ({}));
    if (!(await claveCorrecta(clave ?? "", env.CLAVE_PANEL))) {
      await panel.anotarFallo(ip);
      return json({ error: "La clave no es correcta." }, 401);
    }
    return json({ ok: true }, 200, { "Set-Cookie": await credencial(env.CLAVE_PANEL, url.protocol === "https:") });
  }
  if (recurso === "salir" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": "juti=; Path=/; Max-Age=0" });

  // De acá para abajo, solo con la clave.
  if (!(await autorizado(request, env.CLAVE_PANEL))) return json({ error: "Hace falta entrar." }, 401);
  if (recurso !== "sesiones") return json({ error: "No existe." }, 404);
  if (!id) return json(await panel.listar());

  if (!sub && method === "PUT") {
    if (Number(request.headers.get("Content-Length")) > 2_000_000) return json({ error: "La sesión pesa demasiado. Quitá alguna imagen." }, 413);
    const cuerpo = await request.json().catch(() => null);
    const r = cuerpo?.id === id ? await panel.guardar(cuerpo) : { error: "Sesión inválida." };
    return json(r, r.error ? 400 : 200);
  }
  const sesion = await panel.leer(id);
  if (!sesion) return json({ error: "Esa sesión no existe." }, 404);
  if (!sub && method === "GET") return json(sesion);
  if (!sub && method === "DELETE") {
    if (sesion.presentada) await sala(sesion.codigo).borrarTodo();
    await panel.borrar(id);
    return json({ ok: true });
  }
  if (sub === "resultados") {
    if (method === "DELETE") {
      const ok = await sala(sesion.codigo).borrarCorrida(Number(n));
      return ok ? json({ ok }) : json({ error: "Esa presentación está en curso. Terminala antes de borrarla." }, 409);
    }
    if (!sesion.presentada) return json({ corridas: [] });
    return json(await sala(sesion.codigo).resultados(n ? Number(n) : null));
  }
  return json({ error: "No existe." }, 404);
}
