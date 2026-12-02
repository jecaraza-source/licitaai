// Unit tests de _shared/documento-storage.ts: procesar-documento debe leer
// el archivo del bucket donde realmente se subió (originales o requeridos).
// Run: npx tsx tests/unit/documento-storage.test.mjs
import { descargarDocumentoLicitacion } from "../../supabase/functions/_shared/documento-storage.ts";

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
}

// Doble de supabase.storage: `objetos` = { bucket: Set(rutas) }.
function storageFalso(objetos) {
  const llamadas = [];
  return {
    llamadas,
    storage: {
      from(bucket) {
        return {
          async download(path) {
            llamadas.push(bucket);
            if (objetos[bucket]?.has(path)) return { data: new Blob(["%PDF-1.4"]), error: null };
            return { data: null, error: { message: "Object not found" } };
          },
        };
      },
    },
  };
}

const RUTA = "org/lic/1733160296000-Propuesta_Economica.pdf";

{
  const s = storageFalso({ "documentos-originales": new Set([RUTA]) });
  const r = await descargarDocumentoLicitacion(s, RUTA);
  check("documento de la convocante se lee de documentos-originales", r.bucket === "documentos-originales");
  check("no consulta documentos-requeridos si ya lo encontró", s.llamadas.length === 1, String(s.llamadas));
}

{
  const s = storageFalso({ "documentos-requeridos": new Set([RUTA]) });
  const r = await descargarDocumentoLicitacion(s, RUTA);
  check("documento de un requisito se lee de documentos-requeridos", r.bucket === "documentos-requeridos");
  check("devuelve el archivo", r.archivo instanceof Blob && r.archivo.size > 0);
}

{
  const s = storageFalso({});
  let mensaje = "";
  try {
    await descargarDocumentoLicitacion(s, RUTA);
  } catch (e) {
    mensaje = e.message;
  }
  check(
    "si no está en ningún bucket lanza el error de siempre",
    mensaje === "No se pudo descargar el archivo: Object not found",
    mensaje,
  );
  check("intentó ambos buckets", s.llamadas.join(",") === "documentos-originales,documentos-requeridos");
}

console.log(`\n${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
