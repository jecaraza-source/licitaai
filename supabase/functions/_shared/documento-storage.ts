// Descarga del archivo de un registro de `documentos`.
//
// La tabla `documentos` no guarda en qué bucket quedó el archivo. Hay dos:
//   - `documentos-originales`: documentos de la convocante (bases, anexos,
//     actas, fallo…), la mayoría de las cargas.
//   - `documentos-requeridos`: documentos del licitante subidos contra un
//     requisito del checklist (documentos-tab.tsx, `ChecklistItemRow`).
// Ambos usan la misma convención de ruta `{org}/{licitacion}/{ts}-{nombre}`.
//
// Las dos cargas llaman a procesar-documento, que antes solo leía de
// `documentos-originales` y fallaba con "Object not found" para los
// requeridos. No se puede deducir el bucket del checklist: la carga dispara
// el procesamiento ANTES de ligar el documento al requisito. Por eso se
// intenta en orden y se usa el primer bucket donde exista el objeto.

export const BUCKETS_DOCUMENTOS = ["documentos-originales", "documentos-requeridos"] as const;
export type BucketDocumento = (typeof BUCKETS_DOCUMENTOS)[number];

// Tipo estructural mínimo para no depender del cliente concreto (permite
// probarlo con un doble en tests/unit).
interface StorageDescargable {
  storage: {
    from(bucket: string): {
      download(path: string): PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
    };
  };
}

export interface DocumentoDescargado {
  archivo: Blob;
  bucket: BucketDocumento;
}

/**
 * Descarga `storagePath` del primer bucket de documentos de licitación que lo
 * tenga. Lanza un Error con el mensaje del primer bucket si no está en
 * ninguno (mantiene el texto "No se pudo descargar el archivo: …").
 */
export async function descargarDocumentoLicitacion(
  service: StorageDescargable,
  storagePath: string,
): Promise<DocumentoDescargado> {
  let primerError: string | undefined;
  for (const bucket of BUCKETS_DOCUMENTOS) {
    const { data, error } = await service.storage.from(bucket).download(storagePath);
    if (data && !error) return { archivo: data, bucket };
    primerError ??= error?.message ?? "archivo vacío";
  }
  throw new Error(`No se pudo descargar el archivo: ${primerError}`);
}
