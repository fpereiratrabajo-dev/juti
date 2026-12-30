/** PANEL: donde se cargan las sesiones y se ven los resultados. */
import { conectar, contar } from "/comun.js";
import { armarExcel } from "/excel.js";
import { pedirClave } from "/ingreso.js";
import { crearMesa } from "/mesa.js";
import { CLIMA, codigoValido, completa, duplicarPregunta, duplicarSesion, faltantes, nuevaPregunta, nuevaSesion, RANKING, TIPOS } from "/modelo.js";

const $ = (id) => document.getElementById(id);
let lista = [], sesion, elegida, datos; // sesiones, la abierta, su pregunta elegida y sus resultados

function el(etiqueta, props = {}, ...hijos) {
  const e = Object.assign(document.createElement(etiqueta), props);
  e.append(...hijos);
  return e;
}
/** Habla con el servidor. Si venció el ingreso, pide la clave y repite el pedido. */
async function pedir(ruta, method = "GET", cuerpo) {
  const r = await fetch(`/api/${ruta}`, { method, headers: cuerpo ? { "Content-Type": "application/json" } : {}, body: cuerpo && JSON.stringify(cuerpo) });
  if (r.status === 401) { await pedirClave(); return pedir(ruta, method, cuerpo); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}

// ---------- Guardado automático: espera a que dejes de escribir ----------
let reloj, enCurso = Promise.resolve(), sinGuardar = false;
function guardar() {
  sinGuardar = true;
  $("guardado").textContent = "Guardando…";
  clearTimeout(reloj);
  reloj = setTimeout(guardarYa, 1200);
  revisar();
}
function guardarYa() {
  clearTimeout(reloj);
  if (!sinGuardar) return enCurso;
  sinGuardar = false;
  const s = JSON.parse(JSON.stringify(sesion));
  // En fila: un guardado viejo nunca pisa a uno nuevo.
  return (enCurso = enCurso.then(async () => {
    try {
      await pedir(`sesiones/${s.id}`, "PUT", s);
      if (!sinGuardar && s.id === sesion.id) $("guardado").textContent = "Guardado";
      if (s.id === sesion.id) enVivo?.enviar({ tipo: "actualizar" }); // si está en la previa, toma los cambios
      return true;
    } catch (e) {
      if (s.id === sesion.id) { sinGuardar = true; $("guardado").textContent = `Sin guardar. ${e.message.includes("fetch") ? "No hay conexión." : e.message}`; }
      return false;
    }
  }));
}
addEventListener("beforeunload", (e) => { if (sinGuardar) { guardarYa(); e.preventDefault(); } });

const boton = (texto, alTocar, clase = "suave") => el("button", { type: "button", textContent: texto, className: clase, onclick: alTocar });

/** Borrar pide un segundo toque, porque no se puede deshacer. */
function conConfirmacion(b, accion) {
  const original = b.textContent;
  let reloj;
  b.onclick = () => {
    clearTimeout(reloj);
    if (b.dataset.seguro) { delete b.dataset.seguro; b.textContent = original; return accion(); }
    b.dataset.seguro = "1";
    b.textContent = "Tocá de nuevo para borrar";
    reloj = setTimeout(() => { delete b.dataset.seguro; b.textContent = original; }, 4000);
  };
  return b;
}

// ---------- Dibujo ----------
function pintarTodo() { pintarSesiones(); pintarLista(); pintarFicha(); revisar(); }
function codigoLibre(base) {
  const usados = new Set(lista.map((s) => s.codigo));
  let c = base, n = 2;
  while (usados.has(c)) c = base.slice(0, 17) + n++;
  return c;
}
async function abrir(id) {
  if (sesion && !(await guardarYa()) && sinGuardar) return; // no se pierde lo que no se pudo guardar
  sesion = await pedir(`sesiones/${id}`);
  elegida = sesion.preguntas[0]?.id;
  $("guardado").textContent = "";
  $("s-bloqueadas").value = sesion.bloqueadas;
  pintarTodo();
  pintarFondo();
  seguirEnVivo();
  await traerResultados();
}
async function sumar(nueva) {
  if (sesion && !(await guardarYa()) && sinGuardar) return;
  try {
    await pedir(`sesiones/${nueva.id}`, "PUT", nueva);
    lista.push({ id: nueva.id, codigo: nueva.codigo, titulo: nueva.titulo });
    await abrir(nueva.id);
    $("s-titulo").select();
  } catch (e) { $("guardado").textContent = e.message; }
}
function pintarSesiones() {
  $("lista-sesiones").replaceChildren(...lista.map((s) => {
    const b = boton(s.titulo || "Sin nombre", () => s.id !== sesion.id && abrir(s.id), "");
    b.setAttribute("aria-pressed", String(s.id === sesion.id));
    return b;
  }), boton("Nueva sesión", () => sumar(nuevaSesion(codigoLibre("SESION"))), "nueva"));
  if (document.activeElement !== $("s-titulo")) $("s-titulo").value = sesion.titulo;
  if (document.activeElement !== $("s-codigo")) $("s-codigo").value = sesion.codigo;
  $("s-codigo").readOnly = sesion.presentada;
  $("s-codigo").title = sesion.presentada ? "Ya se presentó con este código. Para usar otro, duplicá la sesión." : "";
}
function pintarLista() {
  // El ranking solo tiene sentido si hay alguna trivia.
  $("caja-ranking").hidden = !sesion.preguntas.some((q) => q.tipo === "trivia");
  $("s-ranking").value = sesion.ranking ?? "final";
  $("lista-preguntas").replaceChildren(...sesion.preguntas.map((q, i) => {
    const b = boton("", () => { elegida = q.id; pintarLista(); pintarFicha(); }, "");
    b.append(`${i + 1}. ${q.texto || "Sin escribir"}`, el("small", { textContent: TIPOS[q.tipo] + (faltantes(q).length ? " · Incompleta" : "") }));
    if (q.id === elegida) b.setAttribute("aria-current", "true");
    return el("li", {}, b);
  }));
}
/** Muestra qué falta y habilita o no la presentación, sin tocar los campos que se están escribiendo. */
function revisar() {
  const q = sesion.preguntas.find((x) => x.id === elegida);
  const error = !codigoValido(sesion.codigo) ? "Usá entre 3 y 20 letras o números, sin espacios ni acentos."
    : lista.some((s) => s.id !== sesion.id && s.codigo === sesion.codigo) ? "Ya hay otra sesión con este código." : "";
  $("s-error").textContent = error;
  const listaParaIr = !error && completa(sesion);
  for (const [id, pagina] of [["presentar", "presentador"], ["moderar", "moderador"]]) {
    if (listaParaIr) $(id).href = `/${pagina}?sala=${sesion.codigo}`; else $(id).removeAttribute("href");
  }
  $("bloqueo").textContent = listaParaIr || error ? "" : sesion.preguntas.length ? "Para presentarla, completá las preguntas marcadas como incompletas." : "Para presentarla, agregá al menos una pregunta.";
  if ($("q-falta") && q) $("q-falta").textContent = faltantes(q).join(" ");
}
// ---------- En vivo: controlar y moderar sin salir del panel ----------
let enVivo, codigoEnVivo;
const pintarMesa = crearMesa($("mesa"), (m) => enVivo?.enviar(m));
function seguirEnVivo() {
  const codigo = sesion.presentada ? sesion.codigo : null;
  if (codigo === codigoEnVivo) return;
  enVivo?.cerrar();
  enVivo = null;
  codigoEnVivo = codigo;
  $("en-vivo").hidden = true;
  if (!codigo) return;
  enVivo = conectar(`/ws/${codigo}/moderador`, {
    latidoMs: 15000,
    alRecibir: (m) => { $("en-vivo").hidden = false; $("corte").textContent = ""; pintarMesa(m); },
    alCortar: () => { $("corte").textContent = "Se cortó la conexión. Estamos reconectando…"; },
    alRechazar: () => { $("en-vivo").hidden = true; codigoEnVivo = null; },
  });
}

// ---------- Imagen de fondo ----------
function pintarFondo() {
  const subir = el("label", { className: "subir" }, sesion.fondo ? "Cambiar imagen" : "Subir imagen", el("input", { type: "file", accept: "image/*", ariaLabel: "Subir imagen de fondo", onchange: async (e) => {
    $("fondo-error").textContent = "";
    try { sesion.fondo = await achicar(e.target.files[0], 1600, 220_000); guardar(); pintarFondo(); }
    catch { $("fondo-error").textContent = "No pudimos leer esa imagen. Probá con un JPG o PNG."; }
  } }));
  $("fondo").replaceChildren(...(sesion.fondo ? [el("img", { src: sesion.fondo, alt: "Fondo actual", className: "fondo-chico" })] : []), subir,
    ...(sesion.fondo ? [boton("Volver al gradiente", () => { sesion.fondo = ""; guardar(); pintarFondo(); })] : []));
}
const cambio = () => { guardar(); pintarLista(); };

// ---------- Ficha de la pregunta ----------
function pintarFicha() {
  const i = sesion.preguntas.findIndex((x) => x.id === elegida), q = sesion.preguntas[i];
  if (!q) return $("ficha").replaceChildren(el("p", { className: "ayuda", textContent: "Agregá una pregunta para empezar." }));
  const texto = el("textarea", { id: "q-texto", rows: 2, maxLength: 120, value: q.texto, oninput: (e) => { q.texto = e.target.value; cambio(); } });
  const mover = (d) => {
    sesion.preguntas.splice(i + d, 0, ...sesion.preguntas.splice(i, 1));
    cambio(); pintarFicha();
  };
  const subir = boton("Subir", () => mover(-1)), bajar = boton("Bajar", () => mover(1));
  subir.disabled = i === 0;
  bajar.disabled = i === sesion.preguntas.length - 1;
  $("ficha").replaceChildren(
    el("h2", { textContent: TIPOS[q.tipo] }),
    el("label", {}, "Pregunta", texto),
    ...CAMPOS[q.tipo](q),
    el("label", {}, "Segundos para responder", el("input", { id: "q-segundos", type: "number", min: 5, max: 600, value: q.segundos || "", placeholder: "Sin límite", oninput: (e) => { q.segundos = Number(e.target.value); cambio(); } })),
    el("p", { className: "ayuda", textContent: "Con tiempo, la ronda se cierra sola al llegar a cero. Vacío, la cerrás vos." }),
    el("p", { id: "q-falta", className: "falta" }),
    el("div", { className: "fila" }, subir, bajar,
      boton("Duplicar", () => { const c = duplicarPregunta(q); sesion.preguntas.splice(i + 1, 0, c); elegida = c.id; cambio(); pintarFicha(); }),
      conConfirmacion(boton("Borrar"), () => {
        sesion.preguntas.splice(i, 1);
        elegida = (sesion.preguntas[i] ?? sesion.preguntas[i - 1])?.id;
        cambio(); pintarFicha();
      })),
  );
  revisar();
}

/** Un renglón con texto e imagen: sirve para opciones y para niveles de la escala. */
function renglon(dato, rotulo, { antes = [], conImagen = true, alQuitar } = {}) {
  const fila = el("div", { className: "item" }, ...antes,
    el("input", { type: "text", value: dato.texto, maxLength: 40, placeholder: rotulo, ariaLabel: rotulo, oninput: (e) => { dato.texto = e.target.value; cambio(); } }));
  if (conImagen) {
    if (dato.imagen) fila.append(el("img", { src: dato.imagen, alt: `Imagen de ${rotulo.toLowerCase()}` }), boton("Quitar imagen", () => { dato.imagen = ""; cambio(); pintarFicha(); }));
    else fila.append(el("label", { className: "subir" }, "Imagen", el("input", { type: "file", accept: "image/*", ariaLabel: `Subir imagen para ${rotulo.toLowerCase()}`, onchange: async (e) => {
      try { dato.imagen = await achicar(e.target.files[0]); cambio(); pintarFicha(); }
      catch { $("q-falta").textContent = "No pudimos leer esa imagen. Probá con un JPG, PNG o SVG."; }
    } })));
  }
  if (alQuitar) fila.append(boton("Quitar", alQuitar));
  return fila;
}
/** Achica la imagen antes de guardarla: en 3.000 celulares, cada kilobyte cuenta. */
async function achicar(archivo, lado = 256, maximo = Infinity) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || lado, h = img.naturalHeight || lado, r = Math.min(1, lado / Math.max(w, h));
    const lienzo = el("canvas", { width: Math.round(w * r), height: Math.round(h * r) });
    lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
    // Baja la calidad de a poco hasta que entre en el máximo.
    for (let calidad = 0.85; ; calidad -= 0.1) {
      const datos = lienzo.toDataURL("image/webp", calidad);
      if (datos.length <= maximo || calidad < 0.3) return datos;
    }
  } finally { URL.revokeObjectURL(url); }
}

