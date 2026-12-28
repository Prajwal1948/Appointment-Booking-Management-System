const express = require('express');

function createNotificationsRouter(pool, { authenticate }) {
  const router = express.Router();

  router.get('/mine', authenticate, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT id, appointment_id, recipient_email, subject, body,
                notification_type, delivery_status, created_at
         FROM email_notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [req.user.id]
      );

      res.json({
        notifications: result.rows.map((n) => ({
          id: Number(n.id),
          appointmentId: n.appointment_id ? Number(n.appointment_id) : null,
          recipientEmail: n.recipient_email,
          subject: n.subject,
          body: n.body,
          type: n.notification_type,
          deliveryStatus: n.delivery_status,
          createdAt: n.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createNotificationsRouter };
