/** MODERACIÓN en otro dispositivo. Nunca en la pantalla que se proyecta. */
import { conectar } from "/comun.js";
import { pedirClave, RECHAZOS, salaDeLaDireccion } from "/ingreso.js";
import { crearMesa } from "/mesa.js";

const $ = (id) => document.getElementById(id);
let conexion;
const pintar = crearMesa($("contenido"), (m) => conexion.enviar(m));

function empezar() {
  conexion = conectar(`/ws/${encodeURIComponent(salaDeLaDireccion())}/moderador`, {
    latidoMs: 15000,
    alRecibir: (m) => { $("mesa").hidden = false; $("aviso").hidden = true; $("titulo").textContent = m.titulo; pintar(m); },
    alCortar: () => { $("aviso").hidden = false; },
    alRechazar: async (n) => {
      $("mesa").hidden = true;
      if (n === 4001) { await pedirClave(); return empezar(); }
      $("problema").textContent = RECHAZOS[n];
      $("problema").hidden = false;
    },
  });
}
empezar();
