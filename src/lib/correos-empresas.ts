// Lógica pura para asignar cada aviso de Compras MX a la(s) empresa(s) de la
// organización cuyo objeto social coincide con lo que pide el aviso.
//
// Cada empresa tiene un criterio: sus palabras clave propias
// (`empresa_perfil.palabras_clave_compras`) o, si no tiene, las que se sacan
// de su objeto social y su giro. Un aviso coincide con una empresa cuando
// menciona al menos UMBRAL_TERMINOS términos distintos de su criterio, o uno
// solo si está en el asunto (el asunto suele ser el nombre del procedimiento;
// el cuerpo trae además el pie de página del sistema, que no debe bastar).
//
// Es una sugerencia para filtrar la bandeja: no cambia el estado del correo
// ni decide por el usuario. Sin React ni Supabase, para probarla sin base.

/** Términos distintos que deben aparecer en el cuerpo para que haya coincidencia. */
export const UMBRAL_TERMINOS = 2;

/** Máximo de palabras clave por empresa (la base también lo limita). */
export const MAX_PALABRAS_CLAVE = 60;

/**
 * Palabras que no distinguen a una empresa de otra: artículos, preposiciones y
 * la redacción de cajón de cualquier objeto social ("la sociedad tiene por
 * objeto… y en general la realización de todo tipo de actos de comercio
 * lícitos"). Se comparan ya normalizadas (sin acentos, minúsculas).
 */
const PALABRAS_VACIAS = new Set(
  [
    // gramática
    "a", "al", "ante", "bajo", "con", "contra", "de", "del", "desde", "durante", "e", "el", "en", "entre",
    "hacia", "hasta", "la", "las", "lo", "los", "mediante", "o", "para", "por", "segun", "sin", "sobre",
    "su", "sus", "tal", "tales", "u", "un", "una", "unas", "unos", "y", "que", "cual", "cuales", "como",
    "otro", "otros", "otra", "otras", "dicho", "dicha", "dichos", "dichas", "este", "esta", "estos",
    "estas", "ese", "esa", "esos", "esas", "todo", "toda", "todos", "todas", "cada", "cualquier",
    "cualquiera", "mismo", "misma", "mismos", "mismas", "asi", "ser", "sea", "sean", "es", "son",
    "se", "le", "les", "no", "si", "mas", "muy", "tipo", "tipos", "clase", "clases", "etc",
    // redacción de cajón de un objeto social
    "sociedad", "objeto", "objetos", "tiene", "general", "generales", "acto", "actos", "comercio",
    "licito", "licitos", "licita", "licitas", "relacionado", "relacionados", "relacionada",
    "relacionadas", "anterior", "anteriores", "necesario", "necesarios", "necesaria", "necesarias",
    "realizacion", "realizar", "celebracion", "celebrar", "actuar", "prestacion", "prestar",
    "operacion", "operaciones", "persona", "personas", "fisica", "fisicas", "moral", "morales",
    "empresa", "empresas", "compania", "companias", "mexico", "extranjero", "nacional", "nacionales",
    "internacional", "internacionales", "pais", "republica", "mexicana", "mexicanos", "lugar",
    "compra", "venta", "compraventa", "adquisicion", "adquirir", "enajenacion", "enajenar",
    "arrendamiento", "subarrendamiento", "comision", "comisionista", "consignacion", "distribucion",
    "importacion", "exportacion", "representacion", "agente", "administracion", "administrar",
    "explotacion", "desarrollo", "desarrollar", "servicio", "servicios", "contrato", "contratos",
    "convenio", "convenios", "industria", "industrial", "industriales", "comercial", "comerciales",
    "entre", "incluyendo", "incluye", "forma", "manera", "fin", "fines", "relacion", "derecho",
    "derechos", "obligacion", "bien", "bienes",
    // lo que trae cualquier aviso de Compras MX
    "compras", "mx", "comprasmx", "gob", "gobierno", "procedimiento", "procedimientos", "licitacion",
    "licitaciones", "publica", "publico", "publicas", "publicos", "invitacion", "convocatoria",
    "aviso", "avisos", "correo", "electronico", "notificacion", "dependencia", "entidad", "unidad",
    "compradora", "numero", "expediente", "fecha", "hora", "consulta", "consultar", "plataforma",
  ],
);

/** Minúsculas, sin acentos y solo letras/números separados por espacio. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

// Sufijos que se quitan para que "sistemas" y "sistema", o "pavimentación" y
// "pavimento", cuenten como el mismo término. El más largo primero; se quita
// uno solo y la raíz debe quedar de al menos 4 letras.
const SUFIJOS = [
  "aciones", "iciones", "amientos", "imientos", "amiento", "imiento", "ciones", "mente", "acion",
  "icion", "idades", "idad", "cion", "ivos", "ivas", "ales", "ivo", "iva", "es", "os", "as", "al",
  "s", "o", "a", "e",
];

/** Raíz de una palabra ya normalizada. */
export function raiz(palabra: string): string {
  for (const s of SUFIJOS) {
    if (palabra.endsWith(s) && palabra.length - s.length >= 4) return palabra.slice(0, -s.length);
  }
  return palabra;
}

