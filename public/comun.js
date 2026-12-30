/** Lo que comparten la vista de celular y la del presentador. */

export const LETRAS = ["A", "B", "C", "D", "E", "F"];

/** Crea un elemento. Usa textContent, así ningún texto se interpreta como código. */
export function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

/**
 * Conexión que se recupera sola.
 * Cada reintento espera más y suma un tiempo al azar: si se corta el wifi de todo
 * un auditorio, 3.000 celulares no vuelven a entrar en el mismo instante.
 */
export function conectar(ruta, { alAbrir, alRecibir, alCortar, alRechazar }) {
  let ws, latido, intentos = 0, terminado = false;

  function abrir() {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${ruta}`);
    ws.onopen = () => {
      latido = setInterval(() => ws.readyState === 1 && ws.send("ping"), 40000);
      alAbrir?.();
    };
    ws.onmessage = ({ data }) => {
      intentos = 0;
      if (data !== "pong") alRecibir(JSON.parse(data));
    };
    ws.onclose = ({ code }) => {
      clearInterval(latido);
      if (terminado) return;
      if (code >= 4001 && code <= 4006) { terminado = true; return alRechazar(code); }
      alCortar?.();
      const espera = Math.min(15000, 1000 * 2 ** intentos++);
      setTimeout(abrir, espera / 2 + Math.random() * espera);
    };
  }
  abrir();

  return { enviar: (m) => ws.readyState === 1 && (ws.send(JSON.stringify(m)), true) };
}

/** Cuenta regresiva. Devuelve una función para frenarla. */
export function cuentaRegresiva(ms, alCambiar) {
  const fin = performance.now() + ms;
  const paso = () => alCambiar(Math.max(0, Math.ceil((fin - performance.now()) / 1000)));
  paso();
  const id = setInterval(paso, 250);
  return () => clearInterval(id);
}

/**
 * Pone las imágenes en la pregunta. Vienen en un paquete aparte, que se baja una sola vez.
 * Si todavía no llegó, muestra la pregunta sin imágenes y avisa cuando estén.
 */
const paquetes = {};
export function ponerImagenes(m, alLlegar) {
  if (!m.paquete) return;
  const guardado = paquetes[m.paquete];
  if (!guardado) {
    paquetes[m.paquete] = "bajando";
    fetch(`/imagenes/${m.codigo}/${m.paquete}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((p) => { paquetes[m.paquete] = p; alLlegar(); })
      .catch(() => { delete paquetes[m.paquete]; }); // se vuelve a intentar con el próximo cambio
  }
  const lista = typeof guardado === "object" && m.pregunta && guardado[m.pregunta.id];
  if (!lista) return;
  if (m.pregunta.valores) m.pregunta.valores.forEach((v, i) => { v.imagen = lista[i]; });
  else if (m.pregunta.opciones) m.pregunta.imagenes = lista;
}

/** Barras de resultados. Se actualizan en el lugar para que la transición se vea. */
export function pintarBarras(contenedor, { pregunta, resultados, correcta, miVoto }) {
  if (contenedor.dataset.pregunta !== pregunta.texto) {
    contenedor.dataset.pregunta = pregunta.texto;
    contenedor.replaceChildren(...pregunta.opciones.map((texto, i) => {
      const fila = crear("li", `barra op${i}`);
      const linea = crear("div", "barra-linea");
      linea.append(crear("span", "letra", LETRAS[i]), ...miniatura(pregunta, i), crear("span", "barra-texto", texto), crear("span", "barra-valor"));
      const pista = crear("div", "pista");
      pista.append(crear("div", "relleno"));
      fila.append(linea, pista);
      return fila;
    }));
  }
  const total = resultados?.reduce((a, b) => a + b, 0) ?? 0;
  [...contenedor.children].forEach((fila, i) => {
    const pct = total ? Math.round((resultados[i] / total) * 100) : 0;
    fila.querySelector(".relleno").style.width = `${pct}%`;
    let nota = resultados ? `${pct}%` : "";
    if (correcta === i) nota += " · Correcta";
    if (miVoto === i) nota += " · Tu voto";
    fila.querySelector(".barra-valor").textContent = nota;
    fila.classList.toggle("apagada", Number.isInteger(correcta) && correcta !== i);
  });
}

/** Nube: el tamaño de cada palabra depende de cuántas personas la mandaron. */
export function pintarNube(caja, palabras) {
  const max = Math.max(1, ...palabras.map((p) => p.n));
  const previas = new Map([...caja.children].map((el) => [el.dataset.p, el]));
  for (const [t, el] of previas) if (!palabras.some((p) => p.t === t)) el.remove(); // las que ocultó la moderación
  palabras.forEach((p, i) => {
    let el = previas.get(p.t);
    if (!el) {
      el = crear("span", `palabra op${i % 6}`, p.t);
      el.dataset.p = p.t;
      caja.append(el);
    }
    el.classList.toggle("mia", Boolean(p.mia));
    el.style.fontSize = `${(0.9 + 2.5 * Math.sqrt(p.n / max)).toFixed(2)}em`;
  });
}

/** Imagen opcional de una respuesta. */
export function miniatura(pregunta, i) {
  if (!pregunta.imagenes?.[i]) return [];
  const img = crear("img", "miniatura");
  img.src = pregunta.imagenes[i];
  img.alt = "";
  return [img];
}

/** Etiqueta de un valor de la escala: número, imagen, texto o imagen con texto. */
export function etiquetaValor(pregunta, i) {
  const { imagen, texto, ocultarTexto } = pregunta.valores?.[i] ?? {}, caja = crear("span", "valor");
  if (imagen) {
    const img = crear("img");
    img.src = imagen;
    img.alt = ocultarTexto ? texto : ""; // sin texto a la vista, la imagen se describe para lectores de pantalla
    caja.append(img);
  }
  if (!imagen || !ocultarTexto) caja.append(crear("b", "", texto ?? String(i + 1)));
  return caja;
}

/** Escala: promedio en grande y cuántas personas eligieron cada valor. */
export function pintarEscala(caja, { pregunta, resultados }, mio) {
  const total = resultados.reduce((a, b) => a + b, 0);
  const promedio = total ? resultados.reduce((a, n, i) => a + n * (i + 1), 0) / total : null;
  if (!caja.children.length) {
    const izq = crear("div", "promedio"), der = crear("div", "columnas");
    izq.append(crear("strong"), crear("span", "", "promedio, de 1 a 5"));
    resultados.forEach((_, i) => {
      const col = crear("div", "columna"), tubo = crear("div", "tubo");
      tubo.append(crear("div", "nivel"));
      col.append(crear("span", "pct"), tubo, etiquetaValor(pregunta, i));
      der.append(col);
    });
    const puntas = crear("div", "puntas");
    if (!pregunta.valores) puntas.append(...pregunta.extremos.map((t) => crear("span", "", t)));
    const lado = crear("div", "lado");
    lado.append(der, puntas);
    caja.append(izq, lado);
  }
  caja.querySelector("strong").textContent = promedio === null ? "–" : promedio.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  caja.querySelectorAll(".columna").forEach((col, i) => {
    const pct = total ? Math.round((resultados[i] / total) * 100) : 0;
    col.querySelector(".pct").textContent = `${pct}%`;
    col.querySelector(".nivel").style.height = `${pct}%`;
    col.classList.toggle("mia", mio === i);
  });
}
