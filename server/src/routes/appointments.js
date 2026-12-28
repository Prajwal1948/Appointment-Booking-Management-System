const express = require('express');
const { withTransaction } = require('../db/pool');
const { sendNotificationEmail } = require('../services/emailService');

function mapAppointment(row) {
  return {
    id: Number(row.id),
    customerId: Number(row.customer_id),
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    providerId: Number(row.provider_id),
    providerName: row.provider_name,
    providerEmail: row.provider_email,
    providerSpecialty: row.provider_specialty || 'General Consultation',
    providerLocation: row.provider_location || 'Online / Video',
    serviceId: Number(row.service_id),
    serviceName: row.service_name,
    durationMinutes: row.duration_minutes,
    priceCents: row.price_cents,
    slotId: Number(row.slot_id),
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    notes: row.notes || '',
    cancellationReason: row.cancellation_reason || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const BASE_APPOINTMENT_SELECT = `
  SELECT a.*,
         c.name AS customer_name, c.email AS customer_email,
         p.name AS provider_name, p.email AS provider_email,
         pp.specialty AS provider_specialty, pp.location AS provider_location,
         s.name AS service_name, s.duration_minutes, s.price_cents
  FROM appointments a
  JOIN users c ON c.id = a.customer_id
  JOIN users p ON p.id = a.provider_id
  LEFT JOIN provider_profiles pp ON pp.user_id = p.id
  JOIN services s ON s.id = a.service_id
`;

function createAppointmentsRouter(pool, { authenticate, authorizeRoles }) {
  const router = express.Router();

  // List appointments scoped by role
  router.get('/', authenticate, async (req, res, next) => {
    try {
      const conditions = [];
      const params = [];

      if (req.user.role === 'customer') {
        params.push(req.user.id);
        conditions.push(`a.customer_id = $${params.length}`);
      } else if (req.user.role === 'provider') {
        params.push(req.user.id);
        conditions.push(`a.provider_id = $${params.length}`);
      }

      if (req.query.status && req.query.status !== 'all') {
        params.push(String(req.query.status));
        conditions.push(`a.status = $${params.length}`);
      }

      if (req.query.dateFrom) {
        params.push(new Date(String(req.query.dateFrom)).toISOString());
        conditions.push(`a.start_time >= $${params.length}`);
      }

      if (req.query.dateTo) {
        params.push(new Date(String(req.query.dateTo)).toISOString());
        conditions.push(`a.start_time <= $${params.length}`);
      }

      if (req.query.search && String(req.query.search).trim()) {
        params.push(`%${String(req.query.search).trim().toLowerCase()}%`);
        const idx = params.length;
        conditions.push(`(
          LOWER(c.name) LIKE $${idx}
          OR LOWER(p.name) LIKE $${idx}
          OR LOWER(s.name) LIKE $${idx}
          OR LOWER(COALESCE(a.notes, '')) LIKE $${idx}
        )`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const result = await pool.query(
        `${BASE_APPOINTMENT_SELECT} ${whereClause} ORDER BY a.start_time ASC`,
        params
      );

      res.json({ appointments: result.rows.map(mapAppointment) });
    } catch (err) {
      next(err);
    }
  });

  // Fetch audit history for an appointment
  router.get('/:id/history', authenticate, async (req, res, next) => {
    try {
      const appointmentId = Number(req.params.id);
      if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
        return res.status(400).json({ error: 'Invalid appointment id.' });
      }

      const apptRes = await pool.query(
        `SELECT id, customer_id, provider_id FROM appointments WHERE id = $1`,
        [appointmentId]
      );
      if (apptRes.rows.length === 0) {
        return res.status(404).json({ error: 'Appointment not found.' });
      }

      const appt = apptRes.rows[0];
      if (
        req.user.role !== 'admin' &&
        Number(appt.customer_id) !== req.user.id &&
        Number(appt.provider_id) !== req.user.id
      ) {
        return res.status(403).json({ error: 'Forbidden.' });
      }

      const historyRes = await pool.query(
        `SELECT h.*, u.name AS changed_by_name, u.role AS changed_by_role
         FROM appointment_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.appointment_id = $1
         ORDER BY h.created_at ASC, h.id ASC`,
        [appointmentId]
      );

      res.json({
        history: historyRes.rows.map((h) => ({
          id: Number(h.id),
          appointmentId: Number(h.appointment_id),
          previousStatus: h.previous_status,
          newStatus: h.new_status,
          action: h.action,
          changedBy: h.changed_by ? Number(h.changed_by) : null,
          changedByName: h.changed_by_name || 'System',
          changedByRole: h.changed_by_role || null,
          note: h.note,
          createdAt: h.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Book an appointment (transactional double-booking prevention)
  router.post('/', authenticate, authorizeRoles('customer'), async (req, res, next) => {
    try {
      const slotId = Number(req.body?.slotId);
      const serviceId = Number(req.body?.serviceId);
      const notes =
        typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : '';

      if (!Number.isInteger(slotId) || slotId <= 0) {
        return res.status(400).json({ error: 'Valid slotId is required.' });
      }
      if (!Number.isInteger(serviceId) || serviceId <= 0) {
        return res.status(400).json({ error: 'Valid serviceId is required.' });
      }

      const created = await withTransaction(pool, async (client) => {
        // Lock the target time slot row to serialize concurrent booking requests
        const slotRes = await client.query(
          `SELECT * FROM time_slots WHERE id = $1 FOR UPDATE`,
          [slotId]
        );
        if (slotRes.rows.length === 0) {
          const err = new Error('Selected time slot does not exist.');
          err.status = 404;
          throw err;
        }
        const slot = slotRes.rows[0];

        if (!slot.is_available) {
          const err = new Error('This time slot is no longer available.');
          err.status = 409;
          throw err;
        }

        if (new Date(slot.end_time) <= new Date()) {
          const err = new Error('Cannot book a time slot in the past.');
          err.status = 400;
          throw err;
        }

        if (Number(slot.provider_id) === req.user.id) {
          const err = new Error('You cannot book your own service slot.');
          err.status = 400;
          throw err;
        }

        const serviceRes = await client.query(
          `SELECT * FROM services WHERE id = $1 AND provider_id = $2 AND is_active = TRUE`,
          [serviceId, slot.provider_id]
        );
        if (serviceRes.rows.length === 0) {
          const err = new Error('Selected service is unavailable for this provider.');
          err.status = 400;
          throw err;
        }

        // Lock and check for any overlapping active appointments for this provider
        const overlapRes = await client.query(
          `SELECT id FROM appointments
           WHERE provider_id = $1
             AND status IN ('pending', 'confirmed')
             AND start_time < $3
             AND end_time > $2
           FOR UPDATE`,
          [slot.provider_id, slot.start_time, slot.end_time]
        );
        if (overlapRes.rows.length > 0) {
          const err = new Error('Provider already has an active appointment during this time.');
          err.status = 409;
          throw err;
        }

        await client.query(`UPDATE time_slots SET is_available = FALSE WHERE id = $1`, [slot.id]);

        const insertRes = await client.query(
          `INSERT INTO appointments
             (customer_id, provider_id, service_id, slot_id, start_time, end_time, status, notes)
           VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
           RETURNING id`,
          [
            req.user.id,
            slot.provider_id,
            serviceId,
            slot.id,
            slot.start_time,
            slot.end_time,
            notes,
          ]
        );
        const appointmentId = insertRes.rows[0].id;

        await client.query(
          `INSERT INTO appointment_history
             (appointment_id, previous_status, new_status, action, changed_by, note)
           VALUES ($1, NULL, 'pending', 'created', $2, $3)`,
          [appointmentId, req.user.id, notes ? `Booked with note: ${notes}` : 'Appointment booked.']
        );

        const fullRes = await client.query(`${BASE_APPOINTMENT_SELECT} WHERE a.id = $1`, [
          appointmentId,
        ]);
        return fullRes.rows[0];
      });

      const appointment = mapAppointment(created);
      const formattedStart = new Date(appointment.startTime).toUTCString();

      await Promise.all([
        sendNotificationEmail(pool, {
          userId: appointment.customerId,
          appointmentId: appointment.id,
          recipientEmail: appointment.customerEmail,
          subject: `Booking Received: ${appointment.serviceName}`,
          body: `Hi ${appointment.customerName}, your booking with ${appointment.providerName} for "${appointment.serviceName}" on ${formattedStart} is pending confirmation.`,
          type: 'appointment_booked',
        }),
        sendNotificationEmail(pool, {
          userId: appointment.providerId,
          appointmentId: appointment.id,
          recipientEmail: appointment.providerEmail,
          subject: `New Appointment Request: ${appointment.serviceName}`,
          body: `Hi ${appointment.providerName}, ${appointment.customerName} requested "${appointment.serviceName}" on ${formattedStart}.`,
          type: 'provider_new_booking',
        }),
      ]);

      res.status(201).json({ appointment });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      if (err.code === '23505' || err.code === '23P01') {
        return res
          .status(409)
          .json({ error: 'Double booking prevented: this time slot was just claimed.' });
      }
      next(err);
    }
  });

  // Reschedule an appointment to a new slot inside a single PostgreSQL transaction
  router.patch('/:id/reschedule', authenticate, async (req, res, next) => {
    try {
      const appointmentId = Number(req.params.id);
      const newSlotId = Number(req.body?.newSlotId);

      if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
        return res.status(400).json({ error: 'Invalid appointment id.' });
      }
      if (!Number.isInteger(newSlotId) || newSlotId <= 0) {
        return res.status(400).json({ error: 'Valid newSlotId is required.' });
      }

      const updatedRow = await withTransaction(pool, async (client) => {
        const apptRes = await client.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [
          appointmentId,
        ]);
        if (apptRes.rows.length === 0) {
          const err = new Error('Appointment not found.');
          err.status = 404;
          throw err;
        }
        const appt = apptRes.rows[0];

        if (req.user.role !== 'admin' && Number(appt.customer_id) !== req.user.id) {
          const err = new Error('Only the booking customer or an admin can reschedule.');
          err.status = 403;
          throw err;
        }

        if (!['pending', 'confirmed'].includes(appt.status)) {
          const err = new Error(`Cannot reschedule an appointment with status "${appt.status}".`);
          err.status = 400;
          throw err;
        }

        if (Number(appt.slot_id) === newSlotId) {
          const err = new Error('Please choose a different time slot to reschedule.');
          err.status = 400;
          throw err;
        }

        // Lock both slots in deterministic ID order to avoid deadlocks
        const slotIds = [Number(appt.slot_id), newSlotId].sort((a, b) => a - b);
        const lockedSlots = await client.query(
          `SELECT * FROM time_slots WHERE id = ANY($1::bigint[]) ORDER BY id ASC FOR UPDATE`,
          [slotIds]
        );
        const newSlot = lockedSlots.rows.find((s) => Number(s.id) === newSlotId);

        if (!newSlot) {
          const err = new Error('Target time slot not found.');
          err.status = 404;
          throw err;
        }
        if (Number(newSlot.provider_id) !== Number(appt.provider_id)) {
          const err = new Error('Rescheduled slot must belong to the same service provider.');
          err.status = 400;
          throw err;
        }
        if (!newSlot.is_available) {
          const err = new Error('Target time slot is already booked or unavailable.');
          err.status = 409;
          throw err;
        }
        if (new Date(newSlot.end_time) <= new Date()) {
          const err = new Error('Cannot reschedule to a past time slot.');
          err.status = 400;
          throw err;
        }

        const overlapRes = await client.query(
          `SELECT id FROM appointments
           WHERE provider_id = $1
             AND id <> $2
             AND status IN ('pending', 'confirmed')
             AND start_time < $4
             AND end_time > $3
           FOR UPDATE`,
          [appt.provider_id, appointmentId, newSlot.start_time, newSlot.end_time]
        );
        if (overlapRes.rows.length > 0) {
          const err = new Error('Target time overlaps another active appointment.');
          err.status = 409;
          throw err;
        }

        // Release old slot & reserve new slot
        await client.query(`UPDATE time_slots SET is_available = TRUE WHERE id = $1`, [
          appt.slot_id,
        ]);
        await client.query(`UPDATE time_slots SET is_available = FALSE WHERE id = $1`, [newSlot.id]);

        const nextStatus = req.user.role === 'customer' ? 'pending' : appt.status;
        await client.query(
          `UPDATE appointments
           SET slot_id = $1, start_time = $2, end_time = $3, status = $4, updated_at = NOW()
           WHERE id = $5`,
          [newSlot.id, newSlot.start_time, newSlot.end_time, nextStatus, appointmentId]
        );

        const prevTimeStr = new Date(appt.start_time).toISOString();
        const nextTimeStr = new Date(newSlot.start_time).toISOString();
        await client.query(
          `INSERT INTO appointment_history
             (appointment_id, previous_status, new_status, action, changed_by, note)
           VALUES ($1, $2, $3, 'rescheduled', $4, $5)`,
          [
            appointmentId,
            appt.status,
            nextStatus,
            req.user.id,
            `Rescheduled from ${prevTimeStr} to ${nextTimeStr}.`,
          ]
        );

        const fullRes = await client.query(`${BASE_APPOINTMENT_SELECT} WHERE a.id = $1`, [
          appointmentId,
        ]);
        return fullRes.rows[0];
      });

      const appointment = mapAppointment(updatedRow);
      const formattedStart = new Date(appointment.startTime).toUTCString();

      await Promise.all([
        sendNotificationEmail(pool, {
          userId: appointment.customerId,
          appointmentId: appointment.id,
          recipientEmail: appointment.customerEmail,
          subject: `Appointment Rescheduled: ${appointment.serviceName}`,
          body: `Hi ${appointment.customerName}, your appointment with ${appointment.providerName} has been rescheduled to ${formattedStart}.`,
          type: 'appointment_rescheduled',
        }),
        sendNotificationEmail(pool, {
          userId: appointment.providerId,
          appointmentId: appointment.id,
          recipientEmail: appointment.providerEmail,
          subject: `Appointment Rescheduled by Customer: ${appointment.serviceName}`,
          body: `Hi ${appointment.providerName}, ${appointment.customerName} rescheduled "${appointment.serviceName}" to ${formattedStart}.`,
          type: 'appointment_rescheduled',
        }),
      ]);

      res.json({ appointment });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      if (err.code === '23505' || err.code === '23P01') {
        return res
          .status(409)
          .json({ error: 'Double booking prevented while rescheduling.' });
      }
      next(err);
    }
  });

  // Update booking status (confirm, complete, cancel, no_show) with RBAC transition rules
  router.patch('/:id/status', authenticate, async (req, res, next) => {
    try {
      const appointmentId = Number(req.params.id);
      const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      const reason =
        typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';

      if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
        return res.status(400).json({ error: 'Invalid appointment id.' });
      }
      if (!['confirmed', 'completed', 'cancelled', 'no_show'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid target status.' });
      }

      const updatedRow = await withTransaction(pool, async (client) => {
        const apptRes = await client.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [
          appointmentId,
        ]);
        if (apptRes.rows.length === 0) {
          const err = new Error('Appointment not found.');
          err.status = 404;
          throw err;
        }
        const appt = apptRes.rows[0];

        if (req.user.role === 'customer') {
          if (Number(appt.customer_id) !== req.user.id) {
            const err = new Error('Forbidden.');
            err.status = 403;
            throw err;
          }
          if (nextStatus !== 'cancelled') {
            const err = new Error('Customers may only cancel their own appointments.');
            err.status = 403;
            throw err;
          }
        } else if (req.user.role === 'provider') {
          if (Number(appt.provider_id) !== req.user.id) {
            const err = new Error('Forbidden.');
            err.status = 403;
            throw err;
          }
        }

        const allowedTransitions = {
          pending: ['confirmed', 'cancelled'],
          confirmed: ['completed', 'cancelled', 'no_show'],
          completed: [],
          cancelled: [],
          no_show: [],
        };

        if (!allowedTransitions[appt.status].includes(nextStatus)) {
          const err = new Error(
            `Invalid status transition from "${appt.status}" to "${nextStatus}".`
          );
          err.status = 400;
          throw err;
        }

        const nextReason =
          nextStatus === 'cancelled' ? reason || null : appt.cancellation_reason;
        await client.query(
          `UPDATE appointments
           SET status = $1,
               cancellation_reason = $2,
               updated_at = NOW()
           WHERE id = $3`,
          [nextStatus, nextReason, appointmentId]
        );

        // Release slot back to available pool when cancelled
        if (nextStatus === 'cancelled') {
          await client.query(`UPDATE time_slots SET is_available = TRUE WHERE id = $1`, [
            appt.slot_id,
          ]);
        }

        await client.query(
          `INSERT INTO appointment_history
             (appointment_id, previous_status, new_status, action, changed_by, note)
           VALUES ($1, $2, $3, 'status_updated', $4, $5)`,
          [
            appointmentId,
            appt.status,
            nextStatus,
            req.user.id,
            reason || `Status updated to ${nextStatus}.`,
          ]
        );

        const fullRes = await client.query(`${BASE_APPOINTMENT_SELECT} WHERE a.id = $1`, [
          appointmentId,
        ]);
        return fullRes.rows[0];
      });

      const appointment = mapAppointment(updatedRow);
      const formattedStart = new Date(appointment.startTime).toUTCString();

      await Promise.all([
        sendNotificationEmail(pool, {
          userId: appointment.customerId,
          appointmentId: appointment.id,
          recipientEmail: appointment.customerEmail,
          subject: `Appointment ${nextStatus.toUpperCase()}: ${appointment.serviceName}`,
          body: `Hi ${appointment.customerName}, your appointment "${appointment.serviceName}" with ${appointment.providerName} (${formattedStart}) is now "${nextStatus}".${reason ? ` Reason: ${reason}` : ''}`,
          type: `appointment_${nextStatus}`,
        }),
        sendNotificationEmail(pool, {
          userId: appointment.providerId,
          appointmentId: appointment.id,
          recipientEmail: appointment.providerEmail,
          subject: `Appointment ${nextStatus.toUpperCase()}: ${appointment.serviceName}`,
          body: `Hi ${appointment.providerName}, the appointment "${appointment.serviceName}" with ${appointment.customerName} (${formattedStart}) is now "${nextStatus}".`,
          type: `appointment_${nextStatus}`,
        }),
      ]);

      res.json({ appointment });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      next(err);
    }
  });

  return router;
}

module.exports = { createAppointmentsRouter };
