/** PANTALLA DEL PRESENTADOR: es la que se proyecta. */
import { conectar, contar, crear, crearReloj, enSegundos, personas, pintarBarras, pintarEscala, pintarNube, ponerImagenes } from "/comun.js";
import { pedirClave, RECHAZOS, salaDeLaDireccion } from "/ingreso.js";

const $ = (id) => document.getElementById(id);
const pantalla = $("pantalla");
const codigo = salaDeLaDireccion();
let conexion, estado, vistaActual, frenarReloj;

function empezar() {
  conexion = conectar(`/ws/${encodeURIComponent(codigo)}/presentador`, {
    alRecibir,
    latidoMs: 15000,
    alCortar: () => { $("aviso").hidden = false; },
    alRechazar: async (n) => {
      $("escenario").hidden = true;
      if (n === 4001) { await pedirClave(); return empezar(); }
      $("problema").textContent = RECHAZOS[n];
      $("problema").hidden = false;
    },
  });
}

function alRecibir(m) {
  if (m.tipo !== "estado") return;
  estado = m;
  ponerImagenes(m, () => { vistaActual = null; alRecibir(estado); });
  $("escenario").hidden = false;
  $("aviso").hidden = true;
  $("titulo").textContent = m.titulo;
  $("codigo").textContent = codigo;
  $("direccion").textContent = location.host;
  $("avance").textContent = m.pregunta ? `Pregunta ${m.indice + 1} de ${m.total}` : "";
  $("acceso").hidden = m.fase === "espera";

  $("contador").textContent = m.fase === "abierta"
    ? `${m.pregunta.tipo === "opciones" ? contar(m.votos, "voto", "votos") : contar(m.votos, "respuesta", "respuestas")} · ${personas(m.conectados)} en la sala`
    : `${personas(m.conectados)} en la sala`;
  // Con tiempo definido no hay botón mientras corre: la ronda se cierra sola.
  $("avanzar").textContent = m.sigue;
  $("avanzar").hidden = !m.sigue;

  // La estructura se arma una vez por etapa; después solo se actualizan los números.
  const clave = `${m.fase}:${m.indice}:${m.ronda}`;
  if (clave !== vistaActual) { vistaActual = clave; armar(); }
  const previa = pantalla.querySelector(".previa-contador");
  if (previa) previa.textContent = `${personas(m.conectados)} en la sala`;
  $("contador").hidden = Boolean(previa);
  const barras = pantalla.querySelector(".barras");
  if (barras) pintarBarras(barras, m);
  const [nube, escala, tarjetas] = [".nube", ".escala", ".tarjetas"].map((c) => pantalla.querySelector(c));
  if (nube) pintarNube(nube, m.palabras);
  if (escala) pintarEscala(escala, m);
  if (tarjetas) {
    tarjetas.replaceChildren(...m.aprobados.map((t) => crear("li", "", t)));
    tarjetas.classList.toggle("muchas", m.aprobados.length > 6);
    if (!m.aprobados.length) tarjetas.append(crear("p", "vacio", "Las ideas aparecen acá a medida que se aprueban."));
  }
}

function armar() {
  frenarReloj?.();
  pantalla.className = ["abierta", "resultados", "ranking"].includes(estado.fase) ? "blanca" : "";
  const { fase, pregunta, restanteMs, duracionMs } = estado;
  $("reiniciar").hidden = fase === "espera" || fase === "fin";

  if (fase === "espera") {
    const direccion = `${location.origin}/?sala=${codigo}`;
    const caja = crear("div", "ingreso-sala");
    const qr = crear("div", "qr");
    const generador = qrcode(0, "M");
    generador.addData(direccion);
    generador.make();
    qr.innerHTML = generador.createSvgTag({ scalable: true, margin: 2 });
    const texto = crear("div");
    texto.append(crear("h1", "", "Escaneá y participá"), crear("p", "", `O entrá a ${location.host} y escribí`), crear("p", "codigo-grande", codigo), crear("p", "previa-contador"));
    caja.append(texto, qr);
    return pantalla.replaceChildren(caja);
  }
  if (fase === "fin") return pantalla.replaceChildren(crear("h1", "", "¡Gracias por participar!"));

  if (fase === "ranking") {
    const lista = crear("ol", "ranking");
    lista.append(...estado.ranking.map((j) => {
      const li = crear("li", "");
      li.append(crear("span", "puesto", String(j.puesto)), crear("span", "nombre", j.nombre), crear("span", "puntos", `${j.puntos.toLocaleString("es-AR")} puntos`), crear("span", "tardo", enSegundos(j.tiempo)));
      return li;
    }));
    return pantalla.replaceChildren(crear("h1", "", estado.final ? "Ranking final" : "Ranking parcial"), estado.ranking.length ? lista : crear("p", "vacio", "Nadie acertó todavía."));
  }
  const partes = [crear("h1", "", pregunta.texto)];
  if (fase === "abierta" && restanteMs !== null) {
    const reloj = crearReloj(restanteMs, duracionMs);
    frenarReloj = reloj.frenar;
    partes.push(reloj.caja);
  }
  partes.push({ opciones: () => crear("ul", "barras"), nube: () => crear("div", "nube"), escala: () => crear("div", "escala"), texto: () => crear("ul", "tarjetas") }[pregunta.tipo]());
  pantalla.replaceChildren(...partes);
}

const avanzar = () => estado && estado.fase !== "fin" && conexion.enviar({ tipo: "avanzar", desde: `${estado.fase}:${estado.indice}` });
$("avanzar").onclick = () => (estado.fase === "fin" ? conexion.enviar({ tipo: "reiniciar" }) : avanzar());

// Flecha derecha o AvPág: así funciona también con un control de presentaciones.
addEventListener("keydown", (e) => {
  if ($("escenario").hidden || e.repeat || !["ArrowRight", "PageDown"].includes(e.key)) return;
  e.preventDefault();
  avanzar();
});

// Volver a empezar corta la sesión en curso, por eso pide un segundo clic. Las respuestas quedan guardadas.
let confirmar;
$("reiniciar").onclick = () => {
  clearTimeout(confirmar);
  if ($("reiniciar").dataset.seguro) conexion.enviar({ tipo: "reiniciar" });
  else {
    $("reiniciar").dataset.seguro = "1";
    $("reiniciar").textContent = "Tocá de nuevo para volver a la previa";
    confirmar = setTimeout(soltar, 4000);
    return;
  }
  soltar();
};
function soltar() {
  delete $("reiniciar").dataset.seguro;
  $("reiniciar").textContent = "Volver a empezar";
}
empezar();
