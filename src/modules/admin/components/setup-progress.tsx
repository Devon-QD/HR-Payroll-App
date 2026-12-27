export function SetupProgress({ done, total, label = "Setup progress" }: { done: number; total: number; label?: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done} of ${total} done`}
      className="h-2 overflow-hidden rounded-full bg-muted"
    >
      <div className="h-full rounded-full bg-success" style={{ width: `${total === 0 ? 0 : Math.round((100 * done) / total)}%` }} />
    </div>
  );
}
