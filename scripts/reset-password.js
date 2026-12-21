// Usage: node scripts/reset-password.js you@example.com 'new-password'
// Stop the server first (it holds the database in memory and would overwrite the change).
require('../server/env').load();
const path = require('path');
const { Database } = require('../server/db');
const U = require('../server/util');
(async () => {
  const [email, pw] = process.argv.slice(2);
  if (!email || !pw || pw.length < 8) { console.error("Usage: node scripts/reset-password.js email 'password (8+ chars)'"); process.exit(1); }
  const db = await Database.open(path.join(path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data')), 'sales.db'));
  const r = db.run('UPDATE users SET pass_hash=?, active=1 WHERE email=?', [U.hashPassword(pw), email]);
  db.run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email=?)', [email]);
  db.saveNow();
  console.log(r.changes ? `Password reset for ${email}` : `No user with email ${email}`);
  process.exit(r.changes ? 0 : 1);
})();
