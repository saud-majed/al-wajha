require('dotenv').config();
const db = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

async function main() {
  // Keep the schema up to date on every start (safe: only runs pending migrations).
  await db.migrate.latest();

  // First start on an empty database: load demo data so the dashboard is meaningful.
  if (process.env.AUTO_SEED !== 'false') {
    const row = await db('users').count({ n: '*' }).first();
    if (Number(row.n) === 0) {
      console.log('Empty database - loading demo data...');
      await db.seed.run();
    }
  }

  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`Al-Wajha Event Rentals running on http://localhost:${PORT} (database: ${db.client.config.client})`);
  });
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
