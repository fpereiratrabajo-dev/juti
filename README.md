# Juti

Encuestas y trivias en vivo: un panel para cargar sesiones, una pantalla para proyectar, una de moderación y una vista de celular. Corre en el plan gratuito de Cloudflare.

## Publicarlo desde el navegador, sin instalar nada

1. Subí a un repositorio privado de GitHub las carpetas `src`, `public` y `pruebas`, y los archivos sueltos. No subas `node_modules`, `.wrangler` ni `.dev.vars`.
2. En Cloudflare, **Workers & Pages**, **Create application**, **GitHub**, elegí el repositorio y publicá.
3. En **Settings**, **Variables and Secrets**, agregá `CLAVE_PANEL` con el tipo **Secret**.

Para actualizarlo, subí los archivos nuevos al mismo repositorio. Cloudflare publica solo. Las sesiones, los resultados y la clave se conservan.

## Publicarlo desde la terminal

Necesitás [Node.js](https://nodejs.org) 22.19 o superior (la versión LTS que ofrece la página sirve) y una cuenta gratuita de [Cloudflare](https://dash.cloudflare.com/sign-up). Abrí una terminal **en esta carpeta** y corré, de a uno:

    npm install
    npx wrangler login
    npm run deploy
    npx wrangler secret put CLAVE_PANEL

1. `npm install` baja las herramientas.
2. `npx wrangler login` abre el navegador para que autorices el acceso a tu cuenta.
3. `npm run deploy` publica. La primera vez te pide elegir un subdominio. Al final muestra la dirección.
4. `secret put` te pide la clave del panel. Usá una larga, de 16 caracteres o más, que no uses en otro lado. Hasta que la definas, nadie puede entrar al panel.

Después entrá a `https://TU-DIRECCION/panel`.

Si apenas publicás ves un error 523, esperá un minuto y recargá.

En Windows, si PowerShell dice que la ejecución de scripts está deshabilitada, usá el "Símbolo del sistema" (cmd).

## Usarlo

1. **Panel** (`/panel`): cargá la sesión. Se guarda sola.
2. **Presentar**: se abre la pantalla con el QR. **La sala abre recién en este momento**: antes, la gente que entra ve un aviso.
3. **Controlar y moderar**: desde el panel, en el recuadro "En vivo". Proyectá solo la ventana de la presentación, no toda la pantalla. También se puede abrir en otro dispositivo.
4. Avanzá con el botón, la flecha derecha o un control de presentaciones.
5. **Resultados**: en el panel, con descarga a Excel. Cada presentación queda guardada por separado.

Para cambiar preguntas no hace falta volver a publicar. En la previa los cambios se toman al momento. Si la sesión ya empezó, aparecen en la próxima presentación.

## Tiempo y puntaje

- Cualquier pregunta puede tener tiempo. Con tiempo, la ronda se cierra sola y no se puede cerrar antes. Sin tiempo, la cerrás vos.
- Cada trivia acertada suma 100 puntos. Si dos personas empatan, gana la que tardó menos en sus respuestas correctas.
- Si la sesión tiene alguna trivia, en el panel elegís: sin ranking, solo al final, o después de cada trivia y al final. Sin ranking, no se pide apodo.

## Probarlo en tu compu, sin publicar

    npm run dev

Panel: http://localhost:8787/panel, clave `probando-en-mi-compu`. En esta etapa el QR no abre desde un celular.

## Prueba de carga

Abrí la sesión con "Presentar" y corré, con tu dirección:

    npm run carga -- https://TU-DIRECCION ENCUENTRO 3000

Gasta cupo real: hacela un día distinto al del evento. En Mac, si fallan conexiones, corré antes `ulimit -n 20000`. Al terminar, borrá esos resultados desde el panel.

## Cupo gratuito

El límite que manda es de 100.000 por día, tanto en solicitudes como en filas guardadas. Se renueva a las 21:00 de Argentina.

- Cada respuesta, palabra o apodo guarda una fila. 3.000 personas con 5 preguntas y apodo usan unas 20.000.
- Revisar una idea en moderación y borrar resultados también gastan filas.
- Si el cupo se agota, el servicio falla hasta que se renueva.

## Privacidad

- No se piden nombre, mail ni cuenta. Cada navegador recibe un número al azar.
- El apodo es opcional, se guarda y se usa solo en el ranking. No sale en el Excel.
- La solapa "Detalle" muestra las respuestas de cada participante numerado, con su horario. En grupos chicos eso puede alcanzar para reconocer a alguien: en ese caso, destildá el detalle al descargar.

## Límites conocidos

- Se responde una vez por navegador: alguien puede volver a responder en modo incógnito o desde otro dispositivo.
- Hay una sola clave para panel, presentación y moderación.
- El filtro de palabras frena lo más común, no todo. Con la nube abierta, tené a alguien en moderación.
- Una sesión puede pesar hasta 1,5 MB con sus imágenes, que se achican solas.

## Cómo está armado

| Archivo | Qué hace |
|---|---|
| `src/index.js` | La entrada: valida cada pedido y lo deriva |
| `src/acceso.js` | La clave y el ingreso |
| `src/panel.js` | Guarda las sesiones cargadas |
| `src/sala.js` | La sesión en vivo: respuestas, ranking, moderación y resultados |
| `public/mesa.js` | El control en vivo y la moderación |
| `src/filtro.js` | Palabras bloqueadas |
| `public/modelo.js` | Qué es una sesión y cuándo está completa |
| `public/estilos.css` | Gradiente, colores y tamaños (variables al principio) |
| `public/*.js` | Las pantallas |

La tipografía es [Gabarito](https://fonts.google.com/specimen/Gabarito), con licencia SIL Open Font.
Incluye [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), de Kazuhiko Arase, con licencia MIT.
