import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, DollarSign, History, ShieldCheck, Users } from 'lucide-react';
import { api } from '../api/client';
import { formatCurrency, formatDateTime, toLocalDateKey } from '../utils/format';
import { CalendarScheduler } from './CalendarScheduler';
import { StatusBadge } from './StatusBadge';
import { HistoryModal } from './HistoryModal';
import { NotificationsPanel } from './NotificationsPanel';

export function AdminDashboard({ onToast }) {
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [roleFilter, setRoleFilter] = useState('all');
  const [appointments, setAppointments] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [selectedDate, setSelectedDate] = useState(toLocalDateKey(new Date()));
  const [historyTarget, setHistoryTarget] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [ovRes, usersRes, apptsRes, notifRes] = await Promise.all([
        api.admin.overview(),
        api.admin.users(roleFilter),
        api.appointments.list(),
        api.admin.notifications(),
      ]);
      setOverview(ovRes.overview);
      setUsers(usersRes.users || []);
      setAppointments(apptsRes.appointments || []);
      setNotifications(notifRes.notifications || []);
    } catch (err) {
      onToast(err.message, 'error');
    }
  }, [roleFilter, onToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function toggleUserActive(u) {
    try {
      await api.admin.updateUser(u.id, { isActive: !u.isActive });
      onToast(`${u.name} ${u.isActive ? 'deactivated' : 'activated'}.`);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function toggleProviderVerified(u) {
    try {
      await api.admin.updateUser(u.id, { isVerified: !u.isVerified });
      onToast(`${u.name} ${u.isVerified ? 'unverified' : 'verified'}.`);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function adminUpdateStatus(appt, status) {
    try {
      await api.appointments.updateStatus(appt.id, status, 'Updated by administrator');
      onToast(`Appointment #${appt.id} updated to ${status}.`);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  const apptCountsByDate = useMemo(() => {
    const counts = {};
    for (const a of appointments) {
      const key = toLocalDateKey(a.startTime);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [appointments]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'overview', label: 'Analytics & Appointments' },
          { id: 'users', label: `Users & Providers (${users.length})` },
          { id: 'notifications', label: `Email Audit Log (${notifications.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === item.id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {overview && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase">Total Users</span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {overview.users.total_users}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.users.customers} customers · {overview.users.providers} providers
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase">Appointments</span>
              <Calendar className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {overview.appointments.total_appointments}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.appointments.pending} pending · {overview.appointments.confirmed} confirmed
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase">Booked Revenue</span>
              <DollarSign className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {formatCurrency(overview.revenueCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Across confirmed & completed sessions
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase">Open Upcoming Slots</span>
              <ShieldCheck className="h-4 w-4 text-sky-600" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {overview.slots.open_upcoming_slots}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.slots.total_slots} total slots configured
            </p>
          </div>
        </div>
      )}

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <CalendarScheduler
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              countsByDate={apptCountsByDate}
              accentLabel="system bookings"
            />
          </div>

          <div className="space-y-3 lg:col-span-8">
            {appointments.map((appt) => (
              <div
                key={appt.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-slate-900">
                        #{appt.id} · {appt.serviceName}
                      </h3>
                      <StatusBadge status={appt.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Customer: <span className="font-semibold">{appt.customerName}</span> →
                      Provider: <span className="font-semibold">{appt.providerName}</span>
                    </p>
                    <p className="mt-1 text-xs font-medium text-indigo-600">
                      {formatDateTime(appt.startTime)} · {formatCurrency(appt.priceCents)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setHistoryTarget(appt)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      <History className="h-3.5 w-3.5" />
                      History
                    </button>
                    {['pending', 'confirmed'].includes(appt.status) && (
                      <button
                        type="button"
                        onClick={() => adminUpdateStatus(appt, 'cancelled')}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {['all', 'customer', 'provider', 'admin'].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                  roleFilter === r
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{u.name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3 capitalize font-medium text-slate-700">{u.role}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.role === 'provider'
                        ? `${u.specialty || '—'} · ${u.isVerified ? 'Verified' : 'Unverified'}`
                        : u.phone || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.isActive
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-2">
                        {u.role === 'provider' && (
                          <button
                            type="button"
                            onClick={() => toggleProviderVerified(u)}
                            className="rounded-lg border border-indigo-200 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            {u.isVerified ? 'Unverify' : 'Verify'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {u.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'notifications' && (
        <NotificationsPanel notifications={notifications} title="Platform Email Audit Log" />
      )}

      {historyTarget && (
        <HistoryModal appointment={historyTarget} onClose={() => setHistoryTarget(null)} />
      )}
    </div>
  );
}
