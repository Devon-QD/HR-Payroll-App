/** Twelve small monthly bars (server-rendered, no chart library). */
export function UsageBars({ months }: { months: { key: string; label: string; used: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.used));
  return (
    <div>
      <div className="flex h-28 items-end gap-1.5" role="img" aria-label={months.map((m) => `${m.label}: ${m.used}`).join(", ")}>
        {months.map((m, i) => (
          <div key={m.key} className="flex h-full flex-1 flex-col justify-end">
            {m.used > 0 ? <span className="mb-0.5 text-center text-[0.65rem] tabular-nums text-muted-foreground">{m.used}</span> : null}
            <div
              className={i === months.length - 1 ? "rounded-t bg-primary" : "rounded-t bg-primary/45"}
              style={{ height: `${Math.max(m.used > 0 ? 4 : 1, (m.used / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5">
        {months.map((m) => (
          <span key={m.key} className="flex-1 text-center text-[0.65rem] text-muted-foreground">
            {m.label}
          </span>
        ))}
      </div>
    </div>
  );
}
