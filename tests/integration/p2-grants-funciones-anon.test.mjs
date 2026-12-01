// Seguridad — funciones SECURITY DEFINER que el asesor marcaba como
// ejecutables sin sesión (migración 20261201150000):
//   - is_platform_admin(): anon ya NO la ejecuta ni toca platform_admins;
//     authenticated y service_role sí.
//   - invitacion_info(uuid): sigue abierta a anon, pero solo devuelve la
//     invitación pendiente y vigente, y sin organizacion_id.
//   - create_organization_for_signup(text, text): sigue abierta a anon (el
//     registro la necesita) con nombre de 2–200 caracteres y RFC válido.
//
//   npx supabase start
//   node tests/integration/p2-grants-funciones-anon.test.mjs
import { createClient } from "@supabase/supabase-js";
import { LOCAL } from "../helpers/local-supabase.mjs";

const URL = process.env.SUPABASE_URL ?? LOCAL.url;
const ANON_KEY = process.env.SUPABASE_ANON_KEY ?? LOCAL.anonKey;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? LOCAL.serviceRoleKey;

if (URL.includes("supabase.co")) {
  console.error("Refusing to run against a hosted/remote project — local only.");
  process.exit(1);
}

const admin = createClient(URL, SERVICE_KEY);
let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
}
const rnd = () => Math.random().toString(36).slice(2, 10);
const denegado = (e) => e?.code === "42501" || /permission denied/i.test(e?.message ?? "");
// El tope global de altas (30 / 10 min) se evalúa DESPUÉS de los permisos y
// de validar la entrada. Las demás pruebas de la suite crean muchas
// organizaciones, así que aquí ese error cuenta como "pasó permisos y
// validación".
const tope = (e) => /límite temporal de registros/i.test(e?.message ?? "");

