# Correos de Compras MX

Bandeja donde llegan los avisos que Compras MX envía a la empresa y desde la
que se asocia cada uno a una licitación existente.

## Cómo funciona

1. Cada empresa tiene una dirección de entrada propia:
   `<alias>@<CORREO_ENTRADA_DOMINIO>` (el alias está en
   `organizations.alias_correo`; la dirección se ve en **Correos**).
2. Esa dirección se registra como correo de contacto en Compras MX, o se
   reenvía a ella desde el correo que ya se usa.
3. Resend recibe el correo y llama al webhook
   `POST /api/webhooks/correo-entrante` (evento `email.received`).
4. El webhook verifica la firma, identifica a la empresa por el alias,
   guarda el correo (solo texto y metadatos de adjuntos) en
   `correos_compras_mx` y, si el número de expediente de una licitación de la
   empresa aparece en el correo, la deja como **sugerida**.
5. En **Correos** el usuario abre cada correo y lo **asocia** a una
   licitación (queda en su pestaña Seguimiento y en su historial), lo
   **descarta** o lo devuelve a la bandeja.

El contenido recibido no se puede editar (un trigger en la base lo impide).
Los archivos adjuntos no se guardan; el correo muestra sus nombres.

## Puesta en marcha (una sola vez, la hace quien administra el dominio)

`licitaai.mx` recibe su correo en GoDaddy: **no se toca el MX del dominio**
(`contacto@licitaai.mx` sigue como está). Solo se delega un subdominio.

1. En Resend → Domains, agrega el subdominio `entrada.licitaai.mx` con la
   recepción de correos activada. Resend muestra el registro MX (y los de
   verificación) que hay que crear.
2. En GoDaddy → DNS de `licitaai.mx`, crea esos registros **para el
   subdominio `entrada`** (no para el dominio raíz).
3. En Resend → Webhooks, crea un webhook al evento `email.received` con la URL
   `https://<dominio de la app>/api/webhooks/correo-entrante` y copia su
   secreto de firma.
4. En Vercel (Production) define:
   - `CORREO_ENTRADA_DOMINIO` = `entrada.licitaai.mx`
   - `RESEND_WEBHOOK_SECRET` = el secreto del paso 3
   - `RESEND_API_KEY` con permiso para leer correos recibidos (una llave solo
     de envío no basta).
5. Prueba: manda un correo a la dirección que muestra la pantalla **Correos**
   y revisa que aparezca como "Por revisar".

## Seguridad

- El webhook responde 503 si falta cualquier variable y 401 sin firma válida.
- Es idempotente por el id del correo en Resend (los reintentos no duplican).
- Un correo a una dirección que no es de ninguna empresa se ignora (200).
- Los remitentes que no son `*.gob.mx` se marcan como "Remitente no
  reconocido"; no se bloquean, porque Compras MX puede cambiar de dominio.
- Solo se guarda texto: el HTML del remitente nunca se almacena ni se
  muestra.

## Asignación de avisos a cada empresa

Una organización puede tener varias empresas (`empresa_perfil`) y una sola
dirección de entrada. Cada aviso se asigna a la empresa o empresas cuyo giro
coincide, para poder filtrar la bandeja por empresa.

- **Criterio por empresa** (`src/lib/correos-empresas.ts`): si la empresa tiene
  `palabras_clave_compras`, se usan ésas. Si no, se derivan del objeto social y
  del giro, quitando palabras vacías, fórmulas legales del acta ("compraventa",
  "arrendamiento", "importación"…) y palabras propias de los avisos de Compras
  MX. Las palabras se comparan por raíz (sin acentos, plurales ni sufijos
  comunes). Una empresa sin objeto social, giro ni palabras clave no recibe
  avisos y la bandeja lo avisa.
- **Regla**: un aviso coincide con una empresa si uno de sus términos aparece en
  el asunto, o si dos términos distintos aparecen en el texto
  (`UMBRAL_TERMINOS`). El puntaje cuenta doble lo que aparece en el asunto.
- **Dónde se guarda**: tabla derivada `correos_compras_mx_empresas` (migración
  `20261214190000_correos_compras_mx_empresas.sql`), con RLS por organización y
  un trigger que impide ligar un correo con una empresa de otra organización.
  El correo recibido no se modifica.
- **Cuándo se calcula**: el webhook clasifica cada correo al guardarlo, y al
  crear o editar una empresa se reclasifican los 1000 correos más recientes de
  la organización. Si la clasificación falla, el correo o el perfil se guardan
  igual.
- **Bandeja**: filtro "Empresa" (todas, una empresa o "Sin empresa") que también
  ajusta los conteos por estado; cada aviso muestra con qué empresa coincide y,
  en el detalle, los términos que coincidieron.

**Calibración pendiente.** Aún no llegan avisos reales de Compras MX. Cuando
lleguen, revisar si el pie de página de los avisos genera coincidencias falsas y
ajustar el umbral o la lista de palabras vacías. Un objeto social muy amplio
coincide con muchos avisos: para acotarlo, captura palabras clave propias.

**Fase 2 (IA, no implementada).** Para los avisos que queden "Sin empresa" o con
varias empresas, pedir a Claude que elija con el objeto social completo, con el
registro de uso de IA de siempre. Conviene hacerlo con avisos reales a la vista.
