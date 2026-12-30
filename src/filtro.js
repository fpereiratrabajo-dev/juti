/**
 * FILTRO DE PALABRAS para la nube y los apodos, que se proyectan sin que nadie los revise.
 * Es una primera barrera, no una garantía: por eso la pantalla de moderación permite ocultar palabras.
 * Para sumar palabras de una sesión puntual, usá el campo "Palabras bloqueadas" del panel.
 */
const BLOQUEADAS = `
  boludo boluda boludez pelotudo pelotuda pelotudez forro forra puto puta putos putas putita putito trolo trola
  mierda mierdoso cagada cagon cagona cagar concha conchudo conchuda pija poronga verga choto chota culo culiado culiada
  orto garcha garchar coger cogida cojer teta tetas pajero pajera paja sorete hdp hijodeputa laconchadetumadre lpm lcdtm
  mogolico mogolica retrasado retrasada tarado tarada imbecil idiota estupido estupida negrodemierda villero villera
  sudaca maricon marica travesti nazi hitler pendejo pendeja chupala chupame mamon carajo joder cabron gilipollas zorra
  fuck fucking shit bitch dick asshole cunt nigger faggot porn porno
`.trim().split(/\s+/);
const PEGADAS = ["hijodeputa", "conchadetumadre", "pelotud", "mierda", "boludo", "boluda", "hitler", "mogolic", "nigger", "faggot"];
const PARECIDOS = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };

/** "Pütooo", "PUT0" y "puto" quedan iguales. */
const aplanar = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[013457@$]/g, (c) => PARECIDOS[c]).replace(/[^a-zñ]/g, "").replace(/(.)\1+/g, "$1");
const LISTA = new Set(BLOQUEADAS.map(aplanar)), TROZOS = PEGADAS.map(aplanar);

export function bloqueada(texto, extras = "") {
  const propias = new Set(extras.split(/[\s,;]+/).filter(Boolean).map(aplanar));
  const partes = [...texto.split(/[^\p{L}\p{N}@$]+/u), texto].map(aplanar).filter(Boolean);
  return partes.some((p) => LISTA.has(p) || propias.has(p) || LISTA.has(p.replace(/s$/, "")) || TROZOS.some((t) => p.includes(t)));
}

/** Para contar juntas "Café", "cafe" y "CAFÉ". */
export const clavePalabra = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