function camposOpciones(q) {
  const esTrivia = q.tipo === "trivia";
  const filas = q.opciones.map((o, i) => renglon(o, `Opción ${"ABCDEF"[i]}`, {
    antes: esTrivia ? [el("input", { type: "radio", name: "correcta", checked: q.correcta === i, ariaLabel: `La opción ${"ABCDEF"[i]} es la correcta`, onchange: () => { q.correcta = i; cambio(); } })] : [],
    alQuitar: q.opciones.length > 2 ? () => {
      q.opciones.splice(i, 1);
      if (esTrivia) q.correcta = q.correcta === i ? 0 : q.correcta - (q.correcta > i ? 1 : 0);
      cambio(); pintarFicha();
    } : null,
  }));
  const partes = [el("div", {}, ...filas)];
  if (esTrivia) partes.unshift(el("p", { className: "ayuda", textContent: "Marcá con el círculo cuál es la correcta." }));
  if (q.opciones.length < 6) partes.push(el("div", { className: "fila" }, boton("Agregar opción", () => { q.opciones.push({ texto: "", imagen: "" }); cambio(); pintarFicha(); })));
  return partes;
}
const CAMPOS = {
  opciones: camposOpciones,
  trivia: camposOpciones,
  nube: () => [el("p", { className: "ayuda", textContent: "Cada persona puede mandar hasta tres palabras." })],
  texto: () => [el("p", { className: "ayuda", textContent: "Cada persona manda una idea de hasta 100 caracteres. Se proyecta recién cuando la aprobás." })],
  escala(q) {
    const tipo = el("select", { id: "q-etiquetas", onchange: (e) => { q.etiquetas = e.target.value; cambio(); pintarFicha(); } },
      ...Object.entries({ numeros: "Números del 1 al 5", texto: "Texto", imagenes: "Imágenes", ambas: "Imágenes y texto" }).map(([value, textContent]) => el("option", { value, textContent })));
    tipo.value = q.etiquetas;
    const partes = [el("label", {}, "Cómo se ve cada nivel", tipo)];
    if (q.etiquetas === "numeros") {
      partes.push(el("div", { className: "dos" }, ...["El 1 significa", "El 5 significa"].map((t, i) =>
        el("label", {}, t, el("input", { type: "text", maxLength: 24, value: q.extremos[i], oninput: (e) => { q.extremos[i] = e.target.value; cambio(); } })))));
      return partes;
    }
    const conImagen = q.etiquetas !== "texto";
    partes.push(el("div", {}, ...q.valores.map((v, i) => renglon(v, `Nivel ${i + 1}`, { conImagen }))));
    if (q.etiquetas === "imagenes") partes.push(el("p", { className: "ayuda", textContent: "El texto no se muestra, pero hace falta para los resultados y los lectores de pantalla." }));
    if (conImagen && q.valores.every((v) => !v.imagen)) partes.push(el("div", { className: "fila" }, boton("Usar íconos de clima", () => {
      q.valores.forEach((v, i) => { v.imagen = CLIMA[i].imagen; v.texto ||= CLIMA[i].texto; });
      cambio(); pintarFicha();
    })));
    return partes;
  },
};

