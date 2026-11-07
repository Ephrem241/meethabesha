import { Children, cloneElement, isValidElement, type ReactElement } from "react";
import { cn } from "@/lib/utils";

type CellProps = { "data-label"?: string; children?: React.ReactNode };

/** Gives every cell its column header as `data-label`, used by the phone card layout. */
function labelRows(children: React.ReactNode, head: string[]) {
  return Children.map(children, (row) => {
    if (!isValidElement(row) || row.type !== "tr") return row;
    const tr = row as ReactElement<{ children?: React.ReactNode }>;
    const cells = Children.toArray(tr.props.children).map((cell, i) =>
      isValidElement(cell) ? cloneElement(cell as ReactElement<CellProps>, { "data-label": head[i] ?? "" }) : cell,
    );
    return cloneElement(tr, {}, ...cells);
  });
}

/**
 * Admin table. Desktop: a normal table that scrolls sideways inside its card
 * if needed. Phones (below md): each row becomes a card of "label → value"
 * lines (labels come from `head`), with the first cell as the card title and
 * an unlabelled last cell as a full-width row of actions. See `admin-table` in
 * app/globals.css.
 */
export function Table({ head, children, empty, className }: { head: string[]; children: React.ReactNode; empty?: boolean; className?: string }) {
  return (
    <div className={cn("admin-table surface overflow-hidden p-0", className)}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-line bg-midnight/40 text-xs uppercase tracking-wider text-muted">
            <tr>
              {head.map((h, i) => (
                <th key={`${h}-${i}`} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">{labelRows(children, head)}</tbody>
        </table>
      </div>
      {empty && <p className="p-8 text-center text-sm text-muted">Nothing to show yet.</p>}
    </div>
  );
}

/**
 * A table cell. `truncate` limits long content to one line on desktop (it must
 * wrap a block element: max-width has no effect on a table cell itself). On
 * phones long content wraps instead.
 */
export function Td({
  children,
  className,
  truncate,
  ...rest
}: { children?: React.ReactNode; className?: string; truncate?: "sm" | "md" | "lg" } & CellProps) {
  const max = truncate === "sm" ? "md:max-w-48" : truncate === "md" ? "md:max-w-xs" : "md:max-w-md";
  return (
    <td className={cn("whitespace-nowrap px-4 py-3 align-middle", className)} {...rest}>
      {truncate ? <div className={cn("md:truncate", max)}>{children}</div> : children}
    </td>
  );
}

export function TableSkeleton() {
  return <div className="surface h-64 animate-pulse" />;
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">{children}</div>;
}
