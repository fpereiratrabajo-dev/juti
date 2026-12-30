/** MODERACIÓN: aprueba ideas y oculta palabras. Se abre en otra pantalla, nunca en la que se proyecta. */
import { conectar, crear } from "/comun.js";
import { pedirClave, RECHAZOS, salaDeLaDireccion } from "/ingreso.js";

const $ = (id) => document.getElementById(id);
let conexion, armada;

function empezar() {
  conexion = conectar(`/ws/${encodeURIComponent(salaDeLaDireccion())}/moderador`, {
    alRecibir: pintar,
    alCortar: () => { $("aviso").hidden = false; },
    alRechazar: async (n) => {
      $("mesa").hidden = true;
      if (n === 4001) { await pedirClave(); return empezar(); }
      $("problema").textContent = RECHAZOS[n];
      $("problema").hidden = false;
    },
  });
}
function boton(texto, clase, mensaje) {
  const b = crear("button", clase, texto);
  b.onclick = () => { if (conexion.enviar(mensaje)) b.closest("li").querySelectorAll("button").forEach((x) => { x.disabled = true; }); };
  return b;
}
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
function pintar(m) {
  $("mesa").hidden = false;
  $("aviso").hidden = true;
  $("titulo").textContent = m.titulo;
  const q = m.pregunta, util = q && (q.tipo === "texto" || q.tipo === "nube");
  const nueva = util ? q.id : "nada";
  if (nueva !== armada) {
    armada = nueva;
    $("contenido").replaceChildren(crear("h1", "", util ? q.texto : "No hay nada para moderar"), crear("p", "nota"), crear("ul", "moderar"));
  }
  const nota = $("contenido").querySelector(".nota"), lista = $("contenido").querySelector("ul");
  if (!util) { nota.textContent = "Las ideas y las palabras aparecen acá cuando se abre una pregunta de texto o una nube."; return; }
  if (q.tipo === "texto") {
    nota.textContent = m.cuantos ? `${m.cuantos.toLocaleString("es-AR")} para revisar. Solo se proyectan las que apruebes.` : "No hay ideas para revisar.";
    pintarLista(lista, m.pendientes, (d) => d.de, (d) => {
      const li = crear("li");
      li.append(crear("span", "", d.t), boton("Aprobar", "principal", { tipo: "revisar", pregunta: q.id, de: d.de, estado: "aprobado" }), boton("Descartar", "suave", { tipo: "revisar", pregunta: q.id, de: d.de, estado: "descartado" }));
      return li;
    });
  } else {
    nota.textContent = m.palabras.length ? "Las palabras ocultas salen de la pantalla, pero quedan en los resultados." : "Todavía no hay palabras.";
    pintarLista(lista, m.palabras, (d) => `${d.t}|${d.oculta}`, (d) => {
      const li = crear("li");
      li.append(crear("span", d.oculta ? "tachada" : "", d.t), boton(d.oculta ? "Mostrar" : "Ocultar", "suave", { tipo: "ocultar", pregunta: q.id, palabra: d.t, oculta: !d.oculta }));
      return li;
    });
  }
}
empezar();
