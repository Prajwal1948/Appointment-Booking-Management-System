import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  History,
  Lock,
  Plus,
  Trash2,
  Unlock,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { formatCurrency, formatDateTime, formatTimeRange, toLocalDateKey } from '../utils/format';
import { CalendarScheduler } from './CalendarScheduler';
import { StatusBadge } from './StatusBadge';
import { HistoryModal } from './HistoryModal';
import { NotificationsPanel } from './NotificationsPanel';

export function ProviderDashboard({ onToast }) {
  const [tab, setTab] = useState('appointments');
  const [appointments, setAppointments] = useState([]);
  const [services, setServices] = useState([]);
  const [slots, setSlots] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [selectedDate, setSelectedDate] = useState(toLocalDateKey(new Date()));
  const [historyTarget, setHistoryTarget] = useState(null);

  // Service form state
  const [serviceForm, setServiceForm] = useState({
    name: '',
    category: 'General',
    durationMinutes: 45,
    priceDollars: '75',
    description: '',
  });

  // Bulk slot generator form
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const [bulkForm, setBulkForm] = useState({
    startDate: tomorrow,
    endDate: nextWeek,
    dailyStartHour: 9,
    dailyEndHour: 17,
    slotDurationMinutes: 60,
  });

  // Single slot form
  const [singleSlot, setSingleSlot] = useState({
    date: tomorrow,
    startHour: '10:00',
    endHour: '11:00',
  });

  const loadAll = useCallback(async () => {
    try {
      const [apptsRes, svcRes, slotsRes, notifRes] = await Promise.all([
        api.appointments.list(),
        api.services.mine(),
        api.slots.mine(),
        api.notifications.mine(),
      ]);
      setAppointments(apptsRes.appointments || []);
      setServices(svcRes.services || []);
      setSlots(slotsRes.slots || []);
      setNotifications(notifRes.notifications || []);
    } catch (err) {
      onToast(err.message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function updateAppointmentStatus(appt, status) {
    let reason = '';
    if (status === 'cancelled') {
      const input = window.prompt('Optional cancellation reason:', 'Provider unavailable');
      if (input === null) return;
      reason = input;
    }
    try {
      await api.appointments.updateStatus(appt.id, status, reason);
      onToast(`Appointment marked as ${status.replace('_', ' ')}.`);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function handleCreateService(e) {
    e.preventDefault();
    try {
      const priceCents = Math.round(Number(serviceForm.priceDollars || 0) * 100);
      await api.services.create({
        name: serviceForm.name,
        category: serviceForm.category,
        durationMinutes: Number(serviceForm.durationMinutes),
        priceCents,
        description: serviceForm.description,
      });
      onToast('Service added.');
      setServiceForm({
        name: '',
        category: 'General',
        durationMinutes: 45,
        priceDollars: '75',
        description: '',
      });
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function toggleServiceActive(svc) {
    try {
      await api.services.update(svc.id, { isActive: !svc.isActive });
      onToast(svc.isActive ? 'Service paused.' : 'Service activated.');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function deleteService(svc) {
    try {
      const res = await api.services.remove(svc.id);
      onToast(res.message || 'Service removed.');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function handleBulkSlots(e) {
    e.preventDefault();
    try {
      const res = await api.slots.bulkCreate({
        startDate: bulkForm.startDate,
        endDate: bulkForm.endDate,
        dailyStartHour: Number(bulkForm.dailyStartHour),
        dailyEndHour: Number(bulkForm.dailyEndHour),
        slotDurationMinutes: Number(bulkForm.slotDurationMinutes),
        weekdays: [1, 2, 3, 4, 5],
      });
      onToast(`Generated ${res.createdCount} new time slot(s).`);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function handleSingleSlot(e) {
    e.preventDefault();
    try {
      const startTime = new Date(`${singleSlot.date}T${singleSlot.startHour}:00`).toISOString();
      const endTime = new Date(`${singleSlot.date}T${singleSlot.endHour}:00`).toISOString();
      await api.slots.create({ startTime, endTime });
      onToast('Time slot created.');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function toggleSlotAvailability(slot) {
    try {
      await api.slots.toggle(slot.id, !slot.isAvailable);
      onToast(slot.isAvailable ? 'Slot blocked.' : 'Slot reopened.');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function deleteSlot(slot) {
    try {
      await api.slots.remove(slot.id);
      onToast('Time slot deleted.');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  const apptCountsByDate = useMemo(() => {
    const counts = {};
    for (const a of appointments) {
      if (a.status !== 'cancelled') {
        const key = toLocalDateKey(a.startTime);
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return counts;
  }, [appointments]);

  const slotCountsByDate = useMemo(() => {
    const counts = {};
    for (const s of slots) {
      const key = toLocalDateKey(s.startTime);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [slots]);

  const slotsForSelectedDate = useMemo(() => {
    return slots.filter((s) => toLocalDateKey(s.startTime) === selectedDate);
  }, [slots, selectedDate]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'appointments', label: `Appointments (${appointments.length})` },
          { id: 'slots', label: `Time Slots (${slots.length})` },
          { id: 'services', label: `Services (${services.length})` },
          { id: 'notifications', label: `Email Alerts (${notifications.length})` },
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

      {tab === 'appointments' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <CalendarScheduler
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              countsByDate={apptCountsByDate}
              accentLabel="appointments"
            />
          </div>

          <div className="space-y-3 lg:col-span-8">
            {appointments.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No appointments scheduled yet.
              </div>
            ) : (
              appointments.map((appt) => (
                <div
                  key={appt.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-900">{appt.serviceName}</h3>
                        <StatusBadge status={appt.status} />
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        Customer: <span className="font-semibold">{appt.customerName}</span> (
                        {appt.customerEmail})
                      </p>
                      <p className="mt-1 text-xs font-medium text-indigo-600">
                        {formatDateTime(appt.startTime)} · {formatCurrency(appt.priceCents)}
                      </p>
                      {appt.notes && (
                        <p className="mt-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
                          {appt.notes}
                        </p>
                      )}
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

                      {appt.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => updateAppointmentStatus(appt, 'confirmed')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Confirm
                        </button>
                      )}

                      {appt.status === 'confirmed' && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateAppointmentStatus(appt, 'completed')}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            Complete
                          </button>
                          <button
                            type="button"
                            onClick={() => updateAppointmentStatus(appt, 'no_show')}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            No Show
                          </button>
                        </>
                      )}

                      {['pending', 'confirmed'].includes(appt.status) && (
                        <button
                          type="button"
                          onClick={() => updateAppointmentStatus(appt, 'cancelled')}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'slots' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <form
              onSubmit={handleBulkSlots}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center gap-2">
                <CalendarPlus className="h-5 w-5 text-indigo-600" />
                <h3 className="font-bold text-slate-900">Bulk Weekday Slot Generator</h3>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">From</label>
                  <input
                    type="date"
                    required
                    value={bulkForm.startDate}
                    onChange={(e) => setBulkForm((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">To</label>
                  <input
                    type="date"
                    required
                    value={bulkForm.endDate}
                    onChange={(e) => setBulkForm((p) => ({ ...p, endDate: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Start Hour (UTC)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={bulkForm.dailyStartHour}
                    onChange={(e) => setBulkForm((p) => ({ ...p, dailyStartHour: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    End Hour (UTC)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={bulkForm.dailyEndHour}
                    onChange={(e) => setBulkForm((p) => ({ ...p, dailyEndHour: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Slot Duration (minutes)
                </label>
                <select
                  value={bulkForm.slotDurationMinutes}
                  onChange={(e) =>
                    setBulkForm((p) => ({ ...p, slotDurationMinutes: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                  <option value={90}>90 minutes</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Generate Recurring Slots
              </button>
            </form>

            <form
              onSubmit={handleSingleSlot}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h3 className="font-bold text-slate-900">Add Single Slot</h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="date"
                  required
                  value={singleSlot.date}
                  onChange={(e) => setSingleSlot((p) => ({ ...p, date: e.target.value }))}
                  className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
                <input
                  type="time"
                  required
                  value={singleSlot.startHour}
                  onChange={(e) => setSingleSlot((p) => ({ ...p, startHour: e.target.value }))}
                  className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
                <input
                  type="time"
                  required
                  value={singleSlot.endHour}
                  onChange={(e) => setSingleSlot((p) => ({ ...p, endHour: e.target.value }))}
                  className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl border border-indigo-200 bg-indigo-50 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                Create Single Slot
              </button>
            </form>
          </div>

          <div className="space-y-4 lg:col-span-7">
            <CalendarScheduler
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              countsByDate={slotCountsByDate}
              accentLabel="total slots"
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Slots on {selectedDate} ({slotsForSelectedDate.length})
              </h3>
              {slotsForSelectedDate.length === 0 ? (
                <p className="text-xs text-slate-500">No slots configured for this day.</p>
              ) : (
                <div className="space-y-2">
                  {slotsForSelectedDate.map((slot) => (
                    <div
                      key={slot.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                    >
                      <div>
                        <span className="text-sm font-semibold text-slate-900">
                          {formatTimeRange(slot.startTime, slot.endTime)}
                        </span>
                        {slot.appointmentId ? (
                          <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                            Booked · {slot.customerName} ({slot.appointmentStatus})
                          </span>
                        ) : slot.isAvailable ? (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                            Available
                          </span>
                        ) : (
                          <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600">
                            Blocked
                          </span>
                        )}
                      </div>

                      {!slot.appointmentId && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleSlotAvailability(slot)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            {slot.isAvailable ? (
                              <>
                                <Lock className="h-3.5 w-3.5" /> Block
                              </>
                            ) : (
                              <>
                                <Unlock className="h-3.5 w-3.5" /> Unblock
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteSlot(slot)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete unbooked slot"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'services' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateService}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5"
          >
            <h3 className="flex items-center gap-2 font-bold text-slate-900">
              <Plus className="h-5 w-5 text-indigo-600" />
              Add New Service
            </h3>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Service Name</label>
              <input
                type="text"
                required
                value={serviceForm.name}
                onChange={(e) => setServiceForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Executive Strategy Review"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Category</label>
                <input
                  type="text"
                  value={serviceForm.category}
                  onChange={(e) => setServiceForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Mins</label>
                <input
                  type="number"
                  min={10}
                  max={480}
                  value={serviceForm.durationMinutes}
                  onChange={(e) =>
                    setServiceForm((p) => ({ ...p, durationMinutes: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Price ($)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={serviceForm.priceDollars}
                  onChange={(e) => setServiceForm((p) => ({ ...p, priceDollars: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Description</label>
              <textarea
                rows={2}
                value={serviceForm.description}
                onChange={(e) => setServiceForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Create Service
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {services.map((svc) => (
              <div
                key={svc.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-bold text-slate-900">{svc.name}</h4>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        svc.isActive
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {svc.isActive ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {svc.category} · {svc.durationMinutes} min · {formatCurrency(svc.priceCents)}
                  </p>
                  {svc.description && (
                    <p className="mt-1 text-xs text-slate-600">{svc.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleServiceActive(svc)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {svc.isActive ? 'Pause' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteService(svc)}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'notifications' && (
        <NotificationsPanel notifications={notifications} title="Provider Email Alerts" />
      )}

      {historyTarget && (
        <HistoryModal appointment={historyTarget} onClose={() => setHistoryTarget(null)} />
      )}
    </div>
  );
}
