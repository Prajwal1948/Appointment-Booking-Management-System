import { Mail } from 'lucide-react';
import { formatDateTime } from '../utils/format';

export function NotificationsPanel({ notifications, title = 'Email Notifications' }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
          {notifications.length}
        </span>
      </div>

      {notifications.length === 0 ? (
        <p className="text-sm text-slate-500">No email notifications yet.</p>
      ) : (
        <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
          {notifications.map((n) => (
            <div key={n.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{n.subject}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                    n.deliveryStatus === 'sent'
                      ? 'bg-emerald-100 text-emerald-700'
                      : n.deliveryStatus === 'failed'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-indigo-100 text-indigo-700'
                  }`}
                >
                  {n.deliveryStatus}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{n.body}</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>To: {n.recipientEmail}</span>
                <span>{formatDateTime(n.createdAt)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
