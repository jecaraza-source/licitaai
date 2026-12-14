import { z } from "zod";
import { apiRoute, ApiError } from "@/lib/api";
import {
  ESTADOS_CORREO,
  SIN_EMPRESA,
  direccionDeEntrada,
  type BandejaCorreos,
  type EmpresaFiltroCorreos,
  type EstadoCorreo,
} from "@/lib/correos-compras-mx";
import { criterioDeEmpresa, type EmpresaCriterio } from "@/lib/correos-empresas";
import { SELECT_RESUMEN, aResumen, type FilaCorreoConJoins } from "./compartido";

const querySchema = z.object({
  estado: z.enum(ESTADOS_CORREO).optional().default("PENDIENTE"),
  page: z.coerce.number().int().optional().default(1).transform((v) => Math.max(1, v)),
  pageSize: z.coerce
    .number()
    .int()
    .optional()
    .default(25)
    .transform((v) => Math.min(100, Math.max(1, v))),
  // Empresa de la organización (uuid) o "ninguna" para los que no coinciden con ninguna.
  empresa: z.union([z.string().uuid(), z.literal(SIN_EMPRESA)]).optional(),
});

// Bandeja de correos de Compras MX de la empresa del usuario (RLS limita a su
// organización). La lista no trae el cuerpo: se pide al abrir cada correo.
export const GET = apiRoute({ querySchema }, async ({ ctx, query }) => {
  const { estado, page, pageSize, empresa } = query;
  const from = (page - 1) * pageSize;

  // Con filtro de empresa, la relación se embebe con !inner (sólo los que
  // coinciden con esa empresa) o se exige que no exista ninguna coincidencia.
  const conEmpresa = empresa && empresa !== SIN_EMPRESA;
  const embebidoFiltro = conEmpresa
    ? "filtro:correos_compras_mx_empresas!inner(empresa_perfil_id)"
    : empresa === SIN_EMPRESA
      ? "filtro:correos_compras_mx_empresas(empresa_perfil_id)"
      : null;
  const selectLista = embebidoFiltro ? `${SELECT_RESUMEN}, ${embebidoFiltro}` : SELECT_RESUMEN;
  const selectConteo = embebidoFiltro ? `id, ${embebidoFiltro}` : "id";

  const sinEmpresa = empresa === SIN_EMPRESA;

  let consultaLista = ctx.supabase
    .from("correos_compras_mx")
    .select(selectLista, { count: "exact" })
    .eq("estado", estado);
  if (conEmpresa) consultaLista = consultaLista.eq("filtro.empresa_perfil_id", empresa);
  if (sinEmpresa) consultaLista = consultaLista.is("filtro", null);

  const consultasConteo = ESTADOS_CORREO.map((e) => {
    let q = ctx.supabase.from("correos_compras_mx").select(selectConteo, { count: "exact", head: true }).eq("estado", e);
    if (conEmpresa) q = q.eq("filtro.empresa_perfil_id", empresa);
    if (sinEmpresa) q = q.is("filtro", null);
    return q;
  });

  const [lista, org, empresas, ...conteos] = await Promise.all([
    consultaLista.order("recibido_en", { ascending: false }).range(from, from + pageSize - 1),
    ctx.supabase.from("organizations").select("alias_correo").eq("id", ctx.organizationId).maybeSingle(),
    ctx.supabase
      .from("empresa_perfil")
      .select("id, razon_social, objeto_social, giro, palabras_clave_compras")
      .eq("organization_id", ctx.organizationId)
      .order("razon_social"),
    ...consultasConteo,
  ]);

  if (lista.error) throw ApiError.internal();

  const dominio = process.env.CORREO_ENTRADA_DOMINIO;
  const direccion = dominio && org.data?.alias_correo ? direccionDeEntrada(org.data.alias_correo, dominio) : null;

  const filtroEmpresas: EmpresaFiltroCorreos[] = ((empresas.data ?? []) as EmpresaCriterio[]).map((e) => ({
    id: e.id,
    razon_social: e.razon_social?.trim() || "Empresa sin nombre",
    criterio: criterioDeEmpresa(e).origen,
  }));

  const respuesta: BandejaCorreos = {
    items: ((lista.data ?? []) as unknown as FilaCorreoConJoins[]).map(aResumen),
    total: lista.count ?? 0,
    conteos: Object.fromEntries(ESTADOS_CORREO.map((e, i) => [e, conteos[i].count ?? 0])) as Record<EstadoCorreo, number>,
    direccion,
    empresas: filtroEmpresas,
  };
  return { data: respuesta };
});
