// Tiny express-session store that keeps sessions in the shared database (SQLite or Postgres),
// so logins survive restarts and work across Replit deployment instances.
const session = require('express-session');

class KnexSessionStore extends session.Store {
  constructor(db) {
    super();
    this.db = db;
    this.lastCleanup = 0;
  }

  get(sid, cb) {
    this.db('sessions').where({ sid }).first()
      .then((row) => {
        if (!row || Number(row.expires) < Date.now()) return cb(null, null);
        return cb(null, JSON.parse(row.sess));
      })
      .catch(cb);
  }

  set(sid, sess, cb = () => {}) {
    const expires = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
    this.db('sessions').insert({ sid, sess: JSON.stringify(sess), expires })
      .onConflict('sid').merge()
      .then(() => this.cleanup())
      .then(() => cb())
      .catch(cb);
  }

  touch(sid, sess, cb) {
    this.set(sid, sess, cb);
  }

  destroy(sid, cb = () => {}) {
    this.db('sessions').where({ sid }).del().then(() => cb()).catch(cb);
  }

  async cleanup() {
    if (Date.now() - this.lastCleanup < 3600000) return;
    this.lastCleanup = Date.now();
    await this.db('sessions').where('expires', '<', Date.now()).del();
  }
}

module.exports = KnexSessionStore;
