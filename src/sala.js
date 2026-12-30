/**
 * LA SALA: el servidor de una sesión en vivo. Hay una por código.
 *
 * Recorrido:  espera → abierta → resultados → (ranking parcial, si quedan más trivias) → abierta → ... → ranking final → fin
 *
 * Tres decisiones que la mantienen dentro del plan gratuito:
 *  1. Hibernación: si nadie hace nada, la sala "se duerme" sin cortar las conexiones.
 *     Al dormirse pierde la memoria, por eso todo lo importante se guarda en disco.
 *  2. Las respuestas se muestran agrupadas, como mucho una vez por segundo, y solo a presentador y moderación.
 *  3. Las imágenes viajan aparte, en un paquete que cada celular baja una sola vez.
 *
 * Cada vez que se presenta una sesión es una "corrida". Volver a empezar abre otra y no borra la anterior.
 */
import { DurableObject } from "cloudflare:workers";
import { bloqueada, clavePalabra } from "./filtro.js";
import { cerrarCon } from "./acceso.js";
import { rankingDe } from "../public/modelo.js";

const ESPERA_RESUMEN_MS = 1000;
const TOLERANCIA_MS = 1500; // margen para la respuesta que salió justo antes del cierre
const MAX_PALABRAS = 3;
const PUNTOS = 100; // por cada trivia acertada; los empates los define el tiempo
const MAX_IDEAS = 9; // las que entran en la pantalla
const INICIAL = { corrida: 1, fase: "espera", indice: -1, cierraEn: null };
const ESTADOS = { aprobado: "Aprobada", descartado: "Descartada", pendiente: "Sin revisar" };

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.kv = ctx.storage.kv;
    this.sesion = this.kv.get("sesion") ?? null; // la copia que se está presentando
    this.estado = (this.sesion && this.kv.get("estado")) ?? { ...INICIAL };
    if (this.sesion) this.crearTablas();
    this.ronda = null;   // resumen en memoria de la pregunta actual; se rehace desde el disco
    this.tabla = null;   // ranking en memoria
    this.pendiente = null;
    // Mantiene viva la conexión sin despertar a la sala.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  crearTablas() {
    // La clave primaria impide que un mismo navegador responda dos veces lo mismo.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS respuestas (
        corrida INTEGER, pregunta TEXT, participante TEXT, n INTEGER,
        valor TEXT NOT NULL, estado TEXT, orden INTEGER, puntos INTEGER, momento INTEGER NOT NULL,
        PRIMARY KEY (corrida, pregunta, participante, n)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS apodos (corrida INTEGER, participante TEXT, apodo TEXT NOT NULL, PRIMARY KEY (corrida, participante)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS corridas (n INTEGER PRIMARY KEY, inicio INTEGER NOT NULL, preguntas TEXT NOT NULL);
    `);
    // Las salas creadas con la primera versión no tenían el tiempo de respuesta.
    const columnas = this.sql.exec("SELECT name FROM pragma_table_info('respuestas')").toArray();
    if (!columnas.some((c) => c.name === "tiempo")) this.sql.exec("ALTER TABLE respuestas ADD COLUMN tiempo INTEGER");
  }

  // ---------- Conexiones ----------

  async fetch(request) {
    const url = new URL(request.url), [, , crudo, rol] = url.pathname.split("/");
    if (rol !== "participante") {
      const error = await this.cargar(crudo.toUpperCase());
      if (error) return cerrarCon(error);
    }
    if (!this.sesion) return cerrarCon(4004); // no existe, o el presentador todavía no la abrió

    const participante = url.searchParams.get("v") ?? "";
    if (rol === "participante" && !/^[a-f0-9-]{36}$/.test(participante)) return new Response("Falta el identificador.", { status: 400 });

    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor, rol === "participante" ? [rol, participante] : [rol]);
    servidor.serializeAttachment({ rol, participante });
    if (rol === "presentador") this.enviar(servidor, this.vistaPresentador());
    if (rol === "moderador") this.enviar(servidor, this.vistaModerador());
    if (rol === "participante") {
      this.enviar(servidor, this.vistaParticipante(participante));
      this.programarResumen();
    }
    return new Response(null, { status: 101, webSocket: cliente });
  }

  /** Trae la última versión del panel. Con una sesión en curso no cambia nada, para no mezclar preguntas. */
  async cargar(codigo) {
    if (this.sesion && this.estado.fase !== "espera") return 0;
    const { error, sesion } = await this.env.PANEL.get(this.env.PANEL.idFromName("panel")).paraPresentar(codigo);
    if (this.sesion && this.estado.fase !== "espera") return 0; // arrancó mientras esperábamos
    if (error) return error;
    if (this.sesion?.version === sesion.version) return 0;
    const conImagenes = Boolean(sesion.fondo) || sesion.preguntas.some((q) => [...(q.opciones ?? []), ...(q.valores ?? [])].some((o) => o.imagen));
    this.sesion = { ...sesion, paquete: conImagenes ? crypto.randomUUID().replaceAll("-", "") : null };
    this.crearTablas();
    this.kv.put("sesion", this.sesion);
    this.kv.put("estado", this.estado);
    this.difundir();
    return 0;
  }

  webSocketMessage(ws, crudo) {
    if (typeof crudo !== "string" || crudo.length > 1000 || !this.sesion) return;
    let m;
    try { m = JSON.parse(crudo); } catch { return; }
    if (!m || typeof m !== "object") return;
    const { rol, participante } = ws.deserializeAttachment();
    // Quien vuelve a la página o sospecha que se perdió algo, pide cómo está todo ahora.
    if (m.tipo === "estado") return this.enviar(ws, rol === "presentador" ? this.vistaPresentador() : rol === "moderador" ? this.vistaModerador() : this.vistaParticipante(participante));
    if (rol === "participante") return this.recibir(ws, participante, m);
    if (m.tipo === "revisar" || m.tipo === "ocultar") return this.moderar(m);
    if (m.tipo === "actualizar") return this.cargar(this.sesion.codigo);
    if (m.tipo === "avanzar") this.avanzar(m.desde);
    if (m.tipo === "reiniciar") return this.reiniciar();
  }
  webSocketClose() { this.programarResumen(); }
  webSocketError() { this.programarResumen(); }

  // ---------- Respuestas ----------

  get pregunta() { return this.sesion?.preguntas[this.estado.indice]; }

  recibir(ws, participante, m) {
    if (m.tipo === "apodo") return this.anotarApodo(ws, participante, m.apodo);

    const q = this.pregunta, { fase, indice, cierraEn } = this.estado;
    const aTiempo = !cierraEn || Date.now() <= cierraEn + TOLERANCIA_MS;
    if (fase !== "abierta" || m.indice !== indice || !aTiempo) return this.enviar(ws, { tipo: "rechazado", indice: m.indice, motivo: "tarde" });
    const r = this.obtenerRonda(); // antes de guardar, para no contar esta respuesta dos veces

    if (m.tipo === "voto" && ["opciones", "trivia", "escala"].includes(q.tipo)) {
      const cantidad = q.tipo === "escala" ? 5 : q.opciones.length;
      if (!Number.isInteger(m.opcion) || m.opcion < 0 || m.opcion >= cantidad) return;
      const puntos = q.tipo !== "trivia" ? null : m.opcion === q.correcta ? PUNTOS : 0;
      if (this.guardar(participante, 0, String(m.opcion), { puntos })) { r.conteo[m.opcion]++; r.total++; }
    } else if (m.tipo === "palabra" && q.tipo === "nube") {
      const palabra = String(m.palabra ?? "").trim();
      if (!/^[\p{L}\p{N}][\p{L}\p{N}'-]{0,17}$/u.test(palabra) || bloqueada(palabra, this.sesion.bloqueadas)) {
        return this.enviar(ws, { tipo: "rechazado", indice, motivo: "palabra", mio: this.respuestasDe(participante) });
      }
      const n = this.respuestasDe(participante).palabras.length;
      if (n < MAX_PALABRAS && this.guardar(participante, n, palabra)) { this.sumarPalabra(r, palabra); r.total++; }
    } else if (m.tipo === "texto" && q.tipo === "texto") {
      const texto = String(m.texto ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
      if (texto && this.guardar(participante, 0, texto, { estado: "pendiente" })) { r.textos.set(participante, { t: texto, estado: "pendiente" }); r.total++; }
    } else return;

    // Devolvemos lo que quedó guardado: si ya había respondido, vale la primera respuesta.
    this.enviar(ws, { tipo: "guardado", indice, mio: this.respuestasDe(participante) });
    this.programarResumen();
  }

  guardar(participante, n, valor, { estado = null, puntos = null } = {}) {
    return this.sql.exec("INSERT INTO respuestas (corrida, pregunta, participante, n, valor, estado, puntos, momento, tiempo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING n",
      this.estado.corrida, this.pregunta.id, participante, n, valor, estado, puntos, Date.now(), this.estado.abiertaEn ? Date.now() - this.estado.abiertaEn : null).toArray().length === 1;
  }
  respuestasDe(participante) {
    const mio = { voto: null, palabras: [], texto: null }, q = this.pregunta;
    if (!q) return mio;
    for (const f of this.sql.exec("SELECT valor, estado FROM respuestas WHERE corrida = ? AND pregunta = ? AND participante = ? ORDER BY n", this.estado.corrida, q.id, participante)) {
      if (q.tipo === "nube") mio.palabras.push(f.valor);
      else if (q.tipo === "texto") mio.texto = { t: f.valor, estado: f.estado };
      else mio.voto = Number(f.valor);
    }
    return mio;
  }
  anotarApodo(ws, participante, crudo) {
    const apodo = String(crudo ?? "").replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 16);
    if (!apodo || bloqueada(apodo, this.sesion.bloqueadas)) return this.enviar(ws, { tipo: "apodo", ok: false });
    this.sql.exec("INSERT INTO apodos VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET apodo = excluded.apodo", this.estado.corrida, participante, apodo);
    this.enviar(ws, { tipo: "apodo", ok: true });
  }

  sumarPalabra(r, palabra) {
    const k = clavePalabra(palabra), p = r.palabras.get(k);
    if (p) p.n++;
    else r.palabras.set(k, { t: palabra[0].toUpperCase() + palabra.slice(1).toLowerCase(), n: 1 });
  }
  /** Resumen de la pregunta actual. Vive en memoria y se rehace desde el disco cuando la sala despierta. */
  obtenerRonda() {
    if (this.ronda) return this.ronda;
    const q = this.pregunta, r = { conteo: new Array(q?.tipo === "escala" ? 5 : q?.opciones?.length ?? 0).fill(0), palabras: new Map(), textos: new Map(), total: 0, ocultas: new Set() };
    if (q) {
      r.ocultas = new Set(this.kv.get(this.llaveOcultas()) ?? []);
      for (const f of this.sql.exec("SELECT participante, valor, estado, orden FROM respuestas WHERE corrida = ? AND pregunta = ?", this.estado.corrida, q.id)) {
        r.total++;
        if (q.tipo === "nube") this.sumarPalabra(r, f.valor);
        else if (q.tipo === "texto") r.textos.set(f.participante, { t: f.valor, estado: f.estado, orden: f.orden });
        else r.conteo[Number(f.valor)]++;
      }
    }
    return (this.ronda = r);
  }
  llaveOcultas() { return `ocultas:${this.estado.corrida}:${this.pregunta.id}`; }

  // ---------- Moderación ----------

  moderar(m) {
    const q = this.pregunta;
    if (!q || m.pregunta !== q.id) return;
    const r = this.obtenerRonda();
    if (m.tipo === "revisar" && q.tipo === "texto" && (m.estado === "aprobado" || m.estado === "descartado")) {
      const t = r.textos.get(m.de);
      if (!t || t.estado === m.estado) return this.avisar(); // ya lo resolvió otra persona
      t.estado = m.estado;
      t.orden = Date.now();
      this.sql.exec("UPDATE respuestas SET estado = ?, orden = ? WHERE corrida = ? AND pregunta = ? AND participante = ? AND n = 0", t.estado, t.orden, this.estado.corrida, q.id, m.de);
      for (const ws of this.ctx.getWebSockets(m.de)) this.enviar(ws, { tipo: "guardado", indice: this.estado.indice, mio: this.respuestasDe(m.de) });
      this.avisar();
    }
    if (m.tipo === "ocultar" && q.tipo === "nube" && typeof m.palabra === "string") {
      const k = clavePalabra(m.palabra);
      if (!r.palabras.has(k)) return;
      m.oculta ? r.ocultas.add(k) : r.ocultas.delete(k);
      this.kv.put(this.llaveOcultas(), [...r.ocultas]);
      this.avisar();
    }
  }

  // ---------- Avance de la sesión ----------

  avanzar(desde) {
    const { corrida, fase, indice } = this.estado;
    // "desde" evita que un doble clic saltee una pregunta.
    if (desde !== `${fase}:${indice}` || fase === "fin") return;
    const paso = this.proximoPaso();
    if (!paso.texto) return; // con tiempo definido, la ronda se cierra sola
    if (paso.fase !== "abierta") return this.cambiar({ indice, ...paso.estado, fase: paso.fase });
    const siguiente = this.sesion.preguntas[indice + 1];
    if (fase === "espera") {
      const sinImagenes = this.sesion.preguntas.map((p) => JSON.parse(JSON.stringify(p, (k, v) => (k === "imagen" ? undefined : v))));
      this.sql.exec("INSERT OR REPLACE INTO corridas VALUES (?, ?, ?)", corrida, Date.now(), JSON.stringify(sinImagenes));
    }
    this.cambiar({ fase: "abierta", indice: indice + 1, abiertaEn: Date.now(), cierraEn: siguiente.segundos ? Date.now() + siguiente.segundos * 1000 : null });
  }
  /** Qué viene después y qué dice el botón. Sin texto, no hay botón. */
  proximoPaso() {
    const { fase, indice, cierraEn, final } = this.estado, { preguntas } = this.sesion;
    if (fase === "fin") return { texto: "Volver a presentar" };
    if (fase === "abierta") return { fase: "resultados", texto: cierraEn && Date.now() < cierraEn + 4000 ? "" : "Cerrar ronda" };
    const ranking = rankingDe(this.sesion), quedan = preguntas.slice(indice + 1), esTrivia = (p) => p.tipo === "trivia";
    if (ranking === "todo" && fase === "resultados" && esTrivia(preguntas[indice]) && quedan.some(esTrivia)) return { fase: "ranking", texto: "Ver ranking parcial" };
    if (quedan.length) return { fase: "abierta", texto: fase === "espera" ? "Empezar" : "Siguiente pregunta" };
    if (ranking !== "no" && !final) return { fase: "ranking", estado: { final: true }, texto: "Ver ranking final" };
    return { fase: "fin", texto: "Terminar" };
  }
  /** Abre otra corrida. La anterior queda guardada en los resultados. */
  async reiniciar() {
    if (this.estado.fase !== "espera") this.cambiar({ corrida: this.estado.corrida + 1, fase: "espera", indice: -1 });
    await this.cargar(this.sesion.codigo);
    this.avisar();
  }
  cambiar(nuevo) {
    this.estado = { corrida: this.estado.corrida, cierraEn: null, ...nuevo };
    this.ronda = this.tabla = null;
    this.kv.put("estado", this.estado);
    if (this.estado.cierraEn) this.ctx.storage.setAlarm(this.estado.cierraEn + TOLERANCIA_MS);
    else this.ctx.storage.deleteAlarm();
    this.difundir();
  }
  /** Suena cuando termina la cuenta regresiva. */
  alarm() {
    const { fase, indice, cierraEn } = this.estado;
    if (fase === "abierta" && cierraEn && Date.now() >= cierraEn) this.cambiar({ fase: "resultados", indice });
  }

  // ---------- Ranking: primero por puntos; si empatan, gana quien tardó menos en sus aciertos ----------

  obtenerTabla() {
    if (!this.tabla) {
      const filas = this.sql.exec("SELECT participante, SUM(puntos) AS puntos, SUM(CASE WHEN puntos > 0 THEN tiempo ELSE 0 END) AS tiempo FROM respuestas WHERE corrida = ? AND puntos IS NOT NULL GROUP BY participante", this.estado.corrida).toArray()
        .sort((a, b) => b.puntos - a.puntos || a.tiempo - b.tiempo);
      const puestos = new Map();
      filas.forEach((f, i) => puestos.set(f.participante, { puntos: f.puntos, tiempo: f.tiempo, puesto: i && filas[i - 1].puntos === f.puntos && filas[i - 1].tiempo === f.tiempo ? puestos.get(filas[i - 1].participante).puesto : i + 1, jugadores: filas.length }));
      const primeros = filas.filter((f) => f.puntos > 0).slice(0, 5).map((f) => ({
        puesto: puestos.get(f.participante).puesto, puntos: f.puntos, tiempo: f.tiempo,
        nombre: this.sql.exec("SELECT apodo FROM apodos WHERE corrida = ? AND participante = ?", this.estado.corrida, f.participante).toArray()[0]?.apodo ?? "Sin apodo",
      }));
      this.tabla = { puestos, primeros };
    }
    return this.tabla;
  }
  puestoDe(participante) {
    return this.estado.fase === "ranking" ? { miPuesto: this.obtenerTabla().puestos.get(participante) ?? { puntos: 0 } } : {};
  }

  // ---------- Qué ve cada uno ----------

  vistaParticipante(participante) {
    return { ...this.vistaPublica(), mio: this.respuestasDe(participante), ...this.puestoDe(participante) };
  }
  vistaPublica() {
    const { corrida, fase, indice, cierraEn, final } = this.estado, q = this.pregunta, s = this.sesion;
    const v = {
      tipo: "estado", titulo: s.titulo, codigo: s.codigo, corrida, ronda: `${corrida}:${indice}`, fase, indice, total: s.preguntas.length,
      final: Boolean(final), duracionMs: (q?.segundos ?? 0) * 1000, pideApodo: rankingDe(s) !== "no", paquete: s.paquete,
      // Mandamos cuánto falta, no la hora: el reloj de cada celular puede estar corrido.
      restanteMs: cierraEn ? Math.max(0, cierraEn - Date.now()) : null,
    };
    if (q && (fase === "abierta" || fase === "resultados")) {
      v.pregunta = { id: q.id, tipo: q.tipo === "trivia" ? "opciones" : q.tipo, texto: q.texto };
      if (q.opciones) v.pregunta.opciones = q.opciones.map((o) => o.texto);
      if (q.tipo === "escala") {
        v.pregunta.extremos = q.extremos;
        if (q.etiquetas !== "numeros") v.pregunta.valores = q.valores.map((x) => ({ texto: x.texto, ocultarTexto: q.etiquetas === "imagenes" }));
      }
      // La correcta y los resultados viajan recién al cierre: nadie puede espiarlos antes.
      if (fase === "resultados") Object.assign(v, this.resumen(), { correcta: q.correcta ?? null, aprobados: this.aprobados().map(([, t]) => t.t) });
    }
    return v;
  }
  /** Las ideas aprobadas que se muestran: las últimas, con la más nueva primero. */
  aprobados() {
    return [...this.obtenerRonda().textos].filter(([, t]) => t.estado === "aprobado").sort(([, a], [, b]) => b.orden - a.orden).slice(0, MAX_IDEAS);
  }
  resumen() {
    const r = this.obtenerRonda();
    return { resultados: r.conteo, palabras: [...r.palabras].filter(([k]) => !r.ocultas.has(k)).map(([, p]) => p).sort((a, b) => b.n - a.n).slice(0, 25) };
  }
  vistaPresentador() {
    const v = this.vistaPublica(), r = this.obtenerRonda(), q = this.pregunta;
    v.conectados = this.ctx.getWebSockets("participante").length;
    v.votos = r.total;
    v.sigue = this.proximoPaso().texto;
    if (v.fase === "abierta" && q.tipo !== "trivia") Object.assign(v, this.resumen());
    if (q?.tipo === "texto") v.aprobados = this.aprobados().map(([, t]) => t.t);
    if (v.fase === "ranking") v.ranking = this.obtenerTabla().primeros;
    return v;
  }
  vistaModerador() {
    const q = this.pregunta, r = this.obtenerRonda(), { fase, indice, cierraEn, final } = this.estado;
    const v = {
      tipo: "moderar", titulo: this.sesion.titulo, fase, indice, final: Boolean(final), total: this.sesion.preguntas.length, votos: r.total, sigue: this.proximoPaso().texto,
      conectados: this.ctx.getWebSockets("participante").length, restanteMs: cierraEn ? Math.max(0, cierraEn - Date.now()) : null, ronda: `${this.estado.corrida}:${indice}`,
    };
    if (!q || !["abierta", "resultados"].includes(v.fase)) return v;
    v.pregunta = { id: q.id, tipo: q.tipo, texto: q.texto };
    if (q.tipo === "texto") {
      const pendientes = [...r.textos].filter(([, t]) => t.estado === "pendiente");
      v.pendientes = pendientes.slice(0, 30).map(([de, t]) => ({ de, t: t.t }));
      v.cuantos = pendientes.length;
      v.aprobados = this.aprobados().map(([de, t]) => ({ de, t: t.t }));
    }
    if (q.tipo === "nube") v.palabras = [...r.palabras].map(([k, p]) => ({ ...p, oculta: r.ocultas.has(k) })).sort((a, b) => b.n - a.n).slice(0, 80);
    return v;
  }

  // ---------- Envíos ----------

  difundir() {
    // Se arma el texto una sola vez y se manda el mismo a todos, salvo en el ranking, que es personal.
    const vista = this.vistaPublica(), texto = JSON.stringify(vista);
    for (const ws of this.ctx.getWebSockets("participante")) {
      this.enviar(ws, vista.fase === "ranking" ? { ...vista, ...this.puestoDe(ws.deserializeAttachment().participante) } : texto);
    }
    this.avisar();
  }
  programarResumen() {
    this.pendiente ??= setTimeout(() => { this.pendiente = null; this.avisar(); }, ESPERA_RESUMEN_MS);
  }
  avisar() {
    if (!this.sesion) return;
    for (const [rol, vista] of [["presentador", "vistaPresentador"], ["moderador", "vistaModerador"]]) {
      const destinos = this.ctx.getWebSockets(rol);
      if (!destinos.length) continue;
      const texto = JSON.stringify(this[vista]());
      for (const ws of destinos) this.enviar(ws, texto);
    }
  }
  enviar(ws, contenido) {
    try { ws.send(typeof contenido === "string" ? contenido : JSON.stringify(contenido)); } catch { /* la conexión se cortó justo: el celular reconecta solo */ }
  }

  // ---------- Lo que pide el panel ----------

  imagenes(paquete) {
    if (!this.sesion?.paquete || paquete !== this.sesion.paquete) return null;
    return JSON.stringify({ _fondo: this.sesion.fondo ?? "", ...Object.fromEntries(this.sesion.preguntas.map((q) => [q.id, (q.opciones ?? q.valores ?? []).map((o) => (q.tipo === "escala" && !["imagenes", "ambas"].includes(q.etiquetas) ? "" : o.imagen))])) });
  }

  /** Todo lo de una corrida: totales por pregunta y detalle. Los participantes salen numerados, sin apodo ni identificador. */
  resultados(pedida) {
    if (!this.sesion) return JSON.stringify({ corridas: [] });
    const corridas = this.sql.exec("SELECT n, inicio FROM corridas ORDER BY n DESC").toArray();
    const elegida = corridas.find((c) => c.n === pedida) ?? corridas[0];
    if (!elegida) return JSON.stringify({ corridas });
    const preguntas = JSON.parse(this.sql.exec("SELECT preguntas FROM corridas WHERE n = ?", elegida.n).one().preguntas);
    const porId = new Map(preguntas.map((q, i) => [q.id, { q, i, cuenta: new Map() }]));
    for (const { q, cuenta } of porId.values()) {
      if (q.opciones) q.opciones.forEach((o, i) => cuenta.set(String(i), { t: o.texto, n: 0 }));
      if (q.tipo === "escala") q.valores.forEach((v, i) => cuenta.set(String(i), { t: q.etiquetas === "numeros" ? String(i + 1) : v.texto, n: 0 }));
    }
    const numeros = new Map(), detalle = [];
    for (const f of this.sql.exec("SELECT * FROM respuestas WHERE corrida = ? ORDER BY momento", elegida.n)) {
      const p = porId.get(f.pregunta);
      if (!p) continue;
      if (!numeros.has(f.participante)) numeros.set(f.participante, numeros.size + 1);
      let texto = f.valor;
      const k = p.q.tipo === "nube" ? clavePalabra(f.valor) : p.q.tipo === "texto" ? f.participante : f.valor;
      let c = p.cuenta.get(k);
      if (!c) p.cuenta.set(k, (c = { t: p.q.tipo === "nube" ? f.valor[0].toUpperCase() + f.valor.slice(1).toLowerCase() : f.valor, n: 0, estado: ESTADOS[f.estado] }));
      c.n++;
      if (p.q.tipo !== "nube" && p.q.tipo !== "texto") texto = c.t;
      detalle.push([numeros.get(f.participante), f.momento, p.i, texto, f.puntos, f.tiempo]);
    }
    const totales = {};
    for (const [id, { q, cuenta }] of porId) {
      const filas = [...cuenta.values()].map((c) => (c.estado ? [c.t, c.n, c.estado] : [c.t, c.n]));
      totales[id] = q.tipo === "nube" ? filas.sort((a, b) => b[1] - a[1]) : filas;
    }
    return JSON.stringify({ corridas, elegida: elegida.n, participantes: numeros.size, preguntas, resultados: totales, detalle });
  }
  borrarCorrida(n) {
    if (!this.sesion || (n === this.estado.corrida && !["espera", "fin"].includes(this.estado.fase))) return false;
    for (const [tabla, columna] of [["respuestas", "corrida"], ["apodos", "corrida"], ["corridas", "n"]]) this.sql.exec(`DELETE FROM ${tabla} WHERE ${columna} = ?`, n);
    if (n === this.estado.corrida) this.ronda = this.tabla = null;
    return true;
  }
  async borrarTodo() {
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4004); } catch { /* ya estaba cerrada */ } }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.sesion = this.ronda = this.tabla = null;
    this.estado = { ...INICIAL };
  }
}
