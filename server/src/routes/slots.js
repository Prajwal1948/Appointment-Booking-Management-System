const express = require('express');
const { withTransaction } = require('../db/pool');

function mapSlot(row) {
  return {
    id: Number(row.id),
    providerId: Number(row.provider_id),
    startTime: row.start_time,
    endTime: row.end_time,
    isAvailable: row.is_available,
    createdAt: row.created_at,
    appointmentId: row.appointment_id ? Number(row.appointment_id) : null,
    appointmentStatus: row.appointment_status || null,
    customerName: row.customer_name || null,
  };
}

function createSlotsRouter(pool, { authenticate, authorizeRoles }) {
  const router = express.Router();

  // Public/customer slot lookup for a provider
  router.get('/', async (req, res, next) => {
    try {
      const providerId = Number(req.query.providerId);
      if (!Number.isInteger(providerId) || providerId <= 0) {
        return res.status(400).json({ error: 'Query parameter "providerId" is required.' });
      }

      const params = [providerId];
      let where = `provider_id = $1 AND is_available = TRUE AND start_time > NOW()`;

      if (req.query.dateFrom) {
        params.push(new Date(String(req.query.dateFrom)).toISOString());
        where += ` AND start_time >= $${params.length}`;
      }
      if (req.query.dateTo) {
        params.push(new Date(String(req.query.dateTo)).toISOString());
        where += ` AND start_time <= $${params.length}`;
      }

      const result = await pool.query(
        `SELECT id, provider_id, start_time, end_time, is_available, created_at
         FROM time_slots
         WHERE ${where}
         ORDER BY start_time ASC`,
        params
      );

      res.json({ slots: result.rows.map(mapSlot) });
    } catch (err) {
      next(err);
    }
  });

  // Provider's own slots including active appointment details
  router.get('/mine', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT ts.*,
                a.id AS appointment_id,
                a.status AS appointment_status,
                c.name AS customer_name
         FROM time_slots ts
         LEFT JOIN appointments a
           ON a.slot_id = ts.id AND a.status IN ('pending', 'confirmed')
         LEFT JOIN users c ON c.id = a.customer_id
         WHERE ts.provider_id = $1
         ORDER BY ts.start_time ASC`,
        [req.user.id]
      );

      res.json({ slots: result.rows.map(mapSlot) });
    } catch (err) {
      next(err);
    }
  });

  // Create a single time slot
  router.post('/', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const startDate = new Date(req.body?.startTime);
      const endDate = new Date(req.body?.endTime);

      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        return res.status(400).json({ error: 'Valid ISO startTime and endTime are required.' });
      }
      if (endDate <= startDate) {
        return res.status(400).json({ error: 'endTime must be after startTime.' });
      }

      const slot = await withTransaction(pool, async (client) => {
        const overlap = await client.query(
          `SELECT id FROM time_slots
           WHERE provider_id = $1 AND start_time < $3 AND end_time > $2
           LIMIT 1`,
          [req.user.id, startDate.toISOString(), endDate.toISOString()]
        );
        if (overlap.rows.length > 0) {
          const err = new Error('This time slot overlaps an existing slot.');
          err.status = 409;
          throw err;
        }

        const inserted = await client.query(
          `INSERT INTO time_slots (provider_id, start_time, end_time, is_available)
           VALUES ($1, $2, $3, TRUE)
           RETURNING *`,
          [req.user.id, startDate.toISOString(), endDate.toISOString()]
        );
        return inserted.rows[0];
      });

      res.status(201).json({ slot: mapSlot(slot) });
    } catch (err) {
      if (err.status === 409 || err.code === '23505') {
        return res.status(409).json({ error: err.message || 'Slot already exists.' });
      }
      next(err);
    }
  });

  // Bulk recurring slot generator across a date range
  router.post('/bulk', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const {
        startDate,
        endDate,
        dailyStartHour = 9,
        dailyEndHour = 17,
        slotDurationMinutes = 60,
        weekdays = [1, 2, 3, 4, 5],
      } = req.body || {};

      if (!startDate || !endDate) {
        return res.status(400).json({ error: 'startDate and endDate (YYYY-MM-DD) are required.' });
      }

      const start = new Date(`${startDate}T00:00:00.000Z`);
      const end = new Date(`${endDate}T00:00:00.000Z`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
        return res.status(400).json({ error: 'Invalid date range.' });
      }

      const dayDiff = Math.round((end - start) / 86400000);
      if (dayDiff > 60) {
        return res.status(400).json({ error: 'Bulk generation is limited to 60 days at a time.' });
      }

      const duration = Number(slotDurationMinutes);
      const startHour = Number(dailyStartHour);
      const endHour = Number(dailyEndHour);

      if (!Number.isInteger(duration) || duration < 15 || duration > 240) {
        return res.status(400).json({ error: 'slotDurationMinutes must be between 15 and 240.' });
      }
      if (
        !Number.isInteger(startHour) ||
        !Number.isInteger(endHour) ||
        startHour < 0 ||
        endHour > 24 ||
        endHour <= startHour
      ) {
        return res.status(400).json({ error: 'Invalid dailyStartHour / dailyEndHour.' });
      }

      const allowedDays = new Set(Array.isArray(weekdays) ? weekdays.map(Number) : [1, 2, 3, 4, 5]);
      const createdSlots = [];

      await withTransaction(pool, async (client) => {
        for (let offset = 0; offset <= dayDiff; offset += 1) {
          const day = new Date(start.getTime() + offset * 86400000);
          if (!allowedDays.has(day.getUTCDay())) continue;

          let cursorMin = startHour * 60;
          const endMin = endHour * 60;

          while (cursorMin + duration <= endMin) {
            const slotStart = new Date(day.getTime() + cursorMin * 60000);
            const slotEnd = new Date(slotStart.getTime() + duration * 60000);

            const overlap = await client.query(
              `SELECT id FROM time_slots
               WHERE provider_id = $1 AND start_time < $3 AND end_time > $2
               LIMIT 1`,
              [req.user.id, slotStart.toISOString(), slotEnd.toISOString()]
            );

            if (overlap.rows.length === 0) {
              const inserted = await client.query(
                `INSERT INTO time_slots (provider_id, start_time, end_time, is_available)
                 VALUES ($1, $2, $3, TRUE)
                 RETURNING *`,
                [req.user.id, slotStart.toISOString(), slotEnd.toISOString()]
              );
              createdSlots.push(mapSlot(inserted.rows[0]));
            }

            cursorMin += duration;
          }
        }
      });

      res.status(201).json({
        createdCount: createdSlots.length,
        slots: createdSlots,
      });
    } catch (err) {
      next(err);
    }
  });

  // Toggle availability (block/unblock) if no active booking references this slot
  router.patch('/:id', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const slotId = Number(req.params.id);
      if (!Number.isInteger(slotId) || slotId <= 0) {
        return res.status(400).json({ error: 'Invalid slot id.' });
      }
      if (typeof req.body?.isAvailable !== 'boolean') {
        return res.status(400).json({ error: 'Boolean isAvailable is required.' });
      }

      const activeBooking = await pool.query(
        `SELECT id FROM appointments
         WHERE slot_id = $1 AND status IN ('pending', 'confirmed')
         LIMIT 1`,
        [slotId]
      );
      if (activeBooking.rows.length > 0) {
        return res
          .status(409)
          .json({ error: 'Cannot modify availability of a slot with an active appointment.' });
      }

      const updated = await pool.query(
        `UPDATE time_slots
         SET is_available = $1
         WHERE id = $2 AND provider_id = $3
         RETURNING *`,
        [req.body.isAvailable, slotId, req.user.id]
      );
      if (updated.rows.length === 0) {
        return res.status(404).json({ error: 'Time slot not found.' });
      }

      res.json({ slot: mapSlot(updated.rows[0]) });
    } catch (err) {
      next(err);
    }
  });

  // Delete an unbooked slot
  router.delete('/:id', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const slotId = Number(req.params.id);
      if (!Number.isInteger(slotId) || slotId <= 0) {
        return res.status(400).json({ error: 'Invalid slot id.' });
      }

      const linked = await pool.query(
        `SELECT COUNT(*)::int AS count FROM appointments WHERE slot_id = $1`,
        [slotId]
      );
      if (linked.rows[0].count > 0) {
        return res.status(409).json({
          error: 'Slot has appointment history and cannot be deleted; mark it unavailable instead.',
        });
      }

      const deleted = await pool.query(
        `DELETE FROM time_slots WHERE id = $1 AND provider_id = $2 RETURNING id`,
        [slotId, req.user.id]
      );
      if (deleted.rows.length === 0) {
        return res.status(404).json({ error: 'Time slot not found.' });
      }

      res.json({ deleted: true, id: slotId });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createSlotsRouter };
