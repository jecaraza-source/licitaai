import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { empresasDeAviso, type EmpresaCriterio } from "@/lib/correos-empresas";

// Recalcula a qué empresa(s) de la organización corresponde cada correo de
// Compras MX (tabla derivada correos_compras_mx_empresas). Se llama al recibir
// un correo (webhook, service_role) y al guardar el perfil de una empresa
// (sesión del usuario, con RLS). Nunca toca el correo recibido.

// Acepta el cliente sin tipar de las rutas (ctx.supabase) y el tipado del webhook.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any, any, any>;

/** Correos que se reclasifican cuando cambia una empresa (los más recientes). */
const MAX_CORREOS = 1000;
const LOTE = 200;

export interface ResultadoClasificacion {
  correos: number;
  coincidencias: number;
}

export async function clasificarCorreos(
  cliente: Cliente,
  organizationId: string,
  opts: { correoIds?: string[] } = {},
): Promise<ResultadoClasificacion> {
  const supabase = cliente as unknown as SupabaseClient<Database>;
  const { data: empresas, error: errorEmpresas } = await supabase
    .from("empresa_perfil")
    .select("id, razon_social, objeto_social, giro, palabras_clave_compras")
    .eq("organization_id", organizationId);
  if (errorEmpresas) throw errorEmpresas;

  let consulta = supabase
    .from("correos_compras_mx")
    .select("id, asunto, cuerpo_texto")
    .eq("organization_id", organizationId)
    .order("recibido_en", { ascending: false })
    .limit(MAX_CORREOS);
  if (opts.correoIds) consulta = consulta.in("id", opts.correoIds);
  const { data: correos, error: errorCorreos } = await consulta;
  if (errorCorreos) throw errorCorreos;
  if (!correos || correos.length === 0) return { correos: 0, coincidencias: 0 };

  const criterios = (empresas ?? []) as EmpresaCriterio[];
  const filas = correos.flatMap((c) =>
    empresasDeAviso(c.asunto, c.cuerpo_texto, criterios).map((m) => ({
      correo_id: c.id,
      empresa_perfil_id: m.empresa_perfil_id,
      organization_id: organizationId,
      puntaje: m.puntaje,
      coincidencias: m.coincidencias,
    })),
  );

  const ids = correos.map((c) => c.id);
  for (let i = 0; i < ids.length; i += LOTE) {
    const { error } = await supabase
      .from("correos_compras_mx_empresas")
      .delete()
      .eq("organization_id", organizationId)
      .in("correo_id", ids.slice(i, i + LOTE));
    if (error) throw error;
  }
  for (let i = 0; i < filas.length; i += LOTE) {
    const { error } = await supabase.from("correos_compras_mx_empresas").insert(filas.slice(i, i + LOTE));
    if (error) throw error;
  }

  return { correos: correos.length, coincidencias: filas.length };
}

/**
 * Tras guardar el perfil de una empresa (su objeto social, giro o palabras
 * clave pudieron cambiar) se recalculan los correos de la organización. Es
 * secundario: si falla, el perfil ya quedó guardado y no se reporta error.
 */
export async function reclasificarTrasGuardarEmpresa(supabase: Cliente, organizationId: string): Promise<void> {
  try {
    await clasificarCorreos(supabase, organizationId);
  } catch {
    console.error("[clasificar-correos] no se pudieron reclasificar los correos de la organización");
  }
}
