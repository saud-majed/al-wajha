// Single shared Knex instance used by the whole app.
const config = require('../knexfile');

if (config.client === 'pg') {
  // Make Postgres return the same JS types as SQLite so the rest of the code is database-agnostic.
  const { types } = require('pg');
  types.setTypeParser(1082, (v) => v); // DATE -> 'YYYY-MM-DD' string
  types.setTypeParser(1114, (v) => v); // TIMESTAMP -> string
  types.setTypeParser(1184, (v) => v); // TIMESTAMPTZ -> string
  types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v))); // NUMERIC -> number
  types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10))); // BIGINT (count) -> number
}

const db = require('knex')(config);

module.exports = db;
