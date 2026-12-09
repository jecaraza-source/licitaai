// Funcionalidades que existen en el código pero están apagadas de cara al
// usuario. Cambiar la bandera a `true` vuelve a mostrar sus puntos de entrada.

/**
 * Bandeja de correos de Compras MX (`/correos` y la tarjeta en Seguimiento).
 * Estuvo en pausa del 2026-11-09 al 2026-12-08. Se reactivó al configurar la
 * recepción en Resend (subdominio `entrada.licitaai.mx`, webhook
 * `email.received`) y las variables `CORREO_ENTRADA_DOMINIO` y
 * `RESEND_WEBHOOK_SECRET` en Vercel. Ver docs/correos-compras-mx.md.
 */
export const CORREOS_COMPRAS_MX_ACTIVO = true;
