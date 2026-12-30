/**
 * PRUEBA DE CARGA: simula mucha gente entrando y respondiendo. Necesita Node 22 o superior.
 *
 *   npm run carga -- https://juti.TU-CUENTA.workers.dev ENCUENTRO 3000
 *
 * Primero abrí la sesión con "Presentar". Mientras corre, avanzá las preguntas desde esa pantalla.
 * Contra la versión publicada gasta cupo real: hacela un día distinto al del evento.
 */
import { randomUUID } from "node:crypto";

const [base = "http://localhost:8787", sala = "ENCUENTRO", cantidad = "100", segundos = "5"] = process.argv.slice(2);
const n = Number(cantidad), origen = new URL(base).origin;
const m = { conectados: 0, fallidos: 0, cortados: 0, enviadas: 0, guardadas: 0, rechazadas: 0 };
const demoras = [], PALABRAS = ["Equipo", "Intenso", "Cambios", "Orgullo", "Aprendizaje"];
const azar = (x) => Math.floor(Math.random() * x);

const responder = ({ indice, pregunta: q }) => ({
  opciones: () => ({ tipo: "voto", indice, opcion: azar(q.opciones.length) }),
  escala: () => ({ tipo: "voto", indice, opcion: azar(5) }),
  nube: () => ({ tipo: "palabra", indice, palabra: PALABRAS[azar(PALABRAS.length)] }),
  texto: () => ({ tipo: "texto", indice, texto: `Idea de prueba ${azar(100000)}` }),
})[q.tipo]();

function persona(i) {
  return new Promise((listo) => {
    const ws = new WebSocket(`${origen.replace(/^http/, "ws")}/ws/${sala}/participante?v=${randomUUID()}`, { headers: { Origin: origen } });
    let salida, entro = false, paquete;
    ws.onerror = () => { if (!entro) { m.fallidos++; listo(); } };
    ws.onclose = () => { if (entro) m.cortados++; else { m.fallidos++; listo(); } };
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (!entro) { entro = true; m.conectados++; ws.send(JSON.stringify({ tipo: "apodo", apodo: `Prueba ${i}` })); listo(); }
      if (msg.tipo === "guardado") { m.guardadas++; demoras.push(performance.now() - salida); }
      if (msg.tipo === "rechazado") m.rechazadas++;
      if (msg.paquete && msg.paquete !== paquete) { paquete = msg.paquete; fetch(`${origen}/imagenes/${sala}/${paquete}`).then((r) => r.arrayBuffer()).catch(() => {}); }
      if (msg.tipo === "estado" && msg.fase === "abierta") {
        setTimeout(() => { salida = performance.now(); m.enviadas++; ws.send(JSON.stringify(responder(msg))); }, Math.random() * segundos * 1000);
      }
    };
  });
}
function informe() {
  const d = [...demoras].sort((a, b) => a - b), p = (x) => (d.length ? `${Math.round(d[Math.floor((d.length - 1) * x)])} ms` : "-");
  console.log(JSON.stringify(m), `| demora mitad: ${p(0.5)}, 95%: ${p(0.95)}, peor: ${p(1)}`);
}
for (let i = 0; i < n; i += 100) await Promise.all(Array.from({ length: Math.min(100, n - i) }, (_, j) => persona(i + j)));
if (!m.conectados) { console.log("No entró nadie. ¿Abriste la sesión con «Presentar»?"); process.exit(1); }
console.log("Entraron todos. Avanzá desde el presentador. Ctrl+C para terminar.");
setInterval(informe, 2000);
