// Markdown → árbol de nodos para mostrar con formato las respuestas de la IA
// (chat del documento y preguntas de referencias legales).
//
// El modelo responde en Markdown (### títulos, **negritas**, listas con
// guion). Antes se pintaba tal cual con `whitespace-pre-wrap` y el usuario
// veía los símbolos. Este parser convierte el texto en un árbol de nodos
// que `<Markdown>` pinta como elementos de React:
//   - nunca produce HTML como cadena ni usa dangerouslySetInnerHTML: el
//     texto del modelo solo llega al DOM como nodos de texto, así que una
//     etiqueta <script> dentro de la respuesta se muestra como texto;
//   - los enlaces solo se aceptan con http(s):// (nada de javascript:,
//     data:, etc.); cualquier otro se queda como texto;
//   - tolera texto incompleto (p. ej. una respuesta que llega por partes):
//     un `**` sin cierre se muestra tal cual.
//
// No se usa una librería (react-markdown arrastra unified/remark/micromark
// al bundle cliente) — el subconjunto que produce el modelo es acotado:
// títulos, párrafos, negritas/cursivas, código, listas (anidadas),
// citas, separadores y tablas GFM.
//
// Sin lookbehind en las regex: Safari < 16.4 no lo soporta y un error de
// sintaxis rompería el módulo completo en esos iPhone.

