import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { parseMarkdown, type BlockNode, type InlineNode } from "@/lib/markdown";

// Muestra con formato el Markdown que responde la IA. El árbol sale de
// `parseMarkdown` y aquí solo se convierte en elementos de React: el texto
// del modelo nunca se inserta como HTML (ver src/lib/markdown.ts).

function Inline({ nodos }: { nodos: InlineNode[] }) {
  return (
    <>
      {nodos.map((n, i) => {
        switch (n.t) {
          case "text":
            return <Fragment key={i}>{n.v}</Fragment>;
          case "br":
            return <br key={i} />;
          case "strong":
            return (
              <strong key={i} className="font-semibold">
                <Inline nodos={n.c} />
              </strong>
            );
          case "em":
            return (
              <em key={i}>
                <Inline nodos={n.c} />
              </em>
            );
          case "del":
            return (
              <del key={i}>
                <Inline nodos={n.c} />
              </del>
            );
          case "code":
            return (
              <code key={i} className="rounded bg-foreground/[0.06] px-1 py-0.5 font-mono text-[0.85em]">
                {n.v}
              </code>
            );
          case "link":
            return (
              <a
                key={i}
                href={n.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-primary underline underline-offset-2"
              >
                <Inline nodos={n.c} />
              </a>
            );
        }
      })}
    </>
  );
}

const TITULOS = {
  1: "text-base font-semibold",
  2: "text-base font-semibold",
  3: "text-[0.95em] font-semibold",
} as const;

function Titulo({ level, children }: { level: number; children: ReactNode }) {
  // Los títulos del modelo van dentro de una tarjeta: se bajan dos niveles
  // para no competir con el título de la tarjeta.
  const Tag = (`h${Math.min(level + 2, 6)}`) as "h3" | "h4" | "h5" | "h6";
  const clase = TITULOS[level as 1 | 2 | 3] ?? "font-semibold";
  return <Tag className={cn("mt-4 mb-1 leading-snug first:mt-0", clase)}>{children}</Tag>;
}

function Bloques({ nodos, apretado = false }: { nodos: BlockNode[]; apretado?: boolean }) {
  return (
    <>
      {nodos.map((b, i) => {
        switch (b.t) {
          case "heading":
            return (
              <Titulo key={i} level={b.level}>
                <Inline nodos={b.c} />
              </Titulo>
            );
          case "p":
            // Dentro de un ítem de lista con un solo párrafo, sin márgenes extra.
            return apretado ? (
              <Inline key={i} nodos={b.c} />
            ) : (
              <p key={i} className="my-2 first:mt-0 last:mb-0">
                <Inline nodos={b.c} />
              </p>
            );
          case "list": {
            const Tag = b.ordered ? "ol" : "ul";
            return (
              <Tag
                key={i}
                start={b.ordered && b.start !== 1 ? b.start : undefined}
                className={cn(
                  "my-2 flex flex-col gap-1 pl-5 first:mt-0 last:mb-0",
                  b.ordered ? "list-decimal" : "list-disc",
                  "marker:text-muted-foreground"
                )}
              >
                {b.items.map((item, k) => (
                  <li key={k} className="pl-0.5">
                    <Bloques nodos={item} apretado={item.length === 1 && item[0].t === "p"} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "quote":
            return (
              <blockquote
                key={i}
                className="my-2 border-l-2 border-border pl-3 text-muted-foreground first:mt-0 last:mb-0"
              >
                <Bloques nodos={b.c} />
              </blockquote>
            );
          case "hr":
            return <hr key={i} className="my-3 border-border" />;
          case "code":
            return (
              <pre
                key={i}
                className="my-2 overflow-x-auto rounded-md bg-foreground/[0.06] p-3 font-mono text-xs first:mt-0 last:mb-0"
              >
                <code>{b.v}</code>
              </pre>
            );
          case "table":
            return (
              <div key={i} className="my-2 max-w-full overflow-x-auto first:mt-0 last:mb-0">
                <table className="w-full border-collapse text-left text-[0.95em]">
                  <thead>
                    <tr>
                      {b.head.map((c, k) => (
                        <th
                          key={k}
                          style={{ textAlign: b.align[k] ?? undefined }}
                          className="border-b border-border px-2 py-1 font-semibold"
                        >
                          <Inline nodos={c} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((fila, r) => (
                      <tr key={r}>
                        {fila.map((c, k) => (
                          <td
                            key={k}
                            style={{ textAlign: b.align[k] ?? undefined }}
                            className="border-b border-border/60 px-2 py-1 align-top"
                          >
                            <Inline nodos={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}

export function Markdown({ texto, className }: { texto: string; className?: string }) {
  return (
    <div className={cn("leading-relaxed break-words [overflow-wrap:anywhere]", className)}>
      <Bloques nodos={parseMarkdown(texto)} />
    </div>
  );
}