async function main() {
  const { data: org } = await admin.from("organizations").insert({ nombre: `Org ${rnd()}` }).select("id").single();
  const { data: ticket } = await admin.from("signup_tickets").insert({ organization_id: org.id }).select("id").single();
  const email = `u-${rnd()}@example.org`;
  const { data: u } = await admin.auth.admin.createUser({
    email, password: "TestPassword123!", email_confirm: true,
    user_metadata: { nombre: "T", signup_ticket: ticket.id },
  });
  const loginClient = createClient(URL, ANON_KEY);
  const { data: sess } = await loginClient.auth.signInWithPassword({ email, password: "TestPassword123!" });
  // Cliente sin sesión: sus llamadas corren realmente como el rol `anon`.
  const anon = createClient(URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const asUser = createClient(URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${sess.session.access_token}` } },
  });

  // ---------------------------------------------------------------------
  // 1) is_platform_admin + platform_admins
  // ---------------------------------------------------------------------
  {
    const { error: eAnon } = await anon.rpc("is_platform_admin");
    check("1a. anon NO puede ejecutar is_platform_admin", denegado(eAnon),
      eAnon ? `${eAnon.code} ${eAnon.message}` : "no hubo error");

    const { data: dUser, error: eUser } = await asUser.rpc("is_platform_admin");
    check("1b. authenticated SÍ ejecuta is_platform_admin (false si no es admin)",
      !eUser && dUser === false, eUser?.message ?? String(dUser));

    const { error: eSvc } = await admin.rpc("is_platform_admin");
    check("1c. service_role SÍ ejecuta is_platform_admin", !eSvc, eSvc?.message);

    const { error: eIns } = await anon.from("platform_admins")
      .insert({ id: u.user.id, email, nombre: "X", rol: "ADMIN" });
    check("1d. anon NO puede insertar en platform_admins", !!eIns, "insert sin error");

    const { data: dSel } = await asUser.from("platform_admins").select("rol").eq("id", u.user.id).maybeSingle();
    check("1e. authenticated sigue leyendo su propia fila (sin fila → null)", dSel === null);
  }

  // ---------------------------------------------------------------------
  // 2) invitacion_info
  // ---------------------------------------------------------------------
  {
    const base = { organization_id: org.id, rol_jerarquico: "EJECUTOR" };
    const { data: vigente } = await admin.from("invitaciones_staff")
      .insert({ ...base, email: `inv-${rnd()}@example.org` }).select("token, email").single();
    const { data: aceptada } = await admin.from("invitaciones_staff")
      .insert({ ...base, email: `inv-${rnd()}@example.org`, aceptada_at: new Date().toISOString() })
      .select("token").single();
    const { data: vencida } = await admin.from("invitaciones_staff")
      .insert({ ...base, email: `inv-${rnd()}@example.org`, expires_at: new Date(Date.now() - 86_400_000).toISOString() })
      .select("token").single();

    const { data: d1, error: e1 } = await anon.rpc("invitacion_info", { p_token: vigente.token });
    check("2a. anon ve la invitación vigente",
      !e1 && d1?.length === 1 && d1[0].email === vigente.email && d1[0].valido === true,
      e1?.message ?? JSON.stringify(d1));
    check("2b. invitacion_info ya no devuelve organizacion_id",
      d1?.[0] && !("organizacion_id" in d1[0]), JSON.stringify(d1?.[0]));

    const { data: d2 } = await anon.rpc("invitacion_info", { p_token: aceptada.token });
    check("2c. invitación aceptada no devuelve nada", Array.isArray(d2) && d2.length === 0, JSON.stringify(d2));

    const { data: d3 } = await anon.rpc("invitacion_info", { p_token: vencida.token });
    check("2d. invitación vencida no devuelve nada", Array.isArray(d3) && d3.length === 0, JSON.stringify(d3));

    const { data: d4 } = await anon.rpc("invitacion_info", { p_token: crypto.randomUUID() });
    check("2e. token inexistente no devuelve nada", Array.isArray(d4) && d4.length === 0, JSON.stringify(d4));
  }

  // ---------------------------------------------------------------------
  // 3) create_organization_for_signup
  // ---------------------------------------------------------------------
  const orgsCreadas = [];
  {
    const { data: t1, error: e1 } = await anon.rpc("create_organization_for_signup", { p_nombre: `Org ${rnd()}` });
    check("3a. anon sigue pudiendo registrar una organización", (!e1 && !!t1) || tope(e1), e1?.message);
    if (t1) orgsCreadas.push(t1);

    const { data: t2, error: e2 } = await anon.rpc("create_organization_for_signup",
      { p_nombre: `Org ${rnd()}`, p_rfc: "abc010101ab1" });
    check("3b. RFC válido (minúsculas) se acepta", (!e2 && !!t2) || tope(e2), e2?.message);
    if (t2) orgsCreadas.push(t2);

    const { error: e3 } = await anon.rpc("create_organization_for_signup", { p_nombre: "x".repeat(201) });
    check("3c. nombre de más de 200 caracteres se rechaza", /nombre de organización inválido/i.test(e3?.message ?? ""), e3?.message ?? "sin error");

    const { error: e4 } = await anon.rpc("create_organization_for_signup", { p_nombre: "X" });
    check("3d. nombre de 1 carácter se rechaza", /nombre de organización inválido/i.test(e4?.message ?? ""), e4?.message ?? "sin error");

    const { error: e5 } = await anon.rpc("create_organization_for_signup", { p_nombre: `Org ${rnd()}`, p_rfc: "no-es-rfc" });
    check("3e. RFC con formato inválido se rechaza", /RFC inválido/i.test(e5?.message ?? ""), e5?.message ?? "sin error");

    const { error: e6 } = await asUser.rpc("create_organization_for_signup", { p_nombre: `Org ${rnd()}` });
    check("3f. authenticated NO ejecuta create_organization_for_signup", denegado(e6),
      e6 ? `${e6.code} ${e6.message}` : "no hubo error");
  }

  try {
    await admin.auth.admin.deleteUser(u.user.id);
    await admin.from("organizations").delete().eq("id", org.id);
    for (const t of orgsCreadas) {
      const { data: row } = await admin.from("signup_tickets").select("organization_id").eq("id", t).single();
      if (row) await admin.from("organizations").delete().eq("id", row.organization_id);
    }
  } catch { /* best-effort */ }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
