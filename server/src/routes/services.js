const express = require('express');

function mapService(row) {
  return {
    id: Number(row.id),
    providerId: Number(row.provider_id),
    name: row.name,
    description: row.description,
    category: row.category,
    durationMinutes: row.duration_minutes,
    priceCents: row.price_cents,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createServicesRouter(pool, { authenticate, authorizeRoles }) {
  const router = express.Router();

  router.get('/mine', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT * FROM services WHERE provider_id = $1 ORDER BY created_at DESC`,
        [req.user.id]
      );
      res.json({ services: result.rows.map(mapService) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 1000) : '';
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim().slice(0, 80)
          : 'General';
      const durationMinutes = Number(req.body?.durationMinutes);
      const priceCents = Number(req.body?.priceCents ?? 0);

      if (!name) {
        return res.status(400).json({ error: 'Service name is required.' });
      }
      if (!Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 480) {
        return res.status(400).json({ error: 'Duration must be between 10 and 480 minutes.' });
      }
      if (!Number.isInteger(priceCents) || priceCents < 0) {
        return res.status(400).json({ error: 'Price must be a non-negative integer (in cents).' });
      }

      const result = await pool.query(
        `INSERT INTO services (provider_id, name, description, category, duration_minutes, price_cents)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [req.user.id, name.slice(0, 140), description, category, durationMinutes, priceCents]
      );

      res.status(201).json({ service: mapService(result.rows[0]) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const serviceId = Number(req.params.id);
      if (!Number.isInteger(serviceId) || serviceId <= 0) {
        return res.status(400).json({ error: 'Invalid service id.' });
      }

      const existing = await pool.query(
        `SELECT * FROM services WHERE id = $1 AND provider_id = $2`,
        [serviceId, req.user.id]
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: 'Service not found.' });
      }
      const cur = existing.rows[0];

      const name =
        req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 140) : cur.name;
      if (!name) {
        return res.status(400).json({ error: 'Service name cannot be empty.' });
      }

      const description =
        req.body?.description !== undefined
          ? String(req.body.description).trim().slice(0, 1000)
          : cur.description;
      const category =
        req.body?.category !== undefined && String(req.body.category).trim()
          ? String(req.body.category).trim().slice(0, 80)
          : cur.category;
      const durationMinutes =
        req.body?.durationMinutes !== undefined
          ? Number(req.body.durationMinutes)
          : cur.duration_minutes;
      const priceCents =
        req.body?.priceCents !== undefined ? Number(req.body.priceCents) : cur.price_cents;
      const isActive =
        req.body?.isActive !== undefined ? Boolean(req.body.isActive) : cur.is_active;

      if (!Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 480) {
        return res.status(400).json({ error: 'Duration must be between 10 and 480 minutes.' });
      }
      if (!Number.isInteger(priceCents) || priceCents < 0) {
        return res.status(400).json({ error: 'Price must be a non-negative integer (in cents).' });
      }

      const updated = await pool.query(
        `UPDATE services
         SET name = $1, description = $2, category = $3, duration_minutes = $4,
             price_cents = $5, is_active = $6, updated_at = NOW()
         WHERE id = $7 AND provider_id = $8
         RETURNING *`,
        [name, description, category, durationMinutes, priceCents, isActive, serviceId, req.user.id]
      );

      res.json({ service: mapService(updated.rows[0]) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', authenticate, authorizeRoles('provider'), async (req, res, next) => {
    try {
      const serviceId = Number(req.params.id);
      if (!Number.isInteger(serviceId) || serviceId <= 0) {
        return res.status(400).json({ error: 'Invalid service id.' });
      }

      const linked = await pool.query(
        `SELECT COUNT(*)::int AS count FROM appointments WHERE service_id = $1`,
        [serviceId]
      );

      if (linked.rows[0].count > 0) {
        const deactivated = await pool.query(
          `UPDATE services SET is_active = FALSE, updated_at = NOW()
           WHERE id = $1 AND provider_id = $2
           RETURNING *`,
          [serviceId, req.user.id]
        );
        if (deactivated.rows.length === 0) {
          return res.status(404).json({ error: 'Service not found.' });
        }
        return res.json({
          deactivated: true,
          message: 'Service has existing appointments, so it was archived instead of deleted.',
          service: mapService(deactivated.rows[0]),
        });
      }

      const deleted = await pool.query(
        `DELETE FROM services WHERE id = $1 AND provider_id = $2 RETURNING id`,
        [serviceId, req.user.id]
      );
      if (deleted.rows.length === 0) {
        return res.status(404).json({ error: 'Service not found.' });
      }

      res.json({ deleted: true, id: serviceId });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createServicesRouter };