export type InlineNode =
  | { t: "text"; v: string }
  | { t: "strong"; c: InlineNode[] }
  | { t: "em"; c: InlineNode[] }
  | { t: "del"; c: InlineNode[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: InlineNode[] }
  | { t: "br" };

export type Alineacion = "left" | "center" | "right" | null;

export type BlockNode =
  | { t: "heading"; level: number; c: InlineNode[] }
  | { t: "p"; c: InlineNode[] }
  | { t: "list"; ordered: boolean; start: number; items: BlockNode[][] }
  | { t: "quote"; c: BlockNode[] }
  | { t: "hr" }
  | { t: "code"; v: string }
  | { t: "table"; align: Alineacion[]; head: InlineNode[][]; rows: InlineNode[][][] };

// ---------------------------------------------------------------------------
// Bloques
// ---------------------------------------------------------------------------

const RE_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RE_HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const RE_QUOTE = /^ {0,3}>[ \t]?/;
const RE_FENCE = /^ {0,3}(`{3,}|~{3,})/;
const RE_LIST = /^([ \t]*)([-*+]|(\d{1,9})[.)])(?:[ \t]+(.*))?$/;
const RE_TABLE_SEP = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/** Ancho de la sangría inicial (un tab cuenta como 4). */
function sangria(linea: string): number {
  let n = 0;
  for (const ch of linea) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

/** Quita hasta `n` columnas de sangría. */
function quitarSangria(linea: string, n: number): string {
  let i = 0;
  let col = 0;
  while (i < linea.length && col < n) {
    if (linea[i] === " ") col++;
    else if (linea[i] === "\t") col += 4;
    else break;
    i++;
  }
  return linea.slice(i);
}

function esBlanca(linea: string): boolean {
  return linea.trim() === "";
}

function celdas(linea: string): string[] {
  let s = linea.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const out: string[] = [];
  let actual = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      actual += "|";
      i++;
    } else if (s[i] === "|") {
      out.push(actual.trim());
      actual = "";
    } else {
      actual += s[i];
    }
  }
  out.push(actual.trim());
  return out;
}

function esInicioDeTabla(lineas: string[], i: number): boolean {
  const l = lineas[i];
  const sig = lineas[i + 1];
  return l !== undefined && sig !== undefined && l.includes("|") && RE_TABLE_SEP.test(sig) && sig.includes("-");
}

/** ¿Esta línea abre un bloque que interrumpe un párrafo? */
function interrumpeParrafo(lineas: string[], i: number): boolean {
  const l = lineas[i];
  if (RE_HEADING.test(l) || RE_HR.test(l) || RE_QUOTE.test(l) || RE_FENCE.test(l)) return true;
  const m = RE_LIST.exec(l);
  // Como en CommonMark: una lista ordenada solo corta un párrafo si empieza en 1
  // (evita que "2024. fue un año…" se vuelva lista), y el ítem no puede ir vacío.
  if (m && m[4] && (!m[3] || m[3] === "1")) return true;
  return esInicioDeTabla(lineas, i);
}

function parseBloques(lineas: string[]): BlockNode[] {
  const out: BlockNode[] = [];
  let i = 0;

  while (i < lineas.length) {
    const linea = lineas[i];

    if (esBlanca(linea)) {
      i++;
      continue;
    }

    // Bloque de código cercado.
    const fence = RE_FENCE.exec(linea);
    if (fence) {
      const marca = fence[1];
      const cuerpo: string[] = [];
      i++;
      while (i < lineas.length && !lineas[i].trim().startsWith(marca)) {
        cuerpo.push(lineas[i]);
        i++;
      }
      i++; // cierre (o fin del texto, si llegó incompleto)
      out.push({ t: "code", v: cuerpo.join("\n") });
      continue;
    }

    const h = RE_HEADING.exec(linea);
    if (h) {
      out.push({ t: "heading", level: h[1].length, c: parseInline(h[2] ?? "") });
      i++;
      continue;
    }

    if (RE_HR.test(linea)) {
      out.push({ t: "hr" });
      i++;
      continue;
    }

    if (RE_QUOTE.test(linea)) {
      const cuerpo: string[] = [];
      while (i < lineas.length && RE_QUOTE.test(lineas[i])) {
        cuerpo.push(lineas[i].replace(RE_QUOTE, ""));
        i++;
      }
      out.push({ t: "quote", c: parseBloques(cuerpo) });
      continue;
    }

    if (esInicioDeTabla(lineas, i)) {
      const head = celdas(linea);
      const align: Alineacion[] = celdas(lineas[i + 1]).map((c) => {
        const izq = c.startsWith(":");
        const der = c.endsWith(":");
        return izq && der ? "center" : der ? "right" : izq ? "left" : null;
      });
      i += 2;
      const rows: InlineNode[][][] = [];
      while (i < lineas.length && !esBlanca(lineas[i]) && lineas[i].includes("|")) {
        const fila = celdas(lineas[i]);
        rows.push(head.map((_, k) => parseInline(fila[k] ?? "")));
        i++;
      }
      out.push({ t: "table", align: head.map((_, k) => align[k] ?? null), head: head.map(parseInline), rows });
      continue;
    }

    const lista = RE_LIST.exec(linea);
    if (lista) {
      i = parseLista(lineas, i, out);
      continue;
    }

    // Párrafo: las líneas sueltas se conservan como saltos de línea (el modelo
    // las usa así, y antes se mostraban con whitespace-pre-wrap).
    const parrafo: string[] = [linea.trim()];
    i++;
    while (i < lineas.length && !esBlanca(lineas[i]) && !interrumpeParrafo(lineas, i)) {
      parrafo.push(lineas[i].trim());
      i++;
    }
    const c: InlineNode[] = [];
    parrafo.forEach((l, k) => {
      if (k > 0) c.push({ t: "br" });
      c.push(...parseInline(l));
    });
    out.push({ t: "p", c });
  }

  return out;
}

/** Lee una lista que empieza en `inicio`; la agrega a `out` y devuelve el índice siguiente. */
function parseLista(lineas: string[], inicio: number, out: BlockNode[]): number {
  const primera = RE_LIST.exec(lineas[inicio])!;
  const base = sangria(primera[1]);
  const ordenada = primera[3] !== undefined;
  const start = ordenada ? Number(primera[3]) : 1;

  const items: string[][] = [];
  let i = inicio;

  while (i < lineas.length) {
    const m = RE_LIST.exec(lineas[i]);
    if (!m || sangria(m[1]) !== base || (m[3] !== undefined) !== ordenada) break;

    // Contenido del ítem: el texto tras el marcador y las líneas siguientes
    // con más sangría (sublistas, continuaciones) o pegadas sin línea en blanco.
    const contenido = sangria(m[1]) + m[2].length + 1;
    const cuerpo: string[] = [m[4] ?? ""];
    i++;
    while (i < lineas.length) {
      const l = lineas[i];
      if (esBlanca(l)) {
        // Una línea en blanco sigue dentro de la lista solo si después viene
        // otro ítem de esta lista o contenido con sangría.
        let j = i;
        while (j < lineas.length && esBlanca(lineas[j])) j++;
        if (j >= lineas.length) {
          i = j;
          break;
        }
        const sig = RE_LIST.exec(lineas[j]);
        const mismoNivel = sig && sangria(sig[1]) === base && (sig[3] !== undefined) === ordenada;
        if (sangria(lineas[j]) > base && !mismoNivel) {
          for (let k = i; k < j; k++) cuerpo.push("");
          i = j;
          continue;
        }
        if (!mismoNivel) {
          // Termina la lista; el resto se procesa como bloques normales.
          items.push(cuerpo);
          out.push({ t: "list", ordered: ordenada, start, items: items.map(parseBloques) });
          return i;
        }
        break; // sigue el siguiente ítem
      }
      const sig = RE_LIST.exec(l);
      if (sig && sangria(sig[1]) <= base) break; // ítem hermano (o lista de otro tipo)
      if (sangria(l) > base) {
        cuerpo.push(quitarSangria(l, Math.min(contenido, sangria(l))));
      } else if (sig || interrumpeParrafo(lineas, i)) {
        break;
      } else {
        cuerpo.push(l.trim()); // continuación perezosa del párrafo del ítem
      }
      i++;
    }
    items.push(cuerpo);
    // Saltar blancos entre ítems.
    while (i < lineas.length && esBlanca(lineas[i])) {
      const j = i;
      let k = j;
      while (k < lineas.length && esBlanca(lineas[k])) k++;
      const sig = k < lineas.length ? RE_LIST.exec(lineas[k]) : null;
      if (sig && sangria(sig[1]) === base && (sig[3] !== undefined) === ordenada) i = k;
      else break;
    }
  }

  out.push({ t: "list", ordered: ordenada, start, items: items.map(parseBloques) });
  return i;
}

/** Convierte Markdown en bloques. Nunca lanza. */
export function parseMarkdown(texto: string): BlockNode[] {
  if (!texto) return [];
  return parseBloques(texto.replace(/\r\n?/g, "\n").split("\n"));
}

// ---------------------------------------------------------------------------
// Inline
// ---------------------------------------------------------------------------

type Patron = {
  re: RegExp;
  /** Construye el nodo; `null` = la coincidencia no vale aquí (se sigue buscando). */
  nodo: (m: RegExpExecArray, texto: string) => InlineNode | null;
};

const ES_PALABRA = /[\p{L}\p{N}_]/u;

/** Para `_` y `__`: no abrir ni cerrar dentro de una palabra (snake_case). */
function bordeDePalabra(m: RegExpExecArray, texto: string): boolean {
  const antes = texto[m.index - 1];
  const despues = texto[m.index + m[0].length];
  return !(antes && ES_PALABRA.test(antes)) && !(despues && ES_PALABRA.test(despues));
}

// El orden importa en empates (misma posición): código, escape, enlace,
// negrita antes que cursiva.
const PATRONES: Patron[] = [
  { re: /`([^`\n]+)`/g, nodo: (m) => ({ t: "code", v: m[1] }) },
  { re: /\\([\\`*_{}[\]()#+\-.!>|~])/g, nodo: (m) => ({ t: "text", v: m[1] }) },
  {
    re: /\[([^\]\n]+)\]\((https?:\/\/[^\s()<>]+)\)/g,
    nodo: (m) => ({ t: "link", href: m[2], c: parseInline(m[1]) }),
  },
  { re: /\*\*(?=\S)([\s\S]*?\S)\*\*/g, nodo: (m) => ({ t: "strong", c: parseInline(m[1]) }) },
  {
    re: /__(?=\S)([\s\S]*?\S)__/g,
    nodo: (m, texto) => (bordeDePalabra(m, texto) ? { t: "strong", c: parseInline(m[1]) } : null),
  },
  { re: /~~(?=\S)([\s\S]*?\S)~~/g, nodo: (m) => ({ t: "del", c: parseInline(m[1]) }) },
  { re: /\*(?=[^\s*])([^*]*?[^\s*])\*/g, nodo: (m) => ({ t: "em", c: parseInline(m[1]) }) },
  {
    re: /_(?=[^\s_])([^_]*?[^\s_]|[^\s_])_/g,
    nodo: (m, texto) => (bordeDePalabra(m, texto) ? { t: "em", c: parseInline(m[1]) } : null),
  },
];

/** Primera coincidencia válida de `p` desde `desde`. */
function buscar(p: Patron, texto: string, desde: number): { m: RegExpExecArray; nodo: InlineNode } | null {
  p.re.lastIndex = desde;
  let m: RegExpExecArray | null;
  while ((m = p.re.exec(texto))) {
    const nodo = p.nodo(m, texto);
    if (nodo) return { m, nodo };
    p.re.lastIndex = m.index + 1;
  }
  return null;
}

export function parseInline(texto: string): InlineNode[] {
  const out: InlineNode[] = [];
  let pos = 0;
  let pendiente = "";

  const volcar = () => {
    if (pendiente) out.push({ t: "text", v: pendiente });
    pendiente = "";
  };

  while (pos < texto.length) {
    let mejor: { m: RegExpExecArray; nodo: InlineNode } | null = null;
    for (const p of PATRONES) {
      const r = buscar(p, texto, pos);
      if (r && (!mejor || r.m.index < mejor.m.index)) mejor = r;
    }
    if (!mejor) break;
    pendiente += texto.slice(pos, mejor.m.index);
    if (mejor.nodo.t === "text") {
      pendiente += mejor.nodo.v; // escape: se une al texto vecino
    } else {
      volcar();
      out.push(mejor.nodo);
    }
    pos = mejor.m.index + mejor.m[0].length;
  }
  pendiente += texto.slice(pos);
  volcar();
  return out;
}
