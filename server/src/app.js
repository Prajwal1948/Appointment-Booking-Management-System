const express = require('express');
const cors = require('cors');
const fs = require('node:fs');
const path = require('node:path');
const env = require('./config/env');
const { getPool } = require('./db/pool');
const { createAuthMiddleware } = require('./middleware/auth');
const { createAuthRouter } = require('./routes/auth');
const { createProvidersRouter } = require('./routes/providers');
const { createServicesRouter } = require('./routes/services');
const { createSlotsRouter } = require('./routes/slots');
const { createAppointmentsRouter } = require('./routes/appointments');
const { createAdminRouter } = require('./routes/admin');
const { createNotificationsRouter } = require('./routes/notifications');

function createApp(options = {}) {
  const app = express();
  const pool = options.pool || getPool();
  const auth = createAuthMiddleware(pool);

  app.use(
    cors({
      origin: options.clientOrigin || env.clientOrigin || true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, database: 'connected', timestamp: new Date().toISOString() });
    } catch (err) {
      res.status(503).json({ ok: false, database: 'disconnected', error: err.message });
    }
  });

  app.use('/api/auth', createAuthRouter(pool, auth));
  app.use('/api/providers', createProvidersRouter(pool));
  app.use('/api/services', createServicesRouter(pool, auth));
  app.use('/api/slots', createSlotsRouter(pool, auth));
  app.use('/api/appointments', createAppointmentsRouter(pool, auth));
  app.use('/api/admin', createAdminRouter(pool, auth));
  app.use('/api/notifications', createNotificationsRouter(pool, auth));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const clientDistPath = path.join(__dirname, '..', '..', 'client', 'dist');
  if (options.serveClient !== false && fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON payload.' });
    }
    console.error('[api] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, pool };
}

module.exports = { createApp };
