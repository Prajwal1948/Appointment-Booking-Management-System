const nodemailer = require('nodemailer');
const env = require('../config/env');

let cachedTransporter = null;

function getTransporter() {
  if (!env.smtp.host) return null;
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: env.smtp.user
        ? {
            user: env.smtp.user,
            pass: env.smtp.pass,
          }
        : undefined,
    });
  }
  return cachedTransporter;
}

/**
 * Sends an email via SMTP when configured and persists an audit record in email_notifications.
 * Never throws so database bookings do not fail because of transient mail server errors.
 */
async function sendNotificationEmail(
  pool,
  { userId = null, appointmentId = null, recipientEmail, subject, body, type }
) {
  let deliveryStatus = 'logged';
  let errorMessage = null;

  const transporter = getTransporter();
  if (transporter && recipientEmail) {
    try {
      await transporter.sendMail({
        from: env.smtp.from,
        to: recipientEmail,
        subject,
        text: body,
      });
      deliveryStatus = 'sent';
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err.message || 'SMTP send error';
    }
  }

  try {
    const res = await pool.query(
      `INSERT INTO email_notifications
         (user_id, appointment_id, recipient_email, subject, body, notification_type, delivery_status, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, recipient_email, subject, notification_type, delivery_status, created_at`,
      [userId, appointmentId, recipientEmail, subject, body, type, deliveryStatus, errorMessage]
    );
    return res.rows[0];
  } catch (err) {
    console.error('[emailService] Failed to persist notification log:', err);
    return null;
  }
}

module.exports = { sendNotificationEmail };
