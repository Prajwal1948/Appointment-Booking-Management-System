const { Pool } = require('pg');
const env = require('../config/env');

let defaultPool = null;

function getPool() {
  if (!defaultPool) {
    defaultPool = new Pool({
      connectionString: env.databaseUrl,
      max: 15,
      idleTimeoutMillis: 30000,
    });
  }
  return defaultPool;
}

/**
 * Executes a callback inside a PostgreSQL transaction (BEGIN ... COMMIT / ROLLBACK).
 * Accepts either the default pool or an injected pool (for testing).
 */
async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors after failed transaction
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  getPool,
  withTransaction,
};
