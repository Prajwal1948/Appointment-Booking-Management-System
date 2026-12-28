import { useEffect, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { api } from '../api/client';
import { formatDateTime } from '../utils/format';
import { StatusBadge } from './StatusBadge';

export function HistoryModal({ appointment, onClose }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!appointment) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    api.appointments
      .history(appointment.id)
      .then((res) => {
        if (!cancelled) setHistory(res.history || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appointment]);

  if (!appointment) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Appointment History</h3>
            <p className="mt-0.5 text-sm text-slate-500">
              {appointment.serviceName} · {appointment.providerName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close history modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 max-h-96 space-y-3 overflow-y-auto pr-1">
          {loading && <p className="text-sm text-slate-500">Loading timeline...</p>}
          {error && <p className="text-sm text-rose-600">{error}</p>}
          {!loading && !error && history.length === 0 && (
            <p className="text-sm text-slate-500">No history events recorded.</p>
          )}
          {history.map((entry) => (
            <div
              key={entry.id}
              className="relative rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-indigo-600">
                    {entry.action.replace('_', ' ')}
                  </span>
                  {entry.previousStatus && (
                    <span className="text-xs text-slate-400">
                      {entry.previousStatus} →
                    </span>
                  )}
                  <StatusBadge status={entry.newStatus} />
                </div>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDateTime(entry.createdAt)}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{entry.note}</p>
              <p className="mt-1 text-xs text-slate-500">
                By {entry.changedByName}
                {entry.changedByRole ? ` (${entry.changedByRole})` : ''}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
