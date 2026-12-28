const express = require('express');

function createProvidersRouter(pool) {
  const router = express.Router();

  // Public / Customer browsing of active verified service providers
  router.get('/', async (req, res, next) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const category =
        typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';

      const params = [];
      let whereClause = `u.role = 'provider' AND u.is_active = TRUE AND COALESCE(pp.is_verified, TRUE) = TRUE`;

      if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        whereClause += ` AND (
          LOWER(u.name) LIKE $${idx}
          OR LOWER(COALESCE(pp.specialty, '')) LIKE $${idx}
          OR LOWER(COALESCE(pp.bio, '')) LIKE $${idx}
          OR EXISTS (
            SELECT 1 FROM services sv
            WHERE sv.provider_id = u.id AND sv.is_active = TRUE AND LOWER(sv.name) LIKE $${idx}
          )
        )`;
      }

      if (category && category !== 'all') {
        params.push(category);
        whereClause += ` AND EXISTS (
          SELECT 1 FROM services sv
          WHERE sv.provider_id = u.id AND sv.is_active = TRUE AND LOWER(sv.category) = $${params.length}
        )`;
      }

      const result = await pool.query(
        `SELECT u.id, u.name, u.email, u.phone,
                COALESCE(pp.specialty, 'General Consultation') AS specialty,
                COALESCE(pp.bio, '') AS bio,
                COALESCE(pp.location, 'Online / Video') AS location,
                COALESCE(pp.is_verified, TRUE) AS is_verified,
                (SELECT COUNT(*)::int FROM services s WHERE s.provider_id = u.id AND s.is_active = TRUE) AS service_count,
                (SELECT COUNT(*)::int FROM time_slots ts
                 WHERE ts.provider_id = u.id AND ts.is_available = TRUE AND ts.start_time > NOW()) AS available_slot_count
         FROM users u
         LEFT JOIN provider_profiles pp ON pp.user_id = u.id
         WHERE ${whereClause}
         ORDER BY u.name ASC`,
        params
      );

      res.json({
        providers: result.rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
          email: r.email,
          phone: r.phone,
          specialty: r.specialty,
          bio: r.bio,
          location: r.location,
          isVerified: r.is_verified,
          serviceCount: r.service_count,
          availableSlotCount: r.available_slot_count,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Detailed provider profile + active services + upcoming available time slots
  router.get('/:id', async (req, res, next) => {
    try {
      const providerId = Number(req.params.id);
      if (!Number.isInteger(providerId) || providerId <= 0) {
        return res.status(400).json({ error: 'Invalid provider id.' });
      }

      const providerRes = await pool.query(
        `SELECT u.id, u.name, u.email, u.phone,
                COALESCE(pp.specialty, 'General Consultation') AS specialty,
                COALESCE(pp.bio, '') AS bio,
                COALESCE(pp.location, 'Online / Video') AS location,
                COALESCE(pp.is_verified, TRUE) AS is_verified
         FROM users u
         LEFT JOIN provider_profiles pp ON pp.user_id = u.id
         WHERE u.id = $1 AND u.role = 'provider' AND u.is_active = TRUE`,
        [providerId]
      );

      if (providerRes.rows.length === 0) {
        return res.status(404).json({ error: 'Service provider not found.' });
      }

      const servicesRes = await pool.query(
        `SELECT id, name, description, category, duration_minutes, price_cents, is_active
         FROM services
         WHERE provider_id = $1 AND is_active = TRUE
         ORDER BY name ASC`,
        [providerId]
      );

      const slotsRes = await pool.query(
        `SELECT id, provider_id, start_time, end_time, is_available
         FROM time_slots
         WHERE provider_id = $1 AND is_available = TRUE AND start_time > NOW()
         ORDER BY start_time ASC`,
        [providerId]
      );

      const p = providerRes.rows[0];
      res.json({
        provider: {
          id: Number(p.id),
          name: p.name,
          email: p.email,
          phone: p.phone,
          specialty: p.specialty,
          bio: p.bio,
          location: p.location,
          isVerified: p.is_verified,
        },
        services: servicesRes.rows.map((s) => ({
          id: Number(s.id),
          name: s.name,
          description: s.description,
          category: s.category,
          durationMinutes: s.duration_minutes,
          priceCents: s.price_cents,
          isActive: s.is_active,
        })),
        availableSlots: slotsRes.rows.map((sl) => ({
          id: Number(sl.id),
          providerId: Number(sl.provider_id),
          startTime: sl.start_time,
          endTime: sl.end_time,
          isAvailable: sl.is_available,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createProvidersRouter };
