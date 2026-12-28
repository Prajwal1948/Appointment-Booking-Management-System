const fs = require('node:fs/promises');
const path = require('node:path');
const { getPool } = require('./pool');

async function initSchema(pool = getPool()) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf8');
  await pool.query(sql);

  // Attempt to add GiST overlap exclusion constraint when btree_gist is available
  try {
    await pool.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`);
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'excl_appointments_no_overlap'
        ) THEN
          ALTER TABLE appointments
            ADD CONSTRAINT excl_appointments_no_overlap
            EXCLUDE USING gist (
              provider_id WITH =,
              tstzrange(start_time, end_time, '[)') WITH &&
            )
            WHERE (status IN ('pending', 'confirmed'));
        END IF;
      END $$;
    `);
  } catch {
    // Environments without btree_gist extension still enforce unique active slot & start_time indexes
    // plus transactional FOR UPDATE overlap checks.
  }
}

if (require.main === module) {
  initSchema()
    .then(() => {
      console.log('Database schema initialized successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Failed to initialize database schema:', err);
      process.exit(1);
    });
}

module.exports = { initSchema };
