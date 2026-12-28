const express = require('express');
const { withTransaction } = require('../db/pool');

function createAdminRouter(pool, { authenticate, authorizeRoles }) {
  const router = express.Router();

  router.use(authenticate, authorizeRoles('admin'));

  router.get('/overview', async (_req, res, next) => {
    try {
      const [usersStats, apptStats, revenueRes, slotStats] = await Promise.all([
        pool.query(`
          SELECT
            COUNT(*)::int AS total_users,
            COUNT(*) FILTER (WHERE role = 'customer')::int AS customers,
            COUNT(*) FILTER (WHERE role = 'provider')::int AS providers,
            COUNT(*) FILTER (WHERE role = 'admin')::int AS admins,
            COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive_users
          FROM users
        `),
        pool.query(`
          SELECT
            COUNT(*)::int AS total_appointments,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
            COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
            COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
            COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
            COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show
          FROM appointments
        `),
        pool.query(`
          SELECT COALESCE(SUM(s.price_cents), 0)::bigint AS revenue_cents
          FROM appointments a
          JOIN services s ON s.id = a.service_id
          WHERE a.status IN ('confirmed', 'completed')
        `),
        pool.query(`
          SELECT
            COUNT(*)::int AS total_slots,
            COUNT(*) FILTER (WHERE is_available = TRUE AND start_time > NOW())::int AS open_upcoming_slots
          FROM time_slots
        `),
      ]);

      res.json({
        overview: {
          users: usersStats.rows[0],
          appointments: apptStats.rows[0],
          revenueCents: Number(revenueRes.rows[0].revenue_cents),
          slots: slotStats.rows[0],
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/users', async (req, res, next) => {
    try {
      const roleFilter = typeof req.query.role === 'string' ? req.query.role : 'all';
      const params = [];
      let where = '';
      if (roleFilter !== 'all' && ['customer', 'provider', 'admin'].includes(roleFilter)) {
        params.push(roleFilter);
        where = `WHERE u.role = $1`;
      }

      const result = await pool.query(
        `SELECT u.id, u.name, u.email, u.role, u.phone, u.is_active, u.created_at,
                pp.specialty, pp.location, pp.is_verified
         FROM users u
         LEFT JOIN provider_profiles pp ON pp.user_id = u.id
         ${where}
         ORDER BY u.created_at DESC`,
        params
      );

      res.json({
        users: result.rows.map((u) => ({
          id: Number(u.id),
          name: u.name,
          email: u.email,
          role: u.role,
          phone: u.phone,
          isActive: u.is_active,
          createdAt: u.created_at,
          specialty: u.specialty || null,
          location: u.location || null,
          isVerified: u.is_verified ?? null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id', async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        return res.status(400).json({ error: 'Invalid user id.' });
      }

      if (targetId === req.user.id && req.body?.isActive === false) {
        return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      }

      await withTransaction(pool, async (client) => {
        const existing = await client.query(`SELECT * FROM users WHERE id = $1`, [targetId]);
        if (existing.rows.length === 0) {
          const err = new Error('User not found.');
          err.status = 404;
          throw err;
        }
        const cur = existing.rows[0];

        const isActive =
          req.body?.isActive !== undefined ? Boolean(req.body.isActive) : cur.is_active;

        await client.query(
          `UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2`,
          [isActive, targetId]
        );

        if (cur.role === 'provider' && req.body?.isVerified !== undefined) {
          await client.query(
            `UPDATE provider_profiles SET is_verified = $1, updated_at = NOW() WHERE user_id = $2`,
            [Boolean(req.body.isVerified), targetId]
          );
        }
      });

      res.json({ updated: true, id: targetId });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      next(err);
    }
  });

  router.get('/notifications', async (_req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT id, user_id, appointment_id, recipient_email, subject, body,
                notification_type, delivery_status, error_message, created_at
         FROM email_notifications
         ORDER BY created_at DESC
         LIMIT 100`
      );
      res.json({
        notifications: result.rows.map((n) => ({
          id: Number(n.id),
          userId: n.user_id ? Number(n.user_id) : null,
          appointmentId: n.appointment_id ? Number(n.appointment_id) : null,
          recipientEmail: n.recipient_email,
          subject: n.subject,
          body: n.body,
          type: n.notification_type,
          deliveryStatus: n.delivery_status,
          errorMessage: n.error_message,
          createdAt: n.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createAdminRouter };
