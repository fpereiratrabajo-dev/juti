/** VISTA DE CELULAR */
import { conectar, crear, crearReloj, enSegundos, etiquetaValor, LETRAS, miniatura, pintarBarras, pintarEscala, pintarNube, ponerImagenes } from "/comun.js";

const $ = (id) => document.getElementById(id);
const pantalla = $("pantalla");
const MAX_PALABRAS = 3;
let conexion, estado, mio, frenarReloj, aviso = "";

// Guarda algo en este navegador. En navegación privada estricta puede fallar: ahí vale solo para esta visita.
const memoria = {};
function recordar(k, v) {
  if (v !== undefined) { memoria[k] = v; try { localStorage.setItem(k, v); } catch { /* queda en memoria */ } }
  try { return localStorage.getItem(k) ?? memoria[k] ?? null; } catch { return memoria[k] ?? null; }
}
/** Número al azar que identifica a este navegador. No guarda ningún dato personal. */
function identificador() {
  const previo = recordar("votante");
  if (previo) return previo;
  const h = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return recordar("votante", `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
}

function formulario({ titulo, detalle, campo, error, boton, alEnviar, extra }) {
  const form = crear("form", "tarjeta"), etiqueta = crear("label", "", titulo), input = crear("input");
  Object.assign(input, { id: "campo", autocomplete: "off", ...campo });
  etiqueta.htmlFor = "campo";
  form.append(etiqueta);
  if (detalle) form.append(crear("p", "nota", detalle));
  form.append(input);
  if (error) form.append(crear("p", "error", error));
  form.append(crear("button", "principal", boton), ...(extra ? [extra] : []));
  form.onsubmit = (e) => { e.preventDefault(); alEnviar(input.value.trim()); };
  pantalla.replaceChildren(form);
}
function pedirCodigo(error) {
  formulario({ titulo: "Escribí el código de la sala", boton: "Entrar", error, campo: { required: true, maxLength: 20, autocapitalize: "characters" }, alEnviar: entrar });
}
function entrar(codigo) {
  mensaje("Entrando a la sala…", "");
  conexion = conectar(`/ws/${encodeURIComponent(codigo)}/participante?v=${identificador()}`, {
    alRecibir,
    alCortar: () => { $("aviso").hidden = false; },
    alRechazar: () => { $("aviso").hidden = true; pedirCodigo("Esa sala no existe o todavía no abrió. Revisá el código que está en la pantalla."); },
  });
}
/** El apodo es opcional y se pide una vez por presentación, solo si hay trivia. */
const claveApodo = () => `apodo:${estado.codigo}:${estado.corrida}`;
function pedirApodo(error) {
  const sin = crear("button", "secundario", "Entrar sin apodo");
  sin.type = "button";
  sin.onclick = () => { recordar(claveApodo(), ""); pintar(); };
  formulario({
    titulo: "Elegí un apodo", detalle: "Es opcional y solo aparece en el ranking de la trivia.", boton: "Entrar", error, extra: sin,
    campo: { maxLength: 16, value: recordar("apodo") ?? "" },
    alEnviar: (v) => { if (!v) sin.click(); else { recordar("apodo", v); conexion.enviar({ tipo: "apodo", apodo: v }); } },
  });
}

function alRecibir(m) {
  $("aviso").hidden = true;
  if (m.tipo === "apodo") {
    if (!m.ok) return pedirApodo("Ese apodo no se puede usar. Probá con otro.");
    recordar(claveApodo(), "si");
    return pintar();
  }
  aviso = "";
  if (m.tipo === "estado") {
    if (m.mio) mio = m.mio;
    else if (m.ronda !== estado?.ronda) mio = { voto: null, palabras: [], texto: null };
    // Mientras se elige el apodo no se redibuja, para no borrar lo que está escribiendo.
    const escribiendo = estado && m.ronda === estado.ronda && m.fase === estado.fase && ($("palabra")?.value || $("idea")?.value);
    const eligiendo = $("campo") && estado && m.corrida === estado.corrida;
    estado = m;
    if (eligiendo || escribiendo) return;
  } else {
    if (m.indice !== estado.indice) return;
    if (m.mio) mio = m.mio;
    if (m.motivo === "tarde") { mio = { ...mio, voto: null }; aviso = "Tu respuesta llegó cuando la ronda ya estaba cerrada."; }
    if (m.motivo === "palabra") aviso = "Esa palabra no se puede mostrar. Probá con otra.";
  }
  pintar();
}

function pintar() {
  frenarReloj?.();
  const { fase, titulo, indice, total } = estado;
  $("titulo").textContent = titulo;
  document.title = titulo;
  if (fase === "fin") { $("avance").textContent = ""; return mensaje("¡Gracias por participar!", "Ya podés cerrar esta página."); }
  ponerImagenes(estado, () => { if (["opciones", "escala"].includes(estado.pregunta?.tipo) && !$("campo")) pintar(); });
  if (estado.pideApodo && recordar(claveApodo()) === null) return pedirApodo();
  const { pregunta } = estado;
  $("avance").textContent = pregunta ? `${indice + 1} de ${total}` : "";
  if (fase === "espera") return mensaje("Ya estás adentro", "La primera pregunta aparece acá cuando arranque la sesión. Tus respuestas se guardan con un número, sin tu nombre.");
  if (fase === "ranking") return pintarRanking();
  const partes = fase === "abierta" ? ABIERTA[pregunta.tipo]() : CERRADA[pregunta.tipo]();
  if (fase === "abierta" && estado.restanteMs !== null) {
    // Si se vuelve a dibujar después de responder, el tiempo sigue desde donde estaba.
    estado.fin ??= performance.now() + estado.restanteMs;
    const reloj = crearReloj(estado.fin - performance.now(), estado.duracionMs);
    frenarReloj = reloj.frenar;
    partes.unshift(reloj.caja);
  }
  const escribiendo = document.activeElement?.id === "palabra";
  pantalla.replaceChildren(crear("h1", "", pregunta.texto), ...partes);
  if (escribiendo) $("palabra")?.focus();
}
const nota = (t) => { const p = crear("p", "nota", t); p.setAttribute("role", "status"); return p; };
const votar = (opcion) => { if (conexion.enviar({ tipo: "voto", indice: estado.indice, opcion })) { mio.voto = opcion; aviso = ""; pintar(); } };

const ABIERTA = {
  opciones() {
    const lista = crear("div", "opciones");
    estado.pregunta.opciones.forEach((texto, i) => {
      const b = crear("button", `opcion op${i}`);
      b.append(crear("span", "letra", LETRAS[i]), ...miniatura(estado.pregunta, i), crear("span", "", texto));
      b.disabled = mio.voto !== null;
      b.setAttribute("aria-pressed", String(mio.voto === i));
      b.onclick = () => votar(i);
      lista.append(b);
    });
    return [lista, nota(aviso || (mio.voto === null ? "Elegí una opción." : "Listo, tu voto quedó registrado."))];
  },
  escala() {
    const { valores } = estado.pregunta, enLista = valores && !valores[0].ocultarTexto;
    const fila = crear("div", enLista ? "valores lista" : "valores"), puntas = crear("div", "puntas");
    for (let i = 0; i < 5; i++) {
      const b = crear("button");
      b.append(etiquetaValor(estado.pregunta, i));
      b.disabled = mio.voto !== null;
      b.setAttribute("aria-pressed", String(mio.voto === i));
      b.onclick = () => votar(i);
      fila.append(b);
    }
    if (!valores) puntas.append(...estado.pregunta.extremos.map((t) => crear("span", "", t)));
    return [fila, puntas, nota(aviso || (mio.voto === null ? valores ? "Elegí una opción." : "Elegí un número." : "Listo, tu respuesta quedó registrada."))];
  },
  nube() {
    const quedan = MAX_PALABRAS - mio.palabras.length, partes = [];
    if (quedan) {
      const form = crear("form", "envio"), input = crear("input");
      Object.assign(input, { id: "palabra", maxLength: 18, required: true, autocomplete: "off", placeholder: "Una palabra" });
      input.setAttribute("aria-label", "Tu palabra");
      form.append(input, crear("button", "principal", "Enviar"));
      form.onsubmit = (e) => {
        e.preventDefault();
        const palabra = input.value.trim().split(/\s+/)[0].replace(/[^\p{L}\p{N}'-]/gu, "");
        if (palabra) conexion.enviar({ tipo: "palabra", indice: estado.indice, palabra });
      };
      partes.push(form);
    }
    const enviadas = crear("div", "enviadas");
    enviadas.append(...mio.palabras.map((p) => crear("span", "", p)));
    return [...partes, enviadas, nota(aviso || (quedan === 0 ? "Listo, mandaste las tres." : quedan === MAX_PALABRAS ? "Podés mandar hasta tres." : `Te ${quedan === 1 ? "queda una" : "quedan dos"}.`))];
  },
  texto() {
    if (mio.texto) {
      const cita = crear("div", "enviadas");
      cita.append(crear("span", "", mio.texto.t));
      return [cita, nota({ pendiente: "Tu idea está en revisión.", aprobado: "¡Tu idea ya está en la pantalla!", descartado: "Tu idea no se va a mostrar en la pantalla." }[mio.texto.estado])];
    }
    const form = crear("form", "envio"), area = crear("textarea");
    Object.assign(area, { id: "idea", maxLength: 100, required: true, rows: 4, placeholder: "Contala en una frase" });
    area.setAttribute("aria-label", "Tu idea");
    form.append(area, crear("button", "principal", "Enviar"));
    form.onsubmit = (e) => {
      e.preventDefault();
      const t = area.value.trim();
      if (!t) return;
      conexion.enviar({ tipo: "texto", indice: estado.indice, texto: t });
    };
    return [form, nota(aviso || "Hasta 100 caracteres. Se revisa antes de mostrarse.")];
  },
};
const CERRADA = {
  opciones() {
    const { correcta } = estado, lista = crear("ul", "barras");
    let texto = mio.voto === null ? "Esta vez no votaste." : "Estos son los resultados.";
    if (Number.isInteger(correcta) && mio.voto !== null) texto = mio.voto === correcta ? "¡Bien ahí! Acertaste." : "Esta vez no fue.";
    pintarBarras(lista, { ...estado, miVoto: mio.voto });
    return [nota(texto), lista];
  },
  escala() {
    const caja = crear("div", "escala");
    pintarEscala(caja, estado, mio.voto);
    return [nota(mio.voto === null ? "Esta vez no respondiste." : `Elegiste ${estado.pregunta.valores?.[mio.voto].texto ?? mio.voto + 1}.`), caja];
  },
  nube() {
    const caja = crear("div", "nube");
    pintarNube(caja, estado.palabras);
    return [caja];
  },
  texto() {
    if (!estado.aprobados.length) return [nota("Se cerró la ronda.")];
    const lista = crear("ul", "tarjetas");
    lista.append(...estado.aprobados.map((t) => crear("li", "", t)));
    return [nota("Se cerró la ronda. Estas son algunas de las ideas."), lista];
  },
};
function pintarRanking() {
  const { puesto, puntos, jugadores, tiempo } = estado.miPuesto;
  const caja = crear("div", "tarjeta");
  if (!puntos) caja.append(crear("h1", "", "Todavía no sumaste puntos"), crear("p", "", "Cada acierto suma 100 puntos. Si hay empate, gana quien respondió más rápido."));
  else caja.append(crear("p", "", estado.final ? "Terminaste en el puesto" : "Por ahora vas en el puesto"), crear("p", "puesto-grande", puesto.toLocaleString("es-AR")), crear("p", "", `de ${jugadores.toLocaleString("es-AR")}, con ${puntos.toLocaleString("es-AR")} puntos en ${enSegundos(tiempo)}`));
  pantalla.replaceChildren(caja);
}
function mensaje(titulo, detalle) {
  const caja = crear("div", "tarjeta");
  caja.append(crear("h1", "", titulo), crear("p", "", detalle));
  pantalla.replaceChildren(caja);
}

const sala = new URLSearchParams(location.search).get("sala")?.trim();
sala ? entrar(sala) : pedirCodigo();
