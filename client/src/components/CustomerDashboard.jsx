import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  History,
  MapPin,
  RefreshCw,
  Search,
  Stethoscope,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { formatCurrency, formatDateTime, formatTimeRange, toLocalDateKey } from '../utils/format';
import { CalendarScheduler } from './CalendarScheduler';
import { StatusBadge } from './StatusBadge';
import { HistoryModal } from './HistoryModal';
import { NotificationsPanel } from './NotificationsPanel';

export function CustomerDashboard({ onToast }) {
  const [tab, setTab] = useState('browse');
  const [providers, setProviders] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [providerDetail, setProviderDetail] = useState(null);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);

  const [appointments, setAppointments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [notifications, setNotifications] = useState([]);
  const [historyTarget, setHistoryTarget] = useState(null);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleSlots, setRescheduleSlots] = useState([]);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlotId, setRescheduleSlotId] = useState('');

  const loadProviders = useCallback(async () => {
    try {
      const res = await api.providers.list(search ? { search } : {});
      setProviders(res.providers || []);
    } catch (err) {
      onToast(err.message, 'error');
    }
  }, [search, onToast]);

  const loadAppointments = useCallback(async () => {
    try {
      const res = await api.appointments.list(
        statusFilter !== 'all' ? { status: statusFilter } : {}
      );
      setAppointments(res.appointments || []);
    } catch (err) {
      onToast(err.message, 'error');
    }
  }, [statusFilter, onToast]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.notifications.mine();
      setNotifications(res.notifications || []);
    } catch (err) {
      onToast(err.message, 'error');
    }
  }, [onToast]);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  useEffect(() => {
    loadAppointments();
    loadNotifications();
  }, [loadAppointments, loadNotifications]);

  async function selectProvider(provider) {
    setSelectedProvider(provider);
    setSelectedSlotId('');
    setBookingNotes('');
    try {
      const detail = await api.providers.get(provider.id);
      setProviderDetail(detail);
      setSelectedServiceId(detail.services[0] ? String(detail.services[0].id) : '');
      const firstSlot = detail.availableSlots[0];
      setSelectedDate(firstSlot ? toLocalDateKey(firstSlot.startTime) : toLocalDateKey(new Date()));
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  const slotCountsByDate = useMemo(() => {
    const counts = {};
    for (const slot of providerDetail?.availableSlots || []) {
      const key = toLocalDateKey(slot.startTime);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [providerDetail]);

  const slotsForSelectedDate = useMemo(() => {
    if (!providerDetail || !selectedDate) return [];
    return providerDetail.availableSlots.filter(
      (slot) => toLocalDateKey(slot.startTime) === selectedDate
    );
  }, [providerDetail, selectedDate]);

  async function handleBook(e) {
    e.preventDefault();
    if (!selectedServiceId || !selectedSlotId) return;
    setBookingBusy(true);
    try {
      await api.appointments.book({
        serviceId: Number(selectedServiceId),
        slotId: Number(selectedSlotId),
        notes: bookingNotes,
      });
      onToast('Appointment booked successfully! Confirmation email logged.');
      setBookingNotes('');
      setSelectedSlotId('');
      await Promise.all([
        selectProvider(selectedProvider),
        loadProviders(),
        loadAppointments(),
        loadNotifications(),
      ]);
      setTab('appointments');
    } catch (err) {
      onToast(err.message, 'error');
      if (selectedProvider) selectProvider(selectedProvider);
    } finally {
      setBookingBusy(false);
    }
  }

  async function openRescheduleModal(appt) {
    setRescheduleTarget(appt);
    setRescheduleSlotId('');
    try {
      const res = await api.slots.forProvider(appt.providerId);
      const slots = res.slots || [];
      setRescheduleSlots(slots);
      setRescheduleDate(slots[0] ? toLocalDateKey(slots[0].startTime) : toLocalDateKey(new Date()));
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  const rescheduleCountsByDate = useMemo(() => {
    const counts = {};
    for (const slot of rescheduleSlots) {
      const key = toLocalDateKey(slot.startTime);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [rescheduleSlots]);

  const rescheduleSlotsForDate = useMemo(() => {
    return rescheduleSlots.filter((s) => toLocalDateKey(s.startTime) === rescheduleDate);
  }, [rescheduleSlots, rescheduleDate]);

  async function confirmReschedule() {
    if (!rescheduleTarget || !rescheduleSlotId) return;
    try {
      await api.appointments.reschedule(rescheduleTarget.id, Number(rescheduleSlotId));
      onToast('Appointment rescheduled successfully.');
      setRescheduleTarget(null);
      await Promise.all([loadAppointments(), loadNotifications(), loadProviders()]);
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  async function handleCancel(appt) {
    const reason = window.prompt('Optional cancellation reason:', 'Schedule conflict');
    if (reason === null) return;
    try {
      await api.appointments.updateStatus(appt.id, 'cancelled', reason);
      onToast('Appointment cancelled and slot released.');
      await Promise.all([loadAppointments(), loadNotifications(), loadProviders()]);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'browse', label: 'Browse & Book' },
          { id: 'appointments', label: `My Appointments (${appointments.length})` },
          { id: 'notifications', label: `Email Inbox (${notifications.length})` },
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

      {tab === 'browse' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search providers, specialties, or services..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
            </div>

            <div className="space-y-3">
              {providers.map((p) => {
                const isSelected = selectedProvider?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProvider(p)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/50 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900">{p.name}</h3>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600">
                          <Stethoscope className="h-3.5 w-3.5" />
                          {p.specialty}
                        </p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        {p.availableSlotCount} open
                      </span>
                    </div>
                    {p.bio && <p className="mt-2 line-clamp-2 text-xs text-slate-600">{p.bio}</p>}
                    <p className="mt-2 inline-flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5" />
                      {p.location} · {p.serviceCount} service(s)
                    </p>
                  </button>
                );
              })}
              {providers.length === 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
                  No matching providers found.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            {!providerDetail ? (
              <div className="flex h-full min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center">
                <Calendar className="h-10 w-10 text-indigo-400" />
                <h3 className="mt-3 text-base font-bold text-slate-900">Select a Service Provider</h3>
                <p className="mt-1 max-w-sm text-sm text-slate-500">
                  Choose any provider on the left to inspect their services, browse the availability
                  calendar, and book a time slot.
                </p>
              </div>
            ) : (
              <form
                onSubmit={handleBook}
                className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="text-lg font-bold text-slate-900">{providerDetail.provider.name}</h2>
                  <p className="text-sm font-medium text-indigo-600">
                    {providerDetail.provider.specialty} · {providerDetail.provider.location}
                  </p>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Choose Service
                  </label>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {providerDetail.services.map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => setSelectedServiceId(String(svc.id))}
                        className={`rounded-xl border p-3 text-left transition ${
                          String(svc.id) === selectedServiceId
                            ? 'border-indigo-600 bg-indigo-50/70'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">{svc.name}</span>
                          <span className="text-sm font-bold text-indigo-600">
                            {formatCurrency(svc.priceCents)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {svc.durationMinutes} min · {svc.category}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
                      2. Pick a Date
                    </label>
                    <CalendarScheduler
                      selectedDate={selectedDate}
                      onSelectDate={(d) => {
                        setSelectedDate(d);
                        setSelectedSlotId('');
                      }}
                      countsByDate={slotCountsByDate}
                      accentLabel="open slots"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
                      3. Available Times ({selectedDate})
                    </label>
                    {slotsForSelectedDate.length === 0 ? (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                        No open slots on this date. Pick a highlighted date on the calendar.
                      </div>
                    ) : (
                      <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1">
                        {slotsForSelectedDate.map((slot) => (
                          <button
                            key={slot.id}
                            type="button"
                            onClick={() => setSelectedSlotId(String(slot.id))}
                            className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                              String(slot.id) === selectedSlotId
                                ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-white'
                            }`}
                          >
                            {formatTimeRange(slot.startTime, slot.endTime)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    4. Notes for Provider (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={bookingNotes}
                    onChange={(e) => setBookingNotes(e.target.value)}
                    placeholder="Share goals, symptoms, or preparation notes..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={bookingBusy || !selectedServiceId || !selectedSlotId}
                  className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  {bookingBusy ? 'Booking...' : 'Confirm Appointment Booking'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {tab === 'appointments' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <CalendarScheduler
              selectedDate={selectedDate || toLocalDateKey(new Date())}
              onSelectDate={setSelectedDate}
              countsByDate={apptCountsByDate}
              accentLabel="appointments"
            />
          </div>

          <div className="space-y-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {['all', 'pending', 'confirmed', 'completed', 'cancelled'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                      statusFilter === s
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={loadAppointments}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            {appointments.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No appointments found for this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {appointments.map((appt) => (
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
                          With <span className="font-semibold">{appt.providerName}</span> (
                          {appt.providerSpecialty})
                        </p>
                        <p className="mt-1 text-xs font-medium text-indigo-600">
                          {formatDateTime(appt.startTime)} · {appt.durationMinutes} min ·{' '}
                          {formatCurrency(appt.priceCents)}
                        </p>
                        {appt.notes && (
                          <p className="mt-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
                            Note: {appt.notes}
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

                        {['pending', 'confirmed'].includes(appt.status) && (
                          <>
                            <button
                              type="button"
                              onClick={() => openRescheduleModal(appt)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Calendar className="h-3.5 w-3.5" />
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancel(appt)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'notifications' && (
        <NotificationsPanel notifications={notifications} title="Your Email Notification Log" />
      )}

      {historyTarget && (
        <HistoryModal appointment={historyTarget} onClose={() => setHistoryTarget(null)} />
      )}

      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Reschedule Appointment</h3>
                <p className="text-xs text-slate-500">
                  {rescheduleTarget.serviceName} with {rescheduleTarget.providerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <CalendarScheduler
                selectedDate={rescheduleDate}
                onSelectDate={(d) => {
                  setRescheduleDate(d);
                  setRescheduleSlotId('');
                }}
                countsByDate={rescheduleCountsByDate}
                accentLabel="open slots"
              />
              <div>
                <p className="mb-2 text-xs font-bold uppercase text-slate-500">
                  Available Slots ({rescheduleDate})
                </p>
                {rescheduleSlotsForDate.length === 0 ? (
                  <p className="text-xs text-slate-500">No open slots on this date.</p>
                ) : (
                  <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto">
                    {rescheduleSlotsForDate.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => setRescheduleSlotId(String(slot.id))}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                          String(slot.id) === rescheduleSlotId
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
                        }`}
                      >
                        {formatTimeRange(slot.startTime, slot.endTime)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rescheduleSlotId}
                onClick={confirmReschedule}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Confirm New Time
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
