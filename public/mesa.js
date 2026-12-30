/** LA MESA: controla la sesión en vivo y modera. Está en el panel y también en /moderador. */
import { contar, crear, cuentaRegresiva, personas } from "/comun.js";

/** Conserva los renglones que ya estaban: si se redibujara todo, un botón podría moverse justo al tocarlo. */
function pintarLista(lista, datos, llave, crearFila) {
  const previas = new Map([...lista.children].map((li) => [li.dataset.k, li]));
  const vigentes = new Set(datos.map(llave));
  for (const [k, li] of previas) if (!vigentes.has(k)) li.remove();
  for (const d of datos) {
    if (previas.has(llave(d))) continue;
    const li = crearFila(d);
    li.dataset.k = llave(d);
    lista.append(li);
  }
}
const FASES = { espera: "Previa", abierta: "Abierta", resultados: "Cerrada", fin: "Terminada" };

/** Arma la mesa dentro de "caja" y devuelve la función que la actualiza. */
export function crearMesa(caja, enviar) {
  const estado = crear("p", "mesa-estado"), titulo = crear("h3"), controles = crear("div", "fila"), avanzar = crear("button", "fuerte"), reiniciar = crear("button", "suave", "Volver a empezar"), solo = crear("span", "nota");
  const nota = crear("p", "nota"), lista = crear("ul", "moderar"), subtitulo = crear("h4", "", "En la pantalla"), publicadas = crear("ul", "moderar");
  controles.append(avanzar, solo, reiniciar);
  caja.replaceChildren(estado, titulo, controles, nota, lista, subtitulo, publicadas);
  let m, frenar, ronda, seguro;

  avanzar.onclick = () => enviar(m.fase === "fin" ? { tipo: "reiniciar" } : { tipo: "avanzar", desde: `${m.fase}:${m.indice}` });
  // Corta la sesión en curso, por eso pide un segundo toque.
  reiniciar.onclick = () => {
    if (seguro) { soltar(); return enviar({ tipo: "reiniciar" }); }
    reiniciar.textContent = "Tocá de nuevo para volver a la previa";
    seguro = setTimeout(soltar, 4000);
  };
  function soltar() { clearTimeout(seguro); seguro = null; reiniciar.textContent = "Volver a empezar"; }
  function boton(texto, clase, mensaje) {
    const b = crear("button", clase, texto);
    b.onclick = () => { if (enviar({ ...mensaje, pregunta: m.pregunta.id })) b.closest("li").querySelectorAll("button").forEach((x) => { x.disabled = true; }); };
    return b;
  }
  const fila = (texto, clase, ...botones) => { const li = crear("li"); li.append(crear("span", clase, texto), ...botones); return li; };

  return (nuevo) => {
    m = nuevo;
    const q = m.pregunta;
    const partes = [m.fase === "ranking" ? (m.final ? "Ranking final" : "Ranking parcial") : FASES[m.fase]];
    if (q) partes.unshift(`Pregunta ${m.indice + 1} de ${m.total}`);
    if (q) partes.push(contar(m.votos, "respuesta", "respuestas"));
    estado.textContent = [...partes, `${personas(m.conectados)} en la sala`].join(" · ");
    titulo.textContent = q?.texto ?? m.titulo;
    avanzar.textContent = m.sigue;
    avanzar.hidden = !m.sigue;
    reiniciar.hidden = m.fase === "espera" || m.fase === "fin";
    frenar?.();
    frenar = null;
    solo.textContent = "";
    if (m.fase === "abierta" && m.restanteMs !== null) frenar = cuentaRegresiva(m.restanteMs, (s) => { solo.textContent = `Se cierra sola en ${s} s`; });

    if (m.ronda !== ronda) { ronda = m.ronda; lista.replaceChildren(); publicadas.replaceChildren(); }
    subtitulo.hidden = !m.aprobados?.length;
    nota.textContent = "";
    if (q?.tipo === "texto") {
      nota.textContent = m.cuantos ? `${m.cuantos.toLocaleString("es-AR")} para revisar. Solo se proyectan las que apruebes.` : "No hay ideas para revisar.";
      pintarLista(lista, m.pendientes, (d) => d.de, (d) => fila(d.t, "", boton("Aprobar", "fuerte", { tipo: "revisar", de: d.de, estado: "aprobado" }), boton("Descartar", "suave", { tipo: "revisar", de: d.de, estado: "descartado" })));
      pintarLista(publicadas, m.aprobados, (d) => d.de, (d) => fila(d.t, "", boton("Quitar", "suave", { tipo: "revisar", de: d.de, estado: "descartado" })));
    } else if (q?.tipo === "nube") {
      nota.textContent = m.palabras.length ? "Las palabras ocultas salen de la pantalla, pero quedan en los resultados." : "Todavía no hay palabras.";
      pintarLista(lista, m.palabras, (d) => `${d.t}|${d.oculta}`, (d) => fila(d.t, d.oculta ? "tachada" : "", boton(d.oculta ? "Mostrar" : "Ocultar", "suave", { tipo: "ocultar", palabra: d.t, oculta: !d.oculta })));
    } else { lista.replaceChildren(); publicadas.replaceChildren(); }
  };
}
