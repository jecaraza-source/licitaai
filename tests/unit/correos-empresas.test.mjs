// Unit tests de la asignación de avisos de Compras MX a empresas por objeto
// social (src/lib/correos-empresas.ts).
// Run: npx tsx tests/unit/correos-empresas.test.mjs
import {
  MAX_PALABRAS_CLAVE,
  criterioDeEmpresa,
  empresasDeAviso,
  limpiarPalabrasClave,
  normalizar,
  palabrasClaveDeObjeto,
  raiz,
} from "../../src/lib/correos-empresas.ts";

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`);
  }
}

// --- normalización y raíces ---
check("normalizar: sin acentos ni signos", normalizar("Construcción, PAVIMENTACIÓN y señalética!") === "construccion pavimentacion y senaletica");
check("raíz: plural y singular", raiz("sistemas") === raiz("sistema"));
check("raíz: -ación y sustantivo", raiz("pavimentacion") === raiz("pavimento"));
check("raíz: no deja raíces de menos de 4 letras", raiz("datos") === "dato" && raiz("dato") === "dato");

// --- palabras clave desde el objeto social ---
const OBJETO_TI =
  "La sociedad tiene por objeto, entre otros: la prestación de servicios de tecnologías de información; " +
  "desarrollo de sistemas informáticos y bases de datos; compra y venta de software y soporte técnico; " +
  "y en general la realización de todo tipo de actos de comercio lícitos relacionados con los objetos anteriores.";
const deObjeto = palabrasClaveDeObjeto(OBJETO_TI);
check("objeto: saca términos con significado", ["tecnologias", "informacion", "sistemas", "software", "soporte"].every((t) => deObjeto.includes(t)), deObjeto.join(","));
check("objeto: quita la redacción de cajón", !["sociedad", "objeto", "comercio", "licitos", "realizacion", "general", "servicios"].some((t) => deObjeto.includes(t)), deObjeto.join(","));
check("objeto: no repite raíces", new Set(deObjeto.map(raiz)).size === deObjeto.length);
check("objeto: vacío → sin términos", palabrasClaveDeObjeto(null, null).length === 0 && palabrasClaveDeObjeto("   ").length === 0);
check("objeto: incluye el giro", palabrasClaveDeObjeto(null, "Consultoría en Sistemas").includes("consultoria"));

// --- palabras clave escritas por el usuario ---
check("palabras: separa por comas, punto y coma y renglones", JSON.stringify(limpiarPalabrasClave("software, bases de datos;\nsoporte técnico")) === JSON.stringify(["software", "bases de datos", "soporte técnico"]));
check("palabras: sin vacías ni repetidas (sin acentos)", JSON.stringify(limpiarPalabrasClave(["Pavimentación", " pavimentacion ", "", "  "])) === JSON.stringify(["Pavimentación"]));
check("palabras: tope", limpiarPalabrasClave(Array.from({ length: 100 }, (_, i) => `t${i}`)).length === MAX_PALABRAS_CLAVE);

// --- criterio ---
const ti = { id: "ti", razon_social: "TI SA", objeto_social: OBJETO_TI, giro: null, palabras_clave_compras: [] };
const obra = { id: "obra", razon_social: "Obra SA", objeto_social: "Construcción y pavimentación de vialidades; urbanización.", giro: null, palabras_clave_compras: [] };
const propias = { id: "propias", razon_social: "Propias SA", objeto_social: OBJETO_TI, giro: null, palabras_clave_compras: ["limpieza de oficinas"] };
const vacia = { id: "vacia", razon_social: "Vacía SA", objeto_social: null, giro: "", palabras_clave_compras: null };

check("criterio: objeto social", criterioDeEmpresa(ti).origen === "OBJETO_SOCIAL");
check("criterio: las palabras propias mandan sobre el objeto", criterioDeEmpresa(propias).origen === "PALABRAS_CLAVE" && criterioDeEmpresa(propias).terminos.length === 1);
check("criterio: sin objeto ni palabras", criterioDeEmpresa(vacia).origen === "SIN_CRITERIO");

// --- asignación ---
const empresas = [ti, obra, propias, vacia];
const ids = (r) => r.map((x) => x.empresa_perfil_id).sort().join(",");

let r = empresasDeAviso("Licitación pública: adquisición de licencias de software", "Consulte las bases en la plataforma.", empresas);
check("aviso de software → empresa de TI (por el asunto)", ids(r) === "ti", ids(r));
check("aviso: dice qué términos coincidieron", r[0]?.coincidencias.includes("software"), JSON.stringify(r));

r = empresasDeAviso("Pavimento hidráulico en calle principal", "", empresas);
check("aviso de pavimento → constructora (raíz común con pavimentación)", ids(r) === "obra", ids(r));

r = empresasDeAviso("Invitación a cuando menos tres personas", "Se requiere soporte para la red y un sistema de inventarios.", empresas);
check("aviso con dos términos en el cuerpo → coincide", ids(r) === "ti", ids(r));

r = empresasDeAviso("Invitación a cuando menos tres personas", "El sistema de la plataforma le enviará recordatorios.", empresas);
check("un solo término en el cuerpo (pie de página) → no basta", ids(r) === "", ids(r));

r = empresasDeAviso("Servicio de limpieza de oficinas centrales", "", empresas);
check("frase propia completa → coincide", ids(r) === "propias", ids(r));

r = empresasDeAviso("Limpieza de vehículos", "Material para oficinas", empresas);
check("frase propia incompleta → no coincide", ids(r) === "", ids(r));

r = empresasDeAviso("Adquisición de software y obra de pavimentación", "", empresas);
check("un aviso puede ser de varias empresas", ids(r) === "obra,ti", ids(r));

r = empresasDeAviso("Mantenimiento de software y soporte de sistemas", "", empresas);
check("ordena por puntaje", r[0]?.empresa_perfil_id === "ti" && r[0].puntaje >= 2, JSON.stringify(r));

check("empresa sin criterio nunca coincide", !empresasDeAviso("vacía", "vacía", [vacia]).length);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
