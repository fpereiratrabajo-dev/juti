/**
 * EL MODELO: qué es una sesión, qué es una pregunta y cuándo está completa.
 * Lo usan el panel (en el navegador) y el servidor, así los dos aplican las mismas reglas.
 */
export const TIPOS = { opciones: "Opción múltiple", trivia: "Trivia", nube: "Nube de palabras", escala: "Escala", texto: "Texto abierto" };
export const RANKING = { no: "Sin ranking", final: "Solo al final", todo: "Después de cada trivia y al final" };
export const rankingDe = (s) => (s.preguntas.some((q) => q.tipo === "trivia") ? s.ranking ?? "final" : "no"); // sin trivia, nunca hay ranking
export const MAX_BYTES = 1_500_000; // lo que puede pesar una sesión con todas sus imágenes

const NUBE = (c, y = 0) => `<path transform="translate(0 ${y})" fill="${c}" d="M17 42a10 10 0 0 1 0-20 14 14 0 0 1 27-2 11 11 0 0 1 2 22z"/>`;
const GOTAS = '<path stroke="#1f4fd8" stroke-width="4" stroke-linecap="round" d="M20 47l-3 9M32 47l-3 9M44 47l-3 9"/>';
const RAYOS = (x, y, r) => Array.from({ length: 8 }, (_, i) => `<path transform="rotate(${i * 45} ${x} ${y})" stroke="#f2a900" stroke-width="4" stroke-linecap="round" d="M${x} ${y - r - 5}v-6"/>`).join("");
export const CLIMA = [
  ["Tormenta", NUBE("#475569", -6) + '<path fill="#f2a900" d="M34 34l-12 15h8l-4 13 14-17h-8l5-11z"/>'],
  ["Lluvia", NUBE("#64748b", -4) + GOTAS],
  ["Nublado", NUBE("#94a3b8", 4)],
  ["Mejorando", RAYOS(42, 22, 10) + '<circle cx="42" cy="22" r="11" fill="#ffc933"/>' + NUBE("#a9b8cc", 14)],
  ["Despejado", RAYOS(32, 32, 14) + '<circle cx="32" cy="32" r="15" fill="#ffc933"/>'],
].map(([texto, dibujo]) => ({ texto, imagen: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">${dibujo}</svg>`) }));

export const id = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36)).join("");
const vacios = (n) => Array.from({ length: n }, () => ({ texto: "", imagen: "" }));

export function nuevaPregunta(tipo, datos = {}) {
  const base = { id: id(), tipo, texto: "", segundos: 0 };
  if (tipo === "opciones" || tipo === "trivia") base.opciones = vacios(tipo === "trivia" ? 4 : 3);
  if (tipo === "trivia") Object.assign(base, { correcta: 0, segundos: 20 });
  if (tipo === "escala") Object.assign(base, { etiquetas: "numeros", extremos: ["Nada", "Mucho"], valores: vacios(5) });
  return { ...base, ...datos };
}
const ops = (...t) => t.map((texto) => ({ texto, imagen: "" }));
export const nuevaSesion = (codigo) => ({ id: id(), titulo: "Sesión nueva", codigo, bloqueadas: "", preguntas: [nuevaPregunta("opciones")] });
export const ejemplo = () => ({
  id: id(), titulo: "Encuentro de fin de año", codigo: "ENCUENTRO", bloqueadas: "",
  preguntas: [
    nuevaPregunta("opciones", { texto: "¿Con qué energía cerrás el año?", opciones: ops("Con pilas", "Con lo justo", "En reserva", "Ya estoy de vacaciones") }),
    nuevaPregunta("nube", { texto: "Definí este año en una palabra" }),
    nuevaPregunta("escala", { texto: "¿Qué tan claro tenés el rumbo para 2027?", etiquetas: "ambas", extremos: ["Nada claro", "Clarísimo"], valores: CLIMA.map((c) => ({ ...c })) }),
    nuevaPregunta("texto", { texto: "¿Qué idea probarías el año que viene?" }),
    nuevaPregunta("trivia", { texto: "¿En qué año se mandó el primer mail?", opciones: ops("1971", "1983", "1991", "1995") }),
  ],
});

/** Qué falta para poder usar una pregunta. */
export function faltantes(q) {
  const f = [];
  if (!q.texto.trim()) f.push("Escribí la pregunta.");
  if (q.opciones?.some((o) => !o.texto.trim())) f.push("Completá o quitá las opciones vacías.");
  if (q.tipo === "escala" && q.etiquetas !== "numeros") {
    if (q.valores.some((v) => !v.texto.trim())) f.push("Poné un texto en los cinco niveles.");
    if (q.etiquetas !== "texto" && q.valores.some((v) => !v.imagen)) f.push("Subí una imagen para cada nivel.");
  }
  if (q.segundos && !(q.segundos >= 5 && q.segundos <= 600)) f.push("El tiempo tiene que estar entre 5 y 600 segundos, o vacío.");
  return f;
}
export const codigoValido = (c) => /^[A-Z0-9]{3,20}$/.test(c);
export const completa = (s) => codigoValido(s.codigo) && s.preguntas.length > 0 && s.preguntas.every((q) => !faltantes(q).length);

const copia = (x) => JSON.parse(JSON.stringify(x));
export const duplicarPregunta = (q) => ({ ...copia(q), id: id() });
export const duplicarSesion = (s, codigo) => ({ ...copia(s), id: id(), titulo: `${s.titulo} (copia)`.slice(0, 60), codigo, preguntas: s.preguntas.map(duplicarPregunta) });

/** Rehace la sesión campo por campo: lo que no esperamos, no se guarda. */
export function limpiar(s) {
  const texto = (v, max) => String(v ?? "").slice(0, max);
  const imagen = (v) => (/^data:image\/(webp|png|jpeg|svg\+xml)[;,]/.test(v) ? v : "");
  const par = (o) => ({ texto: texto(o?.texto, 40), imagen: imagen(o?.imagen) });
  const vistos = new Set();
  const preguntas = (Array.isArray(s.preguntas) ? s.preguntas : []).slice(0, 50).filter((q) => q && Object.hasOwn(TIPOS, q.tipo)).map((q) => {
    let qid = /^[a-z0-9]{4,20}$/.test(q.id) ? q.id : id();
    if (vistos.has(qid)) qid = id();
    vistos.add(qid);
    const r = { id: qid, tipo: q.tipo, texto: texto(q.texto, 120), segundos: Math.max(0, Math.round(Number(q.segundos)) || 0) };
    if (q.tipo === "opciones" || q.tipo === "trivia") {
      r.opciones = (Array.isArray(q.opciones) ? q.opciones : []).slice(0, 6).map(par);
      while (r.opciones.length < 2) r.opciones.push(par());
    }
    if (q.tipo === "trivia") {
      r.correcta = Number.isInteger(q.correcta) && q.correcta >= 0 && q.correcta < r.opciones.length ? q.correcta : 0;
    }
    if (q.tipo === "escala") {
      r.etiquetas = ["numeros", "texto", "imagenes", "ambas"].includes(q.etiquetas) ? q.etiquetas : "numeros";
      r.extremos = [0, 1].map((i) => texto(q.extremos?.[i], 24));
      r.valores = [0, 1, 2, 3, 4].map((i) => par(q.valores?.[i]));
    }
    return r;
  });
  return { id: s.id, titulo: texto(s.titulo, 60), codigo: texto(s.codigo, 20).toUpperCase(), bloqueadas: texto(s.bloqueadas, 1000), ranking: Object.hasOwn(RANKING, s.ranking) ? s.ranking : "final", fondo: /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s.fondo) ? s.fondo : "", preguntas };
}
