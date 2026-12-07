// Knex configuration shared by the app, the CLI (npm run migrate / seed) and scripts.
// PostgreSQL when DATABASE_URL is set (Replit), otherwise a local SQLite file.
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const common = {
  migrations: { directory: path.join(__dirname, 'migrations') },
  seeds: { directory: path.join(__dirname, 'seeds') },
};

let config;

if (process.env.DATABASE_URL) {
  const connection = { connectionString: process.env.DATABASE_URL };
  // Most hosted Postgres URLs already contain sslmode=require. Set DATABASE_SSL=true to force SSL.
  if (process.env.DATABASE_SSL === 'true') connection.ssl = { rejectUnauthorized: false };
  config = {
    client: 'pg',
    connection,
    pool: { min: 0, max: 10 },
    ...common,
  };
} else {
  const file = process.env.SQLITE_FILE || path.join(__dirname, 'data', 'alwajha.sqlite3');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  config = {
    client: 'better-sqlite3',
    connection: { filename: file },
    useNullAsDefault: true,
    pool: {
      afterCreate: (conn, done) => {
        conn.pragma('foreign_keys = ON');
        done();
      },
    },
    ...common,
  };
}

module.exports = config;
