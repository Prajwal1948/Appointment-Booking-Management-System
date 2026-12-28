const { Pool } = require('pg');
const { PGlite } = require('@electric-sql/pglite');

/**
 * Wraps @electric-sql/pglite with a node-postgres (pg.Pool) compatible interface
 * so tests run real PostgreSQL SQL, transactions, constraints, and row locks
 * even when no external PostgreSQL server is running locally.
 */
async function createTestPool() {
  if (process.env.TEST_DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    return {
      pool,
      async close() {
        await pool.end();
      },
    };
  }

  const db = new PGlite();
  let lockChain = Promise.resolve();

  function makeClient() {
    let releaseLock;
    const acquired = new Promise((resolve) => {
      const prev = lockChain;
      lockChain = prev.then(
        () =>
          new Promise((done) => {
            releaseLock = done;
            resolve();
          })
      );
    });

    return acquired.then(() => ({
      async query(text, params) {
        if ((!params || params.length === 0) && text.includes(';') && text.trim().split(';').filter((s) => s.trim()).length > 1) {
          const results = await db.exec(text);
          return results[results.length - 1] || { rows: [] };
        }
        return db.query(text, params);
      },
      release() {
        if (releaseLock) {
          releaseLock();
          releaseLock = null;
        }
      },
    }));
  }

  const pool = {
    async query(text, params = []) {
      const client = await makeClient();
      try {
        return await client.query(text, params);
      } finally {
        client.release();
      }
    },
    connect() {
      return makeClient();
    },
  };

  return {
    pool,
    async close() {
      await db.close();
    },
  };
}

module.exports = { createTestPool };