/** Palabras con significado de un texto: sin vacías, sin números y de 4 letras o más. */
function palabrasUtiles(texto: string): string[] {
  return normalizar(texto)
    .split(" ")
    .filter((p) => p.length >= 4 && !/^\d+$/.test(p) && !PALABRAS_VACIAS.has(p));
}

/**
 * Palabras clave que se sacan del objeto social y del giro, en orden de
 * aparición y sin repetir raíces. Es lo que se usa cuando la empresa no tiene
 * palabras clave propias.
 */
export function palabrasClaveDeObjeto(objetoSocial: string | null | undefined, giro?: string | null): string[] {
  const vistas = new Set<string>();
  const salida: string[] = [];
  for (const p of palabrasUtiles(`${giro ?? ""} ${objetoSocial ?? ""}`)) {
    const r = raiz(p);
    if (vistas.has(r)) continue;
    vistas.add(r);
    salida.push(p);
    if (salida.length >= MAX_PALABRAS_CLAVE) break;
  }
  return salida;
}

/**
 * Lista de palabras clave escrita por el usuario ("software, bases de datos;
 * soporte técnico") → términos limpios. Una frase de varias palabras se
 * conserva como un solo término y coincide solo si aparece completa.
 */
export function limpiarPalabrasClave(entrada: string | readonly string[]): string[] {
  const partes = typeof entrada === "string" ? entrada.split(/[,;\n]+/) : entrada;
  const vistas = new Set<string>();
  const salida: string[] = [];
  for (const parte of partes) {
    const t = parte.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!t) continue;
    const clave = normalizar(t);
    if (!clave || vistas.has(clave)) continue;
    vistas.add(clave);
    salida.push(t);
    if (salida.length >= MAX_PALABRAS_CLAVE) break;
  }
  return salida;
}

export interface EmpresaCriterio {
  id: string;
  razon_social: string | null;
  objeto_social: string | null;
  giro: string | null;
  palabras_clave_compras: readonly string[] | null;
}

export type OrigenCriterio = "PALABRAS_CLAVE" | "OBJETO_SOCIAL" | "SIN_CRITERIO";

/** Términos con los que se busca a una empresa y de dónde salen. */
export function criterioDeEmpresa(e: EmpresaCriterio): { terminos: string[]; origen: OrigenCriterio } {
  const propias = limpiarPalabrasClave(e.palabras_clave_compras ?? []);
  if (propias.length > 0) return { terminos: propias, origen: "PALABRAS_CLAVE" };
  const derivadas = palabrasClaveDeObjeto(e.objeto_social, e.giro);
  if (derivadas.length > 0) return { terminos: derivadas, origen: "OBJETO_SOCIAL" };
  return { terminos: [], origen: "SIN_CRITERIO" };
}

/** Un término (palabra o frase) como secuencia de raíces. */
function raicesDeTermino(termino: string): string[] {
  return normalizar(termino)
    .split(" ")
    .filter((p) => p && !PALABRAS_VACIAS.has(p))
    .map(raiz);
}

/** ¿La secuencia `aguja` aparece seguida dentro de `pajar`? */
function contieneSecuencia(pajar: readonly string[], aguja: readonly string[]): boolean {
  if (aguja.length === 0 || aguja.length > pajar.length) return false;
  if (aguja.length === 1) return pajar.includes(aguja[0]);
  for (let i = 0; i + aguja.length <= pajar.length; i++) {
    let ok = true;
    for (let j = 0; j < aguja.length; j++) {
      if (pajar[i + j] !== aguja[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

const raicesDeTexto = (texto: string) =>
  normalizar(texto)
    .split(" ")
    .filter((p) => p && !PALABRAS_VACIAS.has(p))
    .map(raiz);

export interface CoincidenciaEmpresa {
  empresa_perfil_id: string;
  /** Términos distintos encontrados; los del asunto cuentan doble. */
  puntaje: number;
  /** Los términos del criterio que aparecieron, como los tiene la empresa. */
  coincidencias: string[];
}

/**
 * Empresas con las que coincide un aviso, de mayor a menor puntaje. Coincide
 * si al menos un término está en el asunto o si al menos UMBRAL_TERMINOS
 * términos distintos están en el cuerpo. Empresas sin objeto social ni
 * palabras clave nunca coinciden.
 */
export function empresasDeAviso(
  asunto: string,
  cuerpo: string,
  empresas: readonly EmpresaCriterio[],
): CoincidenciaEmpresa[] {
  const enAsunto = raicesDeTexto(asunto);
  const enTodo = [...enAsunto, ...raicesDeTexto(cuerpo)];
  const salida: CoincidenciaEmpresa[] = [];

  for (const e of empresas) {
    const { terminos } = criterioDeEmpresa(e);
    const coincidencias: string[] = [];
    let deAsunto = 0;
    for (const t of terminos) {
      const r = raicesDeTermino(t);
      if (r.length === 0) continue;
      if (contieneSecuencia(enAsunto, r)) {
        coincidencias.push(t);
        deAsunto++;
      } else if (contieneSecuencia(enTodo, r)) {
        coincidencias.push(t);
      }
    }
    if (deAsunto >= 1 || coincidencias.length >= UMBRAL_TERMINOS) {
      salida.push({ empresa_perfil_id: e.id, puntaje: coincidencias.length + deAsunto, coincidencias });
    }
  }

  return salida.sort((a, b) => b.puntaje - a.puntaje);
}
