# Portal de Reportes de Obra · Servimantos

Genera formatos en PDF (hoy: **REPORTE DE OBRA**), los guarda y deja editarlos
después sin volver a llenarlo todo. Se instala como app en el teléfono o el
computador y avisa con notificaciones.

## Qué hace

- **Entrar** con correo y contraseña (Supabase Auth). Cada usuario es
  **admin** o **trabajador**.
- **Formatos**: la pantalla de inicio. Cada formato es una caja; se toca y se
  abre. Ver [Formatos](#formatos).
- **Reporte de Obra**: datos de la visita, hojas de fotos y conclusiones.
  Vista previa del PDF antes de descargarlo.
- **Historial / Editar**: lista con búsqueda; se abre cualquier reporte, se
  cambia lo que haga falta y se vuelve a generar el PDF.
- **Administrar página** (solo admin): los proyectos que se ven en la sección
  «Proyectos» del sitio público. Ver [Administrar página](#administrar-página).
- **Planeador** (solo admin): quién va a qué obra cada día, con un PDF para cada
  trabajador y un informe de la semana para el jefe. Ver [Planeador](#planeador).
- **Reclamaciones** (solo admin): la carta a la constructora cuando otros dañan la
  cubierta, con fotos y en PDF. Ver [Reclamaciones](#reclamaciones).
- **Inventario** (solo admin): los materiales, herramientas y equipos que hay en
  cada obra, con PDF y Excel. Ver [Inventario](#inventario).
- **Campanita**: notificaciones del sistema y avisos dentro del portal. Ver
  [Notificaciones](#notificaciones).
- **App instalable** (PWA): ícono en la pantalla de inicio, abre sin barra del
  navegador y funciona sin señal para lo básico. Ver [Instalar como app](#instalar-como-app-pwa).
- El **número del reporte** (`INF-VT-001`, `-002`, …) lo asigna el servidor,
  así que no se puede repetir.

## Formatos

Al entrar se ve **Formatos**, no un formulario: una caja por formato. Tocarla
abre ese formato; «← Formatos» vuelve.

**Sumar un formato nuevo:**

1. En [`js/formats.js`](js/formats.js), agregar una entrada a `window.FORMATOS`
   (`key`, `nombre`, `descripcion`, `etiquetas`, `icon`). Ya sale su caja.
2. En [`js/app.js`](js/app.js), en `ABRIR_FORMATO`, la función que lo abre
   (con la misma `key`). Sin esa función la caja avisa «todavía no disponible».
3. Si guarda datos o genera PDF propio, llamar a los avisos igual que el
   reporte de obra: `NotificationService.formatoAbierto(…)`,
   `formatoCompletado(…)` y `formatoListo(…)`.

### El Reporte de Obra

Una hoja de A4 por cada grupo de fotos, más la hoja final de conclusiones.
Todas llevan el mismo encabezado:

| | | |
|---|---|---|
| logo | **REPORTE DE OBRA**<br>para impermeabilizacion de cubiertas | `INF-VT-001`<br>`9/06/25`<br>`1/3` |
| **Proyecto** | Puerta Dorada Marisima E1 | `OS-25-014` *(casilla libre)* |
| **Solicitante** | Ing. Residente Eddisson Rueda | **Contrato** Os 25 00002 |

- **Casilla libre** (arriba a la derecha): sin título y opcional. Ahí va un
  código, con letras y números (hasta 30 caracteres). En el formulario es la
  casilla en blanco junto a «Nombre del ingeniero».
- **Hojas de fotos**: título opcional (ej. «Placa 2») y **4 fotos** en dos
  columnas, cada una con su descripción debajo.
- **Hoja final**: `CONCLUSIONES Y RECOMENDACIONES` y el bloque «Realizado por».
  En ese campo, cada renglón sin guion sale en **negrita** como subtítulo y los
  que empiezan por `- ` salen como viñeta indentada:

  ```
  Placa 3
  - Resane y arreglo detalles en placa
  - Limpieza y retiro de arena
  ```

La **fecha** la elige quien llena el reporte (obligatoria, cualquier día) y se
puede cambiar al editarlo. El **número de hoja** (`1/3`) es
automático y cuenta las hojas de fotos más las de conclusiones.

## Administrar página

Solo para administradores (el servidor también lo exige).

Cada proyecto es una **caja** de la sección «Proyectos» del sitio: un nombre,
una descripción corta y sus fotos. La **primera foto es la portada** de la caja;
las demás se ven cuando el visitante la abre.

- **Ocultar** deja el proyecto guardado pero fuera de la web.
- Las flechas ↑ ↓ cambian el orden en que salen las cajas en la página.
- Los cambios se ven en el sitio al recargarlo: no hay que volver a publicar.

Mientras no haya ningún proyecto cargado, la web muestra las cinco cajas de
ejemplo que vienen escritas en `index.html`. En cuanto se guarda el primero,
esas desaparecen y solo se ven los de verdad.

## Contabilidad

Solo para administradores (el servidor también lo exige con RLS). Compras y
gastos de la empresa (SAS responsable de IVA, no agente de retención),
organizados por **año → mes de la fecha de emisión**. Cuatro secciones:
**Compras**, **Ventas**, **IVA** y **Resultados**.

- **Entradas**: el ZIP o XML de la factura electrónica de la DIAN se lee
  **exacto en el navegador**, sin IA. Los PDF y las fotos los lee **Claude
  Haiku 5.5** en la Edge Function `leer-factura` (la llave de la IA solo vive
  en los secretos de Supabase). Las fotos pasan antes por un **escáner**:
  4 esquinas ajustables, enderezado y realce. Sin llave de IA, el PDF o la
  foto quedan guardados para llenarlos a mano.
- **Asiento** de cada factura: débito al gasto o costo (los materiales van
  directo al costo, sin inventario), débito al IVA descontable (2408) y crédito
  por el total a bancos (por defecto), caja o proveedores. El INC y los
  impuestos que no se descuentan van al gasto. Debe = Haber o no se puede
  marcar como revisada.
- Cada factura queda **«Por revisar»** hasta que una persona la revisa; las
  pendientes se resaltan. Los duplicados (mismo CUFE, o mismo NIT + número) no
  entran. Las compras a quien no factura se marcan **«Requiere documento
  soporte»**: se emite en Siigo con los datos que deja el portal.
- **Excel anual** (solo al hacer clic en «Descargar»): Resumen, un libro por
  mes con sumas iguales, Por revisar, Documento soporte, hojas **«Siigo
  <mes>»** con la plantilla de importación de comprobantes contables (solo
  facturas revisadas, máximo 500 filas por hoja), Terceros nuevos e
  instrucciones. Formato: Siigo Nube / Contador Nube, o Siigo Pyme / Contador
  Windows (en Ajustes).
- **Ajustes**: comprobante de Siigo (vacío hasta que el contador lo confirme),
  NIT de la empresa, cuentas por defecto, plan de cuentas (lista base del PUC,
  editable o reemplazable con el que exporta Siigo) y proveedores ya creados
  en Siigo.

**Fase 2: ventas, IVA y resultados** (solo cuentan los documentos revisados):

- **Ventas**: se emiten en Siigo y aquí se sube su ZIP/XML (o se registran a
  mano). No salen en las hojas de Siigo: quedarían dobles. Con el NIT de la
  empresa en Ajustes, el portal separa solo ventas de compras. Cada venta
  guarda retefuente, reteIVA y reteICA.
- **Notas crédito** de ventas y compras: valores en positivo, el portal los
  resta. La de compra hereda cuenta y tratamiento del IVA de su factura.
- **IVA de las compras**: Ajustes → «Las ventas cobran IVA sobre…». *La
  utilidad* (por defecto): el IVA de las cuentas de costo se suma al costo y
  el de los gastos se descuenta. *Todo el valor*: se descuenta todo. Se puede
  cambiar en cada factura.
- **IVA**: borrador del formulario 300 por cuatrimestre con sus casillas, en
  miles. El saldo a favor pasa solo al período siguiente o se escribe.
- **Resultados**: estado de resultados por mes y año, más un registro mensual
  de nómina, seguridad social, intereses, impuestos y depreciación (no pasa a
  Siigo).
- El Excel anual suma las hojas Resultados, IVA y Ventas.

> La DIAN (concepto 003524 int. 415 de 2025; oficio 16896 int. 1785 de 2026)
> dice que las obras para mantener una edificación no son construcción y pagan
> IVA sobre todo el valor. El contador debe confirmar cuál aplica.

Es un **borrador de trabajo**: los libros oficiales, el balance y las
declaraciones salen de Siigo y los firma el contador público.

## Planeador

Solo para administradores (el servidor también lo exige con RLS). Tiene dos
pestañas.

### La semana

Una fila por trabajador y una columna por día, de lunes a sábado. El domingo se
activa en las semanas que haga falta.

- **Poner un trabajo**: se toca un día libre o «Agregar trabajo». Se marcan una
  o varias personas, los días, la obra (u «Otro lugar») y las torres, que se
  levantan al tocarlas. Puede ser igual todos los días o distinto cada día; los
  días que quedan iguales se guardan juntos.
- **Una persona, un trabajo por día**: los días ocupados salen apagados. El
  servidor también lo impide, por si dos personas planean a la vez.
- **Cómo quedó**: hecho o pendiente, qué faltó y hasta 4 fotos. Lo pendiente se
  pasa a la semana siguiente con un botón, una sola vez.
- **Copiar la semana anterior**: trae lo que quepa, como pendiente y sin fotos.
- **PDF de cada trabajador**: de toda la semana o de un solo día, en letra
  grande para leerlo en el celular. El aviso de posible cambio de obra se quita
  con una casilla.
- **Informe para el jefe**: un solo PDF con la semana de todos, lo hecho, lo
  pendiente y las fotos.

«Enviar» abre el menú de compartir del teléfono (WhatsApp, correo…). El portal
no manda nada por su cuenta. Donde ese menú no existe queda «Descargar».

### Obras y trabajadores

Las dos listas con las que se arma la semana. Las van a compartir las
reclamaciones y el inventario.

- **Obras**: nombre y número de torres (0 = todavía no se sabe). El color lo
  pone el portal y no se repite mientras haya libres. Las torres se dibujan en
  3D, vistas desde arriba, en tonos de ese color. Una obra **inactiva** se
  conserva pero no sale al planear.
- **Trabajadores**: solo el nombre. **No son usuarios del portal** ni tienen
  clave.
- Lo que ya tiene trabajos en el plan, reclamaciones o inventario no se elimina: se
  desactiva, y así no se pierde lo hecho.

## Reclamaciones

Solo para administradores. La carta formal para la constructora cuando otros
contratistas dañan la cubierta.

- **El formulario** pregunta dónde fue, a quién va, qué dañaron, cómo nos afecta
  y qué se solicita. Cada daño trae su texto escrito, que se puede cambiar. Son
  hasta 12 fotos entre todos.
- **El número** (`REC-001`) lo da el servidor al guardar. La vista previa de una
  sin guardar dice «Borrador».
- **La siguiente de la misma obra** trae el ingeniero, la constructora y el
  contrato de la anterior.
- **Cambiar de sección no borra lo escrito.** Recargar la página sí: el navegador
  avisa antes.
- **En qué va**: tres gotas (enviada, respondida, resuelta) que se tocan en la
  lista. Si se manda con «Enviar», queda como enviada.
- **El PDF** lleva la firma puesta y el espacio de «Recibido por». Lo que
  respondieron se guarda en el portal y no sale en el PDF.
- **Ingenieros**: nombre y obra. La carta guarda el nombre tal como estaba: si
  después se cambia o se borra de la lista, la que ya se mandó no cambia.

Los textos están en [`js/reclamos-store.js`](js/reclamos-store.js).

## Inventario

Menú **Inventario**. Solo lo ven y lo usan los administradores. No lleva precios
ni se conecta con Contabilidad.

- **En dónde**: la obra, la torre y si está en la azotea o en un apartamento. Lo
  que no está en una torre va en «Bodega u otro lugar», con su nombre, y también
  puede estar fuera de las obras.
- **Qué**: material, herramienta o equipo, cantidad, unidad, foto opcional y un
  mínimo opcional. Al llegar al mínimo, el portal dice que queda poco.
- **Mover**: al tocar un artículo se anota lo que se gastó, lo que llegó, lo que
  se llevó a otro lugar o lo que se volvió a contar. Agregar lo mismo en el mismo
  sitio suma, no lo repite.
- **Cambios**: la historia con fecha y quién hizo cada uno. No se edita.
- **PDF y Excel**: de la obra escogida o de todas. El PDF lleva la fecha del
  último cambio, sin nombres; el Excel dice quién y trae los totales y la historia.

## Notificaciones

Todo pasa por `NotificationService` ([`js/notificaciones.js`](js/notificaciones.js)).
Cada aviso sale como **banner** dentro del portal si se está mirando, como
**notificación del sistema** si el portal está en segundo plano, y queda en
**Recientes** (los últimos 30, en la campanita).

| Aviso | Quién lo recibe | Preferencia |
|---|---|---|
| Formato generado / descargado (con botón «Ver historial») | quien lo generó | `formato_listo` |
| Inicio de sesión desde un dispositivo nuevo (equipo, navegador y hora) | el dueño de la cuenta, en sus **otros** dispositivos | `seguridad` |
| Un trabajador entra al portal | administradores | `admin_login` |
| Un trabajador abre o edita un formato | administradores | `admin_formato_abierto` (apagado por defecto) |
| Un trabajador completa / firma un formato | administradores | `admin_formato_completado` |

**La campanita:** sin permiso, abre un modal que explica qué avisos llegan
antes de que el navegador pregunte (nunca se pide en frío). Con permiso, abre
el panel: **Recientes** y **Preferencias** (interruptores por aviso, más un
botón de prueba). Si el permiso está bloqueado, explica cómo desbloquearlo; en
iPhone sin instalar, explica cómo instalar primero.

**Por dónde llegan:**

1. **Locales**: «formato listo» lo dispara el mismo navegador al descargar.
2. **En vivo (Realtime)**: el portal escucha la tabla `eventos`. Llega mientras
   el portal esté abierto, aunque esté minimizado. No requiere configuración.
3. **Web Push**: llega con el portal **cerrado**. Requiere los pasos de
   [Web Push](#4-web-push-opcional-avisos-con-el-portal-cerrado).

Un mismo evento usa el mismo `tag` por las tres vías: no sale repetido.

**Métodos reutilizables** (`window.NotificationService`):

```js
NotificationService.formatoListo({ formato, numero, proyecto });          // aviso local
NotificationService.formatoAbierto({ formato_key, formato, numero, proyecto });
NotificationService.formatoCompletado({ formato_key, formato, numero, proyecto, nuevo });
NotificationService.emitir("clave_pref" | null, { titulo, cuerpo, tono, tag, url, accion });
NotificationService.banner({ titulo, cuerpo, tono, accion: { label, url | fn } });
```

`tono`: `ok` · `info` · `alerta` · `peligro`. Para un aviso nuevo con su propio
interruptor, agregarlo a `EVENTOS` en `notificaciones.js`.

**Detección de dispositivo nuevo:** cada navegador guarda un id aleatorio
(`sm_device_id`). Si la cuenta no lo conocía (tabla `dispositivos`) y no es su
primer dispositivo, se registra la alerta. Borrar los datos del sitio hace que
ese navegador cuente como nuevo — igual que en Gmail.

## Instalar como app (PWA)

- **Android / Chrome / Edge**: aparece el botón de instalar (ícono de teléfono)
  junto a la campanita, o el menú del navegador → «Instalar app».
- **iPhone / iPad**: Safari → Compartir → «Añadir a pantalla de inicio». Las
  notificaciones en iOS **solo** funcionan así instalado (iOS 16.4+).
- Accesos directos al mantener pulsado el ícono: «Nuevo reporte» e «Historial».

Piezas: [`manifest.json`](manifest.json), [`sw.js`](sw.js) (Service Worker),
[`js/pwa.js`](js/pwa.js) (registro, instalación, versiones) e
[`icons/`](icons) (SVG fuente + PNG 192/512, maskable y apple-touch).

**Caché y versiones:** el SW guarda el «app shell» para abrir sin señal; lo
propio va red primero (siempre la última versión) y **Supabase nunca se
cachea**. Al publicar cambios en `sw.js` o en la lista `APP_SHELL`, **sube
`VERSION`** al principio de `sw.js`: el portal mostrará «Hay una versión nueva —
Actualizar».

Sin señal: el portal abre, pero cargar el historial, guardar y generar PDF
necesitan internet (sale un aviso de «Sin conexión»).

## Cómo se genera el PDF

No hay plantilla que rellenar: la hoja se dibuja completa con
[pdf-lib](https://pdf-lib.js.org/), todo en el navegador. Las medidas de
[`js/pdf.js`](js/pdf.js) están tomadas de un reporte real de la empresa, así
que cada dato cae donde siempre ha caído. Si algún día cambia el encabezado,
las constantes de geometría están todas juntas al principio del archivo.

El logo del encabezado es el `assets/img/logo.svg` del sitio: el navegador lo
pinta en un canvas y de ahí sale el PNG que entiende pdf-lib.

Los PDF del Planeador, de las Reclamaciones y del Inventario usan otra base, [`js/pdf-base.js`](js/pdf-base.js): letra
Barlow (en [`fonts/`](fonts), con su licencia), renglones que se parten solos y
saltos de página. La letra y fontkit se bajan la primera vez que se arma uno de
esos PDF. La vista previa ([`js/vista-pdf.js`](js/vista-pdf.js)) pinta las hojas
con pdf.js, también bajo pedido, y por eso se ve igual en el celular.

## Puesta en producción

### 1. Supabase

1. **SQL Editor → New query**, pega todo [`supabase/schema.sql`](supabase/schema.sql)
   y dale Run. Es idempotente: cada vez que cambie, se pega completo otra vez.
   No borra datos.
2. **Authentication → Users → Add user**, marcando *Auto Confirm User*. En
   **Raw User Meta Data**: `{ "full_name": "Nombre que se ve en el portal" }`.
   El **primer** usuario queda como **admin**; los siguientes, como
   **trabajador**.
3. Para cambiar un rol: **Table Editor → perfiles → columna `rol`**
   (`admin` / `trabajador`).
4. **Authentication → Providers → Email**: apaga *Enable Sign Ups*.

Credenciales en [`js/config.js`](js/config.js) (proyecto `gozqaqfgrvdghmdubuii`).

### 2. Publicar

`portal/` es estático: se sube junto con el resto del sitio, sin build. El
enlace **Acceso equipo** ya está en el pie de `index.html`.
[`../vercel.json`](../vercel.json) pone las cabeceras de seguridad y evita que
Vercel cachee `sw.js` (el `_headers` de la raíz es para Netlify/Cloudflare;
Vercel lo ignora).

### 3. Textos de la empresa

`COMPANY` y `REPORTE` en [`js/config.js`](js/config.js): nombre, teléfono,
correo, el título del formato y quién firma («Realizado por»). Cambiarlos ahí
los cambia en todos los PDF; no hay que tocar el código.

### 4. Web Push (opcional: avisos con el portal cerrado)

Sin esto todo funciona igual, salvo que los avisos solo llegan con el portal
abierto.

1. **Llaves VAPID** — una sola vez, en PowerShell desde la raíz del repo:
   ```
   powershell -ExecutionPolicy Bypass -File portal\supabase\vapid-keys.ps1
   ```
   La **pública** va en `js/config.js` → `VAPID_PUBLIC_KEY`. La **privada**
   va **solo** en los secretos de Supabase (paso 3): nunca en el repo.
2. **Edge Function**: Dashboard → **Edge Functions → Deploy a new function →
   Via Editor**, nombre `notificar`, pega
   [`supabase/functions/notificar/index.ts`](supabase/functions/notificar/index.ts)
   y despliega. En su configuración, **apaga «Verify JWT»** (la función valida
   la sesión por dentro).
3. **Edge Functions → Secrets**: agrega `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` (ej. `mailto:servimanto10@gmail.com`).
4. Publica el sitio con la llave pública ya puesta. Cada dispositivo que active
   la campanita queda suscrito solo (tabla `push_suscripciones`).

### 5. Contabilidad

1. La sección 10 de [`supabase/schema.sql`](supabase/schema.sql) crea las
   tablas `conta_*`, el consecutivo `CC-AAAA-MM-NNN` y el bucket **privado**
   `contabilidad`; la sección 12 agrega ventas, notas crédito y registro
   mensual (van incluidas al pegar el archivo completo).
2. **Edge Function** `leer-factura`: Dashboard → Edge Functions → Deploy a new
   function → Via Editor, pega
   [`supabase/functions/leer-factura/index.ts`](supabase/functions/leer-factura/index.ts)
   y **apaga «Verify JWT»** (valida la sesión y el rol admin por dentro).
3. **Llave de la IA** (solo para PDF y fotos; los XML no la necesitan): crea
   una cuenta en la Claude Console (es aparte de claude.ai: el plan Pro no
   trae créditos de API), recarga saldo, crea una llave y ponla en **Edge
   Functions → Secrets** como `ANTHROPIC_API_KEY`. Nunca en el repo.

### 6. Obras y trabajadores

La sección 13 de [`supabase/schema.sql`](supabase/schema.sql) crea las tablas
`obras` y `trabajadores` y, solo si no hay ninguna obra, deja puestas las
cuatro de arranque. Se corre **antes** de publicar el portal.

### 7. Plan semanal

La sección 14 de [`supabase/schema.sql`](supabase/schema.sql) crea
`plan_semanas` y `plan_trabajos`. También se corre **antes** de publicar. Las
fotos van al bucket privado de los reportes: no hay que crear otro.

### 8. Reclamaciones

La sección 15 de [`supabase/schema.sql`](supabase/schema.sql) crea `ingenieros`
y `reclamaciones`. También se corre **antes** de publicar.

### 9. Inventario

La sección 16 de [`supabase/schema.sql`](supabase/schema.sql) crea `inventario`,
`inventario_cambios` y las funciones `agregar_inventario` y `mover_inventario`,
que suman y restan en la base para que dos personas a la vez no se pisen.
También se corre **antes** de publicar.

## Seguridad

- El bucket de las fotos de obra es **privado**. El portal abre cada foto con
  una URL firmada temporal (1 hora).
- El bucket de las fotos de proyectos (`proyectos-web`) sí es **público**: esas
  fotos se muestran en la web abierta. Subirlas y borrarlas es solo de
  administradores.
- La tabla `proyectos` la lee cualquiera sin sesión, pero solo las filas
  publicadas; escribir es solo de administradores.
- **Roles**: nadie puede cambiar su rol desde el navegador (`perfiles` no
  tiene políticas de escritura); solo desde el dashboard.
- **Eventos**: quién hizo qué lo firma el servidor con un trigger
  (`actor_id`, `actor_nombre`); el navegador no puede inventar un evento a
  nombre de otro. El admin ve todos; cada quien, los suyos.
- **Push**: la Edge Function solo acepta eventos del usuario que la llama, de
  hace menos de 2 minutos y no notificados antes. Al cerrar sesión se borra la
  suscripción de ese dispositivo.
- La anon key de `config.js` es pública por diseño: sin sesión no abre nada,
  porque todas las tablas tienen RLS. La llave **privada** VAPID y la
  `service_role` nunca van al repo ni al navegador.
- **Contabilidad**: las tablas `conta_*` y el bucket `contabilidad` (privado)
  solo los abren administradores. La llave de la IA está únicamente en los
  secretos de Supabase; `leer-factura` comprueba la sesión y el rol, y solo
  lee archivos de ese bucket. ExcelJS y JSZip se cargan desde CDN con
  `integrity` (SRI) y solo al entrar a Contabilidad.
- **Planeador, Reclamaciones e Inventario**: las tablas `obras`,
  `trabajadores`, `plan_semanas`, `plan_trabajos`, `ingenieros`,
  `reclamaciones` e `inventario` solo las leen y las cambian administradores;
  `inventario_cambios` solo se lee y se agrega. Sin sesión no hay ni permiso de
  lectura. fontkit y pdf.js se cargan desde CDN con `integrity`
  (SRI) y solo al armar o ver un PDF.
- Cada reporte y cada foto quedan atados al usuario que los creó.
- Borrar un reporte borra también sus fotos del bucket.

## Estructura

```
portal/
├── index.html              # login + formatos, formulario, historial, admin
├── manifest.json           # PWA: nombre, colores, íconos, accesos directos
├── sw.js                   # Service Worker: caché, sin conexión, Web Push
├── offline.html            # pantalla de «sin conexión»
├── icons/                  # icon.svg / maskable.svg / badge.svg + PNG
├── css/styles.css          # diseño (rem; táctil ≥ 48 px; safe-area)
├── fonts/                  # Barlow para los PDF de la marca (licencia OFL)
├── js/
│   ├── config.js           # credenciales, empresa, textos, llave VAPID pública
│   ├── pwa.js              # registro del SW, instalar, versiones, red
│   ├── formats.js          # catálogo de formatos, íconos y campos
│   ├── store.js            # capa de datos (Supabase o demo/localStorage)
│   ├── notificaciones.js   # NotificationService + campanita + panel
│   ├── pdf.js              # dibujo del PDF (pdf-lib)
│   ├── conta-puc.js        # contabilidad: lista base del PUC y sugerencia de cuenta
│   ├── conta-asiento.js    # contabilidad: asiento, sumas iguales, validaciones
│   ├── conta-store.js      # contabilidad: datos (Supabase o demo)
│   ├── conta-calculos.js   # contabilidad: formulario 300 y estado de resultados
│   ├── conta-xml.js        # contabilidad: lector de facturas DIAN (UBL 2.1)
│   ├── conta-escaner.js    # contabilidad: escáner de fotos (esquinas, enderezado)
│   ├── conta-excel.js      # contabilidad: Excel anual y hojas para Siigo
│   ├── conta.js            # contabilidad: interfaz
│   ├── conta-ventas.js     # contabilidad: ventas y su editor
│   ├── conta-informes.js   # contabilidad: pantallas de IVA y Resultados
│   ├── obras-store.js      # obras, trabajadores e ingenieros: datos (Supabase o demo)
│   ├── plan-calculos.js    # planeador: días, semanas, copias y pendientes
│   ├── plan-store.js       # planeador: datos del plan (Supabase o demo)
│   ├── pdf-base.js         # PDF con la letra de la marca: textos, saltos, firma
│   ├── plan-pdf.js         # planeador: PDF del trabajador e informe del jefe
│   ├── vista-pdf.js        # vista previa de un PDF, descargar y enviar
│   ├── planeador.js        # planeador: pestañas, listas y dibujo de las torres
│   ├── plan-semana.js      # planeador: la semana y el cuadro de cada trabajo
│   ├── reclamos-store.js   # reclamaciones: textos y datos (Supabase o demo)
│   ├── reclamos-pdf.js     # reclamaciones: la carta en PDF
│   ├── reclamos.js         # reclamaciones: lista, formulario e ingenieros
│   ├── inventario-store.js # inventario: textos, dibujo y datos (Supabase o demo)
│   ├── inventario-pdf.js   # inventario: el PDF
│   ├── inventario-excel.js # inventario: el Excel
│   ├── inventario.js       # inventario: lista, mover, formulario y cambios
│   └── app.js              # lógica de la interfaz y rutas (#formatos, …)
└── supabase/
    ├── schema.sql          # tablas + RLS + roles + eventos + storage
    ├── functions/notificar # Edge Function de Web Push
    ├── functions/usuarios  # Edge Function: el admin cambia contraseñas
    ├── functions/leer-factura # Edge Function: lee PDF y fotos con Claude Haiku 5.5
    └── vapid-keys.ps1      # genera las llaves VAPID (sin Node)
```

El sitio público (`index.html`) también carga `js/config.js`: de ahí saca la
URL y la anon key para leer los proyectos. Por eso en ese archivo no va nada
que no pueda ver un visitante.

## Modo demo

Mientras `js/config.js` no tenga credenciales de Supabase, el portal corre en
**modo demo** y guarda todo en el localStorage del navegador
(`demo@servimantos.com` / `demo1234`, rol admin). Sirve para probar los
formatos y la campanita sin tocar la base de datos. **No usar en producción.**

## Pendientes conocidos

- **Web Push no está probado de punta a punta**: depende de las llaves VAPID y
  de desplegar la Edge Function. Lo probado es el registro del SW, la caché, la
  campanita, el panel, los banners y el filtrado de eventos; la suscripción,
  el envío y la recepción del push en el SW, no.
- El admin recibe los avisos de los trabajadores, pero **no ve sus reportes**
  en el historial (cada quien ve solo los suyos, por RLS).
- La tabla `eventos` crece sin límite; conviene borrar periódicamente lo de
  hace más de unos meses.
- iOS no usa `background_color` para la pantalla de arranque: sale blanca un
  instante (harían falta `apple-touch-startup-image` por cada tamaño).
- `pdf-lib` y `supabase-js` se cargan desde CDN sin `integrity`, y
  `supabase-js` no está fijado a una versión exacta.
- No hay borrador local: si falla el guardado sin señal, el formulario sigue en
  pantalla pero se pierde al cerrar la pestaña.
- El PDF no se archiva; se vuelve a dibujar cada vez desde los datos guardados.
- La descripción de cada foto entra en dos renglones; lo que pase de ahí se
  recorta con puntos suspensivos (el campo está limitado a 110 caracteres).
