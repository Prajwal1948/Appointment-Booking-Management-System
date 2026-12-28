const bcrypt = require('bcryptjs');
const { getPool, withTransaction } = require('./pool');
const { initSchema } = require('./init');

async function seedDatabase(pool = getPool()) {
  await initSchema(pool);

  const existing = await pool.query(`SELECT COUNT(*)::int AS count FROM users`);
  if (existing.rows[0].count > 0) {
    return { seeded: false, message: 'Database already contains users.' };
  }

  const passwordHash = await bcrypt.hash('Password123!', 10);

  return withTransaction(pool, async (client) => {
    const adminRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, 'admin', '+1-555-0100')
       RETURNING id`,
      ['Alex Morgan (Admin)', 'admin@appointflow.dev', passwordHash]
    );

    const provider1Res = await client.query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, 'provider', '+1-555-0101')
       RETURNING id`,
      ['Dr. Maya Lin', 'maya@appointflow.dev', passwordHash]
    );

    const provider2Res = await client.query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, 'provider', '+1-555-0102')
       RETURNING id`,
      ['Marcus Vance', 'marcus@appointflow.dev', passwordHash]
    );

    const customer1Res = await client.query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, 'customer', '+1-555-0201')
       RETURNING id`,
      ['Jordan Taylor', 'customer@appointflow.dev', passwordHash]
    );

    const customer2Res = await client.query(
      `INSERT INTO users (name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, 'customer', '+1-555-0202')
       RETURNING id`,
      ['Priya Nair', 'priya@appointflow.dev', passwordHash]
    );

    const adminId = adminRes.rows[0].id;
    const p1Id = provider1Res.rows[0].id;
    const p2Id = provider2Res.rows[0].id;
    const c1Id = customer1Res.rows[0].id;
    const c2Id = customer2Res.rows[0].id;

    await client.query(
      `INSERT INTO provider_profiles (user_id, specialty, bio, location, is_verified)
       VALUES
         ($1, 'Wellness & Preventive Care', 'Board-certified wellness specialist offering comprehensive health consultations and preventive checkups.', 'Downtown Clinic · Suite 402', TRUE),
         ($2, 'Business & Career Coaching', 'Executive coach helping professionals and founders optimize leadership, strategy, and interview prep.', 'Online Video / Studio B', TRUE)`,
      [p1Id, p2Id]
    );

    const s1 = await client.query(
      `INSERT INTO services (provider_id, name, description, category, duration_minutes, price_cents)
       VALUES ($1, 'Initial Wellness Consultation', '45-minute comprehensive health and lifestyle assessment.', 'Health', 45, 9500)
       RETURNING id`,
      [p1Id]
    );
    await client.query(
      `INSERT INTO services (provider_id, name, description, category, duration_minutes, price_cents)
       VALUES ($1, 'Follow-up Check-In', 'Focused 30-minute progress review and care adjustments.', 'Health', 30, 6000)`,
      [p1Id]
    );

    const s3 = await client.query(
      `INSERT INTO services (provider_id, name, description, category, duration_minutes, price_cents)
       VALUES ($1, '1:1 Strategy Session', '60-minute deep dive into career roadmap or startup execution.', 'Coaching', 60, 14000)
       RETURNING id`,
      [p2Id]
    );
    await client.query(
      `INSERT INTO services (provider_id, name, description, category, duration_minutes, price_cents)
       VALUES ($1, 'Resume & Portfolio Review', '30-minute actionable feedback session.', 'Coaching', 30, 7500)`,
      [p2Id]
    );

    // Generate slots for the next 7 days for both providers
    const now = new Date();
    const baseUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 9, 0, 0));
    const p1SlotIds = [];
    const p2SlotIds = [];

    for (let day = 0; day < 7; day += 1) {
      for (const hour of [9, 10, 11, 14, 15, 16]) {
        const start = new Date(baseUtc.getTime() + day * 86400000 + (hour - 9) * 3600000);
        const end = new Date(start.getTime() + 45 * 60000);
        const r1 = await client.query(
          `INSERT INTO time_slots (provider_id, start_time, end_time, is_available)
           VALUES ($1, $2, $3, TRUE) RETURNING id`,
          [p1Id, start.toISOString(), end.toISOString()]
        );
        p1SlotIds.push({ id: r1.rows[0].id, start, end });

        const end60 = new Date(start.getTime() + 60 * 60000);
        const r2 = await client.query(
          `INSERT INTO time_slots (provider_id, start_time, end_time, is_available)
           VALUES ($1, $2, $3, TRUE) RETURNING id`,
          [p2Id, start.toISOString(), end60.toISOString()]
        );
        p2SlotIds.push({ id: r2.rows[0].id, start, end: end60 });
      }
    }

    // Create 2 sample appointments
    const firstSlot = p1SlotIds[0];
    await client.query(`UPDATE time_slots SET is_available = FALSE WHERE id = $1`, [firstSlot.id]);
    const appt1 = await client.query(
      `INSERT INTO appointments (customer_id, provider_id, service_id, slot_id, start_time, end_time, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', 'First annual preventive check-in.')
       RETURNING id`,
      [c1Id, p1Id, s1.rows[0].id, firstSlot.id, firstSlot.start.toISOString(), firstSlot.end.toISOString()]
    );

    await client.query(
      `INSERT INTO appointment_history (appointment_id, previous_status, new_status, action, changed_by, note)
       VALUES
         ($1, NULL, 'pending', 'created', $2, 'Appointment booked by customer.'),
         ($1, 'pending', 'confirmed', 'status_updated', $3, 'Confirmed by provider.')`,
      [appt1.rows[0].id, c1Id, p1Id]
    );

    const secondSlot = p2SlotIds[1];
    await client.query(`UPDATE time_slots SET is_available = FALSE WHERE id = $1`, [secondSlot.id]);
    const appt2 = await client.query(
      `INSERT INTO appointments (customer_id, provider_id, service_id, slot_id, start_time, end_time, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'Preparing for Q1 product leadership transition.')
       RETURNING id`,
      [c2Id, p2Id, s3.rows[0].id, secondSlot.id, secondSlot.start.toISOString(), secondSlot.end.toISOString()]
    );

    await client.query(
      `INSERT INTO appointment_history (appointment_id, previous_status, new_status, action, changed_by, note)
       VALUES ($1, NULL, 'pending', 'created', $2, 'Appointment booked by customer.')`,
      [appt2.rows[0].id, c2Id]
    );

    await client.query(
      `INSERT INTO email_notifications (user_id, appointment_id, recipient_email, subject, body, notification_type, delivery_status)
       VALUES
         ($1, $2, 'customer@appointflow.dev', 'Appointment Confirmed: Initial Wellness Consultation', 'Your appointment with Dr. Maya Lin has been confirmed.', 'appointment_confirmed', 'logged'),
         ($3, $4, 'priya@appointflow.dev', 'Booking Received: 1:1 Strategy Session', 'Your booking request with Marcus Vance is pending confirmation.', 'appointment_booked', 'logged')`,
      [c1Id, appt1.rows[0].id, c2Id, appt2.rows[0].id]
    );

    return { seeded: true, adminId };
  });
}

if (require.main === module) {
  seedDatabase()
    .then((res) => {
      console.log('Seed result:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Failed to seed database:', err);
      process.exit(1);
    });
}

module.exports = { seedDatabase };
