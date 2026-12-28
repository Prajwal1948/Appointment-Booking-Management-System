const jwt = require('jsonwebtoken');
const env = require('../config/env');

function createAuthMiddleware(pool) {
  async function authenticate(req, res, next) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const token = authHeader.slice(7).trim();
    try {
      const decoded = jwt.verify(token, env.jwtSecret);
      const result = await pool.query(
        `SELECT id, name, email, role, phone, is_active
         FROM users
         WHERE id = $1`,
        [decoded.sub]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Account no longer exists.' });
      }

      const user = result.rows[0];
      if (!user.is_active) {
        return res.status(403).json({ error: 'Account is deactivated. Contact an administrator.' });
      }

      req.user = {
        id: Number(user.id),
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
      };
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  }

  function authorizeRoles(...allowedRoles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({ error: 'Forbidden: insufficient permissions for this role.' });
      }
      next();
    };
  }

  return { authenticate, authorizeRoles };
}

module.exports = { createAuthMiddleware };
