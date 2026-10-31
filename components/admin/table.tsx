import { cn } from "@/lib/utils";

/** Responsive table: scrolls horizontally inside its card on narrow screens. */
export function Table({ head, children, empty, className }: { head: string[]; children: React.ReactNode; empty?: boolean; className?: string }) {
  return (
    <div className={cn("surface overflow-hidden p-0", className)}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-line bg-midnight/40 text-xs uppercase tracking-wider text-muted">
            <tr>{head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">{children}</tbody>
        </table>
      </div>
      {empty && <p className="p-8 text-center text-sm text-muted">Nothing to show yet.</p>}
    </div>
  );
}

export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn("whitespace-nowrap px-4 py-3 align-middle", className)}>{children}</td>;
}

export function TableSkeleton() {
  return <div className="surface h-64 animate-pulse" />;
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">{children}</div>;
}