// ---------- Resultados ----------
const fecha = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", hourCycle: "h23" });
async function traerResultados(n) {
  const id = sesion.id;
  try {
    const r = await pedir(`sesiones/${id}/resultados${n ? `/${n}` : ""}`);
    if (id !== sesion.id) return;
    datos = r;
    pintarResultados();
  } catch (e) { $("resumen").textContent = e.message; }
}
function pintarResultados() {
  const hay = datos.corridas.length > 0;
  $("acciones").hidden = !hay;
  $("resumen").textContent = hay ? `${contar(datos.participantes, "persona respondió", "personas respondieron")}.` : "Aparecen acá cuando presentes la sesión. Cada respuesta se guarda apenas llega.";
  $("corrida").replaceChildren(...datos.corridas.map((c) => el("option", { value: c.n, textContent: fecha.format(c.inicio), selected: c.n === datos.elegida })));
  $("tablas").replaceChildren(...(hay ? datos.preguntas : []).map((q) => {
    const filas = datos.resultados[q.id], total = filas.reduce((a, f) => a + f[1], 0);
    const tabla = el("table", {}, ...filas.slice(0, 8).map(([t, c, estado]) => el("tr", {}, el("td", { textContent: t }),
      el("td", { textContent: estado ?? `${c.toLocaleString("es-AR")} (${total ? Math.round((c / total) * 100) : 0}%)` }))));
    const bloque = el("div", {}, el("h3", { textContent: q.texto }), total ? tabla : el("p", { className: "ayuda", textContent: "Sin respuestas." }));
    if (filas.length > 8) bloque.append(el("p", { className: "ayuda", textContent: `Hay ${filas.length - 8} más en el Excel.` }));
    return bloque;
  }));
}
$("corrida").onchange = (e) => traerResultados(e.target.value);
$("actualizar").onclick = () => traerResultados(datos.elegida);
$("bajar").onclick = async () => {
  const nombre = `Juti ${sesion.codigo}.xlsx`;
  await traerResultados(datos.elegida); // siempre con lo último
  const url = URL.createObjectURL(armarExcel(datos, $("con-detalle").checked));
  el("a", { href: url, download: nombre }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
conConfirmacion($("borrar-corrida"), async () => {
  try { await pedir(`sesiones/${sesion.id}/resultados/${datos.elegida}`, "DELETE"); await traerResultados(); }
  catch (e) { $("resumen").textContent = e.message; }
});
// Al volver de la presentación, los resultados ya están al día.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !sesion || sinGuardar) return;
  const s = await pedir(`sesiones/${sesion.id}`).catch(() => null);
  if (s?.id === sesion.id && s.presentada !== sesion.presentada) { sesion.presentada = s.presentada; pintarSesiones(); seguirEnVivo(); }
  if (s?.id === sesion.id) traerResultados(datos?.elegida === datos?.corridas[0]?.n ? undefined : datos.elegida);
});

