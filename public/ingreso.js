/** INGRESO: pide la clave cuando hace falta. Lo usan el panel, la presentación y la moderación. */
export function pedirClave() {
  const form = document.getElementById("ingreso"), error = document.getElementById("error"), clave = document.getElementById("clave");
  form.hidden = false;
  clave.focus();
  return new Promise((listo) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      error.textContent = "";
      try {
        const r = await fetch("/api/entrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave: clave.value }) });
        if (!r.ok) { error.textContent = (await r.json()).error; return; }
      } catch { error.textContent = "No hay conexión. Probá de nuevo."; return; }
      clave.value = "";
      form.hidden = true;
      listo();
    };
  });
}
export const salaDeLaDireccion = () => (new URLSearchParams(location.search).get("sala") ?? "").trim().toUpperCase();
export const RECHAZOS = { 4004: "No existe una sesión con ese código. Abrila desde el panel.", 4006: "A la sesión le falta completar alguna pregunta. Revisala en el panel." };
