const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  confirmed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  completed: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  cancelled: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  no_show: 'bg-slate-100 text-slate-700 ring-slate-500/20',
};

export function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.pending;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${style}`}
    >
      {String(status).replace('_', ' ')}
    </span>
  );
}
