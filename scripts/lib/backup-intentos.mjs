// Utilidades puras del respaldo de Postgres (scripts/backup-db.mjs).
//
// El 2026-12-02 (corrida 46780430479) la conexión runner ↔ pooler de Supabase
// se cortó a media copia ("SSL connection has been closed unexpectedly" en
// COPY public.referencia_legal_chunks) y el respaldo del día se perdió, con el
// mismo código que había pasado los días anteriores. Un corte de red así no se
// arregla en el código: se absorbe con keepalives TCP y reintentos.

const KEEPALIVES = {
  keepalives: "1",
  keepalives_idle: "30",
  keepalives_interval: "10",
  keepalives_count: "6",
};

/**
 * Agrega keepalives TCP de libpq a una cadena de conexión, sin pisar los que
 * ya traiga. Acepta URI (postgres:// o postgresql://) y cadenas clave=valor.
 * Nunca registra la cadena: lleva la contraseña.
 */
export function conKeepalives(dbUrl) {
  if (/^postgres(ql)?:\/\//i.test(dbUrl)) {
    const [base, fragmento] = dbUrl.split("#", 2);
    const [ruta, query = ""] = base.split("?", 2);
    const params = new URLSearchParams(query);
    for (const [clave, valor] of Object.entries(KEEPALIVES)) {
      if (!params.has(clave)) params.set(clave, valor);
    }
    return `${ruta}?${params.toString()}${fragmento !== undefined ? `#${fragmento}` : ""}`;
  }
  const extra = Object.entries(KEEPALIVES)
    .filter(([clave]) => !new RegExp(`(^|\\s)${clave}\\s*=`).test(dbUrl))
    .map(([clave, valor]) => `${clave}=${valor}`);
  return [dbUrl.trim(), ...extra].filter(Boolean).join(" ");
}

/**
 * Ejecuta `intento(n)` hasta `intentos` veces. `intento` devuelve true si
 * salió bien. Entre fallos espera `esperasMs[n-1]` (o la última). Devuelve el
 * número del intento que salió bien, o 0 si todos fallaron.
 */
export async function conReintentos(
  intento,
  { intentos = 3, esperasMs = [30_000, 90_000], dormir = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.warn } = {},
) {
  for (let n = 1; n <= intentos; n++) {
    if (await intento(n)) return n;
    if (n < intentos) {
      const ms = esperasMs[Math.min(n - 1, esperasMs.length - 1)] ?? 0;
      log(`[backup-db] intento ${n}/${intentos} falló; reintento en ${Math.round(ms / 1000)} s`);
      await dormir(ms);
    }
  }
  return 0;
}
