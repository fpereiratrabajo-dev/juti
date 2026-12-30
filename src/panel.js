/** EL PANEL: guarda las sesiones cargadas. Hay uno solo para toda la herramienta. */
import { DurableObject } from "cloudflare:workers";
import { codigoValido, completa, ejemplo, limpiar, MAX_BYTES } from "../public/modelo.js";

const MAX_FALLOS = 10, VENTANA_MS = 15 * 60e3;

export class Panel extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.fallos = new Map(); // intentos fallidos de clave, por dirección
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sesiones (
      id TEXT PRIMARY KEY, codigo TEXT NOT NULL, titulo TEXT NOT NULL, creada INTEGER NOT NULL,
      presentada INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL, datos TEXT NOT NULL) WITHOUT ROWID`);
    if (!ctx.storage.kv.get("iniciado")) {
      ctx.storage.kv.put("iniciado", true);
      this.guardar(ejemplo());
    }
  }

  puedeIntentar(ip) {
    const f = this.fallos.get(ip);
    return !f || f.n < MAX_FALLOS || Date.now() - f.desde > VENTANA_MS;
  }
  anotarFallo(ip) {
    const f = this.fallos.get(ip);
    if (!f || Date.now() - f.desde > VENTANA_MS) this.fallos.set(ip, { n: 1, desde: Date.now() });
    else f.n++;
    if (this.fallos.size > 5000) this.fallos.clear();
  }

  listar() {
    return this.sql.exec("SELECT id, codigo, titulo FROM sesiones ORDER BY creada").toArray();
  }
  fila(id) {
    return this.sql.exec("SELECT * FROM sesiones WHERE id = ?", id).toArray()[0];
  }
  leer(id) {
    const f = this.fila(id);
    return f ? { ...JSON.parse(f.datos), presentada: Boolean(f.presentada) } : null;
  }

  guardar(cruda) {
    if (!/^[a-z0-9]{4,20}$/.test(cruda?.id)) return { error: "Sesión inválida." };
    const s = limpiar(cruda), datos = JSON.stringify(s), previa = this.fila(s.id);
    if (datos.length > MAX_BYTES) return { error: "La sesión pesa demasiado. Quitá alguna imagen." };
    if (!codigoValido(s.codigo)) return { error: "El código no es válido." };
    if (previa?.presentada && previa.codigo !== s.codigo) return { error: "Esta sesión ya se presentó: para usar otro código, duplicala." };
    if (this.sql.exec("SELECT 1 FROM sesiones WHERE codigo = ? AND id <> ?", s.codigo, s.id).toArray().length) return { error: "Ya hay otra sesión con este código." };
    if (previa?.datos === datos) return { ok: true };
    this.sql.exec(`INSERT INTO sesiones (id, codigo, titulo, creada, version, datos) VALUES (?1, ?2, ?3, ?4, 1, ?5)
      ON CONFLICT (id) DO UPDATE SET codigo = ?2, titulo = ?3, version = version + 1, datos = ?5`, s.id, s.codigo, s.titulo, Date.now(), datos);
    return { ok: true };
  }
  borrar(id) {
    this.sql.exec("DELETE FROM sesiones WHERE id = ?", id);
  }

  /** La llama la sala cuando entra el presentador. */
  paraPresentar(codigo) {
    const f = this.sql.exec("SELECT * FROM sesiones WHERE codigo = ?", codigo).toArray()[0];
    if (!f) return { error: 4004 };
    const s = JSON.parse(f.datos);
    if (!completa(s)) return { error: 4006 };
    if (!f.presentada) this.sql.exec("UPDATE sesiones SET presentada = 1 WHERE id = ?", f.id);
    return { sesion: { ...s, version: `${f.id}:${f.version}` } };
  }
}
