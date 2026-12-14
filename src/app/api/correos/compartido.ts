import type {
  AdjuntoCorreo,
  CorreoDetalle,
  CorreoResumen,
  EmpresaDeCorreo,
  EstadoCorreo,
  LicitacionDeCorreo,
} from "@/lib/correos-compras-mx";

// Lo que se pide a PostgREST para pintar un correo, con sus dos licitaciones
// (la asociada y la sugerida) por nombre de llave foránea: hay dos hacia la
// misma tabla y sin el nombre PostgREST no sabe cuál usar.
const LIC = "id, numero_expediente, titulo";
export const SELECT_RESUMEN = `id, de, asunto, recibido_en, estado, remitente_reconocido, adjuntos,
  licitacion:licitaciones!correos_compras_mx_licitacion_id_fkey(${LIC}),
  sugerencia:licitaciones!correos_compras_mx_sugerencia_licitacion_id_fkey(${LIC}),
  empresas:correos_compras_mx_empresas(empresa_perfil_id, puntaje, coincidencias, empresa:empresa_perfil(razon_social))`;
export const SELECT_DETALLE = `${SELECT_RESUMEN}, para, cuerpo_texto`;

export interface FilaCorreoConJoins {
  id: string;
  de: string;
  asunto: string;
  recibido_en: string;
  estado: string;
  remitente_reconocido: boolean;
  adjuntos: unknown;
  licitacion: LicitacionDeCorreo | null;
  sugerencia: LicitacionDeCorreo | null;
  empresas?: FilaEmpresaDeCorreo[] | null;
  para?: string[];
  cuerpo_texto?: string;
}

interface FilaEmpresaDeCorreo {
  empresa_perfil_id: string;
  puntaje: number;
  coincidencias: string[] | null;
  empresa: { razon_social: string | null } | null;
}

function aEmpresas(filas: FilaEmpresaDeCorreo[] | null | undefined): EmpresaDeCorreo[] {
  return (filas ?? [])
    .map((e) => ({
      id: e.empresa_perfil_id,
      razon_social: e.empresa?.razon_social?.trim() || "Empresa sin nombre",
      puntaje: e.puntaje,
      coincidencias: e.coincidencias ?? [],
    }))
    .sort((a, b) => b.puntaje - a.puntaje);
}

export function aResumen(f: FilaCorreoConJoins): CorreoResumen {
  return {
    id: f.id,
    de: f.de,
    asunto: f.asunto,
    recibido_en: f.recibido_en,
    estado: f.estado as EstadoCorreo,
    remitente_reconocido: f.remitente_reconocido,
    adjuntos: Array.isArray(f.adjuntos) ? (f.adjuntos as AdjuntoCorreo[]) : [],
    licitacion: f.licitacion,
    sugerencia: f.sugerencia,
    empresas: aEmpresas(f.empresas),
  };
}

export function aDetalle(f: FilaCorreoConJoins): CorreoDetalle {
  return { ...aResumen(f), para: f.para ?? [], cuerpo_texto: f.cuerpo_texto ?? "" };
}
