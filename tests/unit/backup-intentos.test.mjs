// Respaldo de Postgres — keepalives y reintentos ante cortes de conexión
// (scripts/lib/backup-intentos.mjs).
// Run: npx tsx tests/unit/backup-intentos.test.mjs
import { conKeepalives, conReintentos } from "../../scripts/lib/backup-intentos.mjs";

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
}

// --- conKeepalives ---
{
  const url = "postgresql://backup_ro.ref:p%40ss@aws-0-us-east-1.pooler.supabase.com:5432/postgres";
  const out = conKeepalives(url);
  const u = new URL(out);
  check("URI conserva usuario, contraseña, host y base", out.startsWith(url + "?"), out);
  check("URI agrega keepalives=1", u.searchParams.get("keepalives") === "1");
  check("URI agrega keepalives_idle", u.searchParams.get("keepalives_idle") === "30");
  check("URI agrega keepalives_interval y count",
    u.searchParams.get("keepalives_interval") === "10" && u.searchParams.get("keepalives_count") === "6");
}
{
  const out = conKeepalives("postgres://u:p@h:5432/db?sslmode=require&keepalives_idle=5");
  const u = new URL(out);
  check("URI conserva parámetros existentes", u.searchParams.get("sslmode") === "require");
  check("URI no pisa un keepalive ya definido", u.searchParams.get("keepalives_idle") === "5", out);
  check("URI no duplica parámetros", u.searchParams.getAll("keepalives_idle").length === 1);
}
{
  const out = conKeepalives("host=h port=5432 dbname=postgres keepalives_count=2");
  check("clave=valor agrega los que faltan", /keepalives=1/.test(out) && /keepalives_idle=30/.test(out), out);
  check("clave=valor no pisa los existentes", /keepalives_count=2/.test(out) && !/keepalives_count=6/.test(out), out);
}

// --- conReintentos ---
const sinDormir = { dormir: async () => {}, log: () => {} };
{
  let llamadas = 0;
  const n = await conReintentos(() => { llamadas++; return true; }, sinDormir);
  check("éxito al primer intento no reintenta", n === 1 && llamadas === 1);
}
{
  let llamadas = 0;
  const esperas = [];
  const n = await conReintentos(
    () => ++llamadas === 3,
    { intentos: 3, esperasMs: [30_000, 90_000], dormir: async (ms) => { esperas.push(ms); }, log: () => {} },
  );
  check("se recupera al tercer intento", n === 3 && llamadas === 3);
  check("espera 30 s y luego 90 s entre intentos", esperas.join(",") === "30000,90000", esperas.join(","));
}
{
  let llamadas = 0;
  const n = await conReintentos(async () => { llamadas++; return false; }, { intentos: 3, ...sinDormir });
  check("si todos fallan devuelve 0 tras 3 intentos", n === 0 && llamadas === 3);
}
{
  let llamadas = 0;
  const esperas = [];
  await conReintentos(() => { llamadas++; return false; },
    { intentos: 4, esperasMs: [10], dormir: async (ms) => { esperas.push(ms); }, log: () => {} });
  check("reusa la última espera si faltan", esperas.join(",") === "10,10,10" && llamadas === 4, esperas.join(","));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
