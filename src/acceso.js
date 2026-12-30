/**
 * EL ACCESO: una sola clave para el panel, la presentación y la moderación.
 * Al entrar se entrega una credencial firmada que vence a las 12 horas. La clave nunca queda en el navegador.
 */
const HORAS = 12;
const enc = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function firmar(texto, clave) {
  const k = await crypto.subtle.importKey("raw", enc.encode(clave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(texto)));
}
/** Compara sin revelar, por cuánto tarda, en qué letra está la diferencia. */
async function iguales(a, b) {
  const [x, y] = await Promise.all([a, b].map((t) => crypto.subtle.digest("SHA-256", enc.encode(t))));
  return crypto.subtle.timingSafeEqual(x, y);
}
export const claveCorrecta = (dada, real) => iguales(String(dada), real);

export async function credencial(clave, esHttps) {
  const vence = Date.now() + HORAS * 3600e3;
  return `juti=${vence}.${await firmar(`panel:${vence}`, clave)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${HORAS * 3600}${esHttps ? "; Secure" : ""}`;
}
export async function autorizado(request, clave) {
  const m = request.headers.get("Cookie")?.match(/(?:^|;\s*)juti=(\d+)\.([a-f0-9]{64})/);
  return Boolean(clave && m && Number(m[1]) > Date.now() && (await iguales(m[2], await firmar(`panel:${m[1]}`, clave))));
}

/** Abre la conexión solo para poder explicarle al navegador por qué se cierra. */
export function cerrarCon(numero) {
  const [cliente, servidor] = Object.values(new WebSocketPair());
  servidor.accept();
  servidor.close(numero);
  return new Response(null, { status: 101, webSocket: cliente });
}
