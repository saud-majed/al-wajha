// npm run reset  ->  rebuild the schema from scratch and load the demo data again.
require('dotenv').config();
const db = require('../src/db');

(async () => {
  try {
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
    await db.seed.run();
    console.log('Database reset: migrations applied and demo data loaded.');
  } catch (err) {
    console.error('Reset failed:', err);
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
})();
