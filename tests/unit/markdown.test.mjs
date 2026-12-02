// Markdown de las respuestas de la IA → árbol de nodos (src/lib/markdown.ts)
// y su render con <Markdown> (sin HTML crudo).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMarkdown, parseInline } from "../../src/lib/markdown.ts";
import { Markdown } from "../../src/components/ui/markdown.tsx";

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
const json = (x) => JSON.stringify(x);
const html = (texto) => renderToStaticMarkup(createElement(Markdown, { texto }));

// --- inline ---------------------------------------------------------------
check(
  "negrita",
  json(parseInline("Según el **Artículo 99** del")) ===
    json([
      { t: "text", v: "Según el " },
      { t: "strong", c: [{ t: "text", v: "Artículo 99" }] },
      { t: "text", v: " del" },
    ]),
);
check("cursiva con *", json(parseInline("*hola*")) === json([{ t: "em", c: [{ t: "text", v: "hola" }] }]));
check("negrita con cursiva dentro", parseInline("**a *b* c**")[0].c[1].t === "em");
check("código", json(parseInline("usa `p_org`")) === json([{ t: "text", v: "usa " }, { t: "code", v: "p_org" }]));
check("snake_case no se vuelve cursiva", json(parseInline("resolver_modelo_ia")) === json([{ t: "text", v: "resolver_modelo_ia" }]));
check("_cursiva_ con guion bajo", parseInline("es _muy_ claro")[1].t === "em");
check("multiplicación con espacios no es cursiva", parseInline("5 * 3 * 2").length === 1);
check("** sin cierre queda como texto (respuesta incompleta)", json(parseInline("**precios")) === json([{ t: "text", v: "**precios" }]));
check("escape \\* se muestra literal", json(parseInline("\\*no\\*")) === json([{ t: "text", v: "*no*" }]));
check(
  "cita [Fuente 2 — RLAASSP, Art. 99] intacta",
  json(parseInline("[Fuente 2 — RLAASSP, Art. 99].")) === json([{ t: "text", v: "[Fuente 2 — RLAASSP, Art. 99]." }]),
);
check("enlace https", parseInline("[DOF](https://www.dof.gob.mx/x)")[0].t === "link");
check("enlace javascript: no se acepta", parseInline("[x](javascript:alert(1))").every((n) => n.t === "text"));
check("enlace data: no se acepta", parseInline("[x](data:text/html,hi)").every((n) => n.t === "text"));

// --- bloques --------------------------------------------------------------
const respuesta = [
  '### ¿Cómo se determina si un precio es "no conveniente"?',
  "Según el **Artículo 99 del RLAASSP**, apartado B, se calcula así:",
  "- Se identifican los **precios preponderantes** (aquellos con diferencia menor al 5%).",
  "- Se obtiene su promedio.",
  "- Cualquier precio **igual o inferior** a ese resultado se considera **no conveniente** [Fuente 2 — RLAASSP, Art. 99].",
  "",
  "### Procedimiento cuando se detecta un precio no conveniente",
  "La convocante **puede** enviar al licitante un escrito para que:",
  "- No deriva de conductas que dañen la libre concurrencia.",
  "- Garantiza la calidad de los bienes o servicios.",
  "",
  "**Consecuencias:**",
].join("\n");
const bloques = parseMarkdown(respuesta);
check(
  "respuesta real: título, párrafo, lista, título, párrafo, lista, párrafo",
  json(bloques.map((b) => b.t)) === json(["heading", "p", "list", "heading", "p", "list", "p"]),
  json(bloques.map((b) => b.t)),
);
check("respuesta real: nivel del título", bloques[0].level === 3);
check("respuesta real: 3 ítems en la primera lista", bloques[2].items.length === 3);
check("la lista corta el párrafo sin línea en blanco", bloques[1].t === "p" && bloques[2].t === "list");

const ordenada = parseMarkdown("1. uno\n2. dos\n   - sub a\n   - sub b\n3. tres");
check("lista ordenada con sublista", ordenada.length === 1 && ordenada[0].ordered && ordenada[0].items.length === 3);
check("sublista dentro del ítem 2", ordenada[0].items[1].some((b) => b.t === "list" && b.items.length === 2));
check("lista que empieza en 3 conserva start", parseMarkdown("3. tres\n4. cuatro")[0].start === 3);
check("'2024. fue un año' no corta un párrafo", parseMarkdown("Texto\n2024. fue un año").length === 1);

const separada = parseMarkdown("- a\n\n- b\n\nFin");
check("lista con líneas en blanco entre ítems sigue siendo una", separada[0].t === "list" && separada[0].items.length === 2);
check("párrafo después de la lista", separada[1]?.t === "p");

const parrafo = parseMarkdown("línea uno\nlínea dos");
check("saltos de línea dentro del párrafo se conservan", parrafo[0].c.some((n) => n.t === "br"));
check("cita >", parseMarkdown("> nota\n> dos")[0].t === "quote");
check("separador ---", parseMarkdown("a\n\n---\n\nb")[1].t === "hr");
check("código cercado", parseMarkdown("```\nx = 1\n```")[0].v === "x = 1");
check("código cercado sin cierre no se pierde", parseMarkdown("```\nx = 1")[0].v === "x = 1");

const tabla = parseMarkdown("| Ley | Art. |\n|---|:-:|\n| LAASSP | 36 |\n| RLAASSP | 99 |");
check("tabla GFM", tabla[0].t === "table" && tabla[0].rows.length === 2 && tabla[0].align[1] === "center");
check("texto con | sin separador no es tabla", parseMarkdown("a | b")[0].t === "p");
check("CRLF", parseMarkdown("### T\r\n- a\r\n- b").length === 2);
check("texto vacío", parseMarkdown("").length === 0);

// --- render ---------------------------------------------------------------
const salida = html(respuesta);
check("render: sin ### ni ** a la vista", !salida.includes("###") && !salida.includes("**"));
check("render: <strong> y <ul><li>", salida.includes("<strong") && salida.includes("<ul") && salida.includes("<li"));
check("render: el título baja dos niveles (### → h5)", salida.includes("<h5"));
check("render: HTML del modelo se escapa", html("<script>alert(1)</script> **x**").includes("&lt;script&gt;"));
check("render: <img onerror> se escapa", !html('<img src=x onerror="alert(1)">').includes("<img"));
check(
  "render: enlace con rel noopener",
  html("[DOF](https://www.dof.gob.mx/)").includes('rel="noopener noreferrer nofollow"'),
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
