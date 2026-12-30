/** EXCEL: arma un .xlsx en el navegador, sin librerías. Un .xlsx es un ZIP con varios XML adentro. */
import { TIPOS } from "/modelo.js";

const enc = new TextEncoder();
const xml = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const TABLA = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (d) => { let c = -1; for (const b of d) c = TABLA[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

function zip(archivos) {
  const partes = [], indice = [];
  let pos = 0;
  for (const [nombre, texto] of archivos) {
    const n = enc.encode(nombre), d = enc.encode(texto), cab = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x800], [4, 0], [6, 0], [8, 0x21]].forEach(([o, v]) => cab.setUint16(o, v, true));
    cab.setUint32(10, crc(d), true); cab.setUint32(14, d.length, true); cab.setUint32(18, d.length, true); cab.setUint16(22, n.length, true);
    const c = new Uint8Array(cab.buffer), fin = new Uint8Array(14);
    new DataView(fin.buffer).setUint32(10, pos, true);
    partes.push(Uint8Array.of(80, 75, 3, 4), c, n, d);
    indice.push(Uint8Array.of(80, 75, 1, 2, 20, 0), c, fin, n);
    pos += 30 + n.length + d.length;
  }
  const largo = indice.reduce((a, p) => a + p.length, 0), cierre = new DataView(new ArrayBuffer(22));
  cierre.setUint32(0, 0x06054b50, true); cierre.setUint16(8, archivos.length, true); cierre.setUint16(10, archivos.length, true);
  cierre.setUint32(12, largo, true); cierre.setUint32(16, pos, true);
  return new Blob([...partes, ...indice, cierre.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
/** Todo texto va como texto: nada de lo que escriba la gente se ejecuta como fórmula. */
function hoja({ anchos, filas, columnaPct }) {
  const celda = (v, f, c) => {
    const ref = `${"ABCDEFGH"[c]}${f + 1}`;
    return typeof v === "number" ? `<c r="${ref}" s="${c === columnaPct ? 2 : 0}"><v>${v}</v></c>` : `<c r="${ref}" s="${f ? 3 : 1}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${filas.map((f, i) => `<row r="${i + 1}">${f.map((v, c) => celda(v, i, c)).join("")}</row>`).join("")}</sheetData><autoFilter ref="A1:${"ABCDEFGH"[anchos.length - 1]}${filas.length}"/></worksheet>`;
}
function libro(hojas) {
  const TIPO = "application/vnd.openxmlformats-officedocument.spreadsheetml.", REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", CAB = '<?xml version="1.0" encoding="UTF-8"?>', NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  return zip([
    ["[Content_Types].xml", `${CAB}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TIPO}styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TIPO}worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${CAB}<workbook ${NS} xmlns:r="${REL}"><sheets>${hojas.map((h, i) => `<sheet name="${xml(h.nombre)}" sheetId="${i + 1}" r:id="h${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="h${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="e" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${CAB}<styleSheet ${NS}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0A5F5A"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf applyAlignment="1"><alignment vertical="top"/></xf><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="9" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...hojas.map((h, i) => [`xl/worksheets/sheet${i + 1}.xml`, hoja(h)]),
  ]);
}

/** Tres solapas: "Resultados" con los conteos e "Ideas" con los textos abiertos y su estado, y "Detalle" con cada respuesta. */
export function armarExcel(s, conDetalle) {
  const conteos = [["N.º", "Pregunta", "Tipo", "Respuesta", "Cantidad", "%"]], ideas = [["N.º", "Pregunta", "Idea", "Estado"]];
  s.preguntas.forEach((q, i) => {
    const filas = s.resultados[q.id];
    if (!filas) return;
    const total = filas.reduce((a, f) => a + f[1], 0);
    for (const [t, n, estado] of filas) {
      if (q.tipo === "texto") ideas.push([i + 1, q.texto, t, estado ?? "Aprobada"]);
      else conteos.push([i + 1, q.texto, TIPOS[q.tipo], t + (q.tipo === "trivia" && q.opciones[q.correcta]?.texto === t ? " (correcta)" : ""), n, total ? n / total : 0]);
    }
  });
  const hojas = [];
  if (conteos.length > 1) hojas.push({ nombre: "Resultados", anchos: [6, 44, 20, 32, 11, 8], filas: conteos, columnaPct: 5 });
  if (ideas.length > 1 || !hojas.length) hojas.push({ nombre: "Ideas", anchos: [6, 44, 64, 14], filas: ideas });
  if (conDetalle && s.detalle.length) {
    const hora = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "medium", hourCycle: "h23" });
    hojas.push({ nombre: "Detalle", anchos: [13, 20, 6, 44, 20, 44, 9, 13], filas: [["Participante", "Fecha y hora", "N.º", "Pregunta", "Tipo", "Respuesta", "Puntos", "Tardó (seg.)"],
      ...s.detalle.map(([quien, cuando, i, valor, puntos, tiempo]) => [quien, hora.format(cuando), i + 1, s.preguntas[i].texto, TIPOS[s.preguntas[i].tipo], valor, puntos ?? "", tiempo == null ? "" : Math.round(tiempo / 100) / 10])] });
  }
  return libro(hojas);
}