// ---------- Datos de la sesión ----------
$("s-titulo").oninput = (e) => { sesion.titulo = lista.find((s) => s.id === sesion.id).titulo = e.target.value; pintarSesiones(); guardar(); };
$("s-codigo").oninput = (e) => { e.target.value = sesion.codigo = lista.find((s) => s.id === sesion.id).codigo = e.target.value.toUpperCase(); guardar(); };
$("s-bloqueadas").oninput = (e) => { sesion.bloqueadas = e.target.value; guardar(); };
$("s-ranking").replaceChildren(...Object.entries(RANKING).map(([value, textContent]) => el("option", { value, textContent })));
$("s-ranking").onchange = (e) => { sesion.ranking = e.target.value; guardar(); };
$("s-duplicar").onclick = () => sumar(duplicarSesion(sesion, codigoLibre(sesion.codigo)));
conConfirmacion($("s-borrar"), async () => {
  clearTimeout(reloj);
  sinGuardar = false;
  await enCurso;
  try { await pedir(`sesiones/${sesion.id}`, "DELETE"); } catch (e) { $("guardado").textContent = e.message; return; }
  lista = lista.filter((s) => s.id !== sesion.id);
  sesion = undefined;
  enVivo?.cerrar();
  enVivo = codigoEnVivo = null;
  lista.length ? abrir(lista[0].id) : sumar(nuevaSesion("SESION"));
});
// Antes de presentar, se asegura de que lo último esté guardado.
$("presentar").onclick = async (e) => {
  if (!$("presentar").href) return;
  if (sinGuardar) {
    e.preventDefault();
    const pestaña = open("", "_blank"); // se abre ya, porque después el navegador la bloquearía
    if (!(await guardarYa()) || sinGuardar) return pestaña.close();
    pestaña.location = $("presentar").href;
  }
  sesion.presentada = true;
  pintarSesiones();
  seguirEnVivo();
};
$("salir").onclick = async () => { await guardarYa(); await pedir("salir", "POST"); location.reload(); };
$("agregar").replaceChildren(el("option", { value: "", textContent: "Elegí el tipo…" }), ...Object.entries(TIPOS).map(([value, textContent]) => el("option", { value, textContent })));
$("agregar").onchange = (e) => {
  if (!e.target.value) return;
  const q = nuevaPregunta(e.target.value);
  sesion.preguntas.push(q);
  elegida = q.id;
  e.target.value = "";
  cambio(); pintarFicha();
  $("q-texto").focus();
};

lista = await pedir("sesiones");
$("panel").hidden = false;
lista.length ? await abrir(lista[0].id) : await sumar(nuevaSesion("SESION"));
