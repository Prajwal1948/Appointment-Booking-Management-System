const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { withTransaction } = require('../db/pool');

function signToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      role: user.role,
      email: user.email,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

function createAuthRouter(pool, { authenticate }) {
  const router = express.Router();

  router.post('/register', async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const role = req.body?.role === 'provider' ? 'provider' : 'customer';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';

      if (req.body?.role === 'admin') {
        return res.status(403).json({ error: 'Administrator accounts cannot be self-registered.' });
      }
      if (!name || name.length < 2) {
        return res.status(400).json({ error: 'Name must be at least 2 characters.' });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Valid email address is required.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters.' });
      }

      const passwordHash = await bcrypt.hash(password, 10);

      const user = await withTransaction(pool, async (client) => {
        const existing = await client.query(`SELECT id FROM users WHERE email = $1`, [email]);
        if (existing.rows.length > 0) {
          const err = new Error('An account with this email already exists.');
          err.status = 409;
          throw err;
        }

        const inserted = await client.query(
          `INSERT INTO users (name, email, password_hash, role, phone)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, name, email, role, phone, is_active, created_at`,
          [name, email, passwordHash, role, phone]
        );
        const createdUser = inserted.rows[0];

        if (role === 'provider') {
          const specialty =
            typeof req.body?.specialty === 'string' && req.body.specialty.trim()
              ? req.body.specialty.trim().slice(0, 120)
              : 'General Consultation';
          const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 1000) : '';
          const location =
            typeof req.body?.location === 'string' && req.body.location.trim()
              ? req.body.location.trim().slice(0, 160)
              : 'Online / Video';

          await client.query(
            `INSERT INTO provider_profiles (user_id, specialty, bio, location, is_verified)
             VALUES ($1, $2, $3, $4, TRUE)`,
            [createdUser.id, specialty, bio, location]
          );
        }

        return createdUser;
      });

      const token = signToken(user);
      res.status(201).json({
        token,
        user: {
          id: Number(user.id),
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
        },
      });
    } catch (err) {
      if (err.status === 409) {
        return res.status(409).json({ error: err.message });
      }
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const result = await pool.query(
        `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.phone, u.is_active,
                pp.specialty, pp.bio, pp.location, pp.is_verified
         FROM users u
         LEFT JOIN provider_profiles pp ON pp.user_id = u.id
         WHERE u.email = $1`,
        [email]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const user = result.rows[0];
      if (!user.is_active) {
        return res.status(403).json({ error: 'This account is deactivated.' });
      }

      const validPassword = await bcrypt.compare(password, user.password_hash);
      if (!validPassword) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const token = signToken(user);
      res.json({
        token,
        user: {
          id: Number(user.id),
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
          providerProfile:
            user.role === 'provider'
              ? {
                  specialty: user.specialty,
                  bio: user.bio,
                  location: user.location,
                  isVerified: user.is_verified,
                }
              : null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', authenticate, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT u.id, u.name, u.email, u.role, u.phone, u.created_at,
                pp.specialty, pp.bio, pp.location, pp.is_verified
         FROM users u
         LEFT JOIN provider_profiles pp ON pp.user_id = u.id
         WHERE u.id = $1`,
        [req.user.id]
      );
      const row = result.rows[0];
      res.json({
        user: {
          id: Number(row.id),
          name: row.name,
          email: row.email,
          role: row.role,
          phone: row.phone,
          createdAt: row.created_at,
          providerProfile:
            row.role === 'provider'
              ? {
                  specialty: row.specialty,
                  bio: row.bio,
                  location: row.location,
                  isVerified: row.is_verified,
                }
              : null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/profile', authenticate, async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';

      if (!name || name.length < 2) {
        return res.status(400).json({ error: 'Name must be at least 2 characters.' });
      }

      await withTransaction(pool, async (client) => {
        await client.query(
          `UPDATE users SET name = $1, phone = $2, updated_at = NOW() WHERE id = $3`,
          [name, phone, req.user.id]
        );

        if (req.user.role === 'provider') {
          const specialty =
            typeof req.body?.specialty === 'string' && req.body.specialty.trim()
              ? req.body.specialty.trim().slice(0, 120)
              : 'General Consultation';
          const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 1000) : '';
          const location =
            typeof req.body?.location === 'string' && req.body.location.trim()
              ? req.body.location.trim().slice(0, 160)
              : 'Online / Video';

          await client.query(
            `INSERT INTO provider_profiles (user_id, specialty, bio, location)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id)
             DO UPDATE SET specialty = EXCLUDED.specialty,
                           bio = EXCLUDED.bio,
                           location = EXCLUDED.location,
                           updated_at = NOW()`,
            [req.user.id, specialty, bio, location]
          );
        }
      });

      res.json({ message: 'Profile updated successfully.' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createAuthRouter };
