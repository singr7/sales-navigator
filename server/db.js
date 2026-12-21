// SQLite (WASM, via sql.js) with durable, atomic persistence to disk.
// Writes are flushed shortly after each change and on shutdown; a rolling
// daily backup is kept in data/backups.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const MIGRATIONS = [
  // v1 — initial schema
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'exec',          -- exec | admin
    pass_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

  CREATE TABLE leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    company TEXT NOT NULL,
    contact_name TEXT, contact_role TEXT, phone TEXT, email TEXT,
    city TEXT, address TEXT, industry TEXT,
    source TEXT,                                -- field, referral, outreach, inbound, event, partner, other
    stage TEXT NOT NULL DEFAULT 'new',          -- new contacted qualified demo proposal won lost
    max_stage INTEGER NOT NULL DEFAULT 0,
    deal_size REAL,
    probability INTEGER,
    temperature TEXT,                           -- hot warm cold
    expected_close TEXT,
    lost_reason TEXT,
    notes TEXT,
    last_touch_at TEXT,
    won_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    week_start TEXT NOT NULL,
    lead_id INTEGER,
    title TEXT NOT NULL,
    planned_date TEXT NOT NULL,
    planned_time TEXT,
    purpose TEXT,
    status TEXT NOT NULL DEFAULT 'planned',     -- planned done missed cancelled
    unplanned INTEGER NOT NULL DEFAULT 0,
    visit_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    lead_id INTEGER,
    plan_id INTEGER,
    company TEXT NOT NULL,
    contact_name TEXT, contact_role TEXT, contact_phone TEXT, contact_email TEXT,
    visit_date TEXT NOT NULL,
    checkin_at TEXT, checkin_lat REAL, checkin_lng REAL, checkin_acc REAL,
    checkout_at TEXT, checkout_lat REAL, checkout_lng REAL, checkout_acc REAL,
    outcome TEXT,                               -- positive neutral negative
    takeaway TEXT,
    notes TEXT,
    next_step TEXT,
    follow_up_date TEXT,
    audio_file TEXT,
    status TEXT NOT NULL DEFAULT 'completed',   -- active completed
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE followups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    lead_id INTEGER,
    partner_id INTEGER,
    outreach_id INTEGER,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'call',          -- call email visit meeting other
    due_date TEXT NOT NULL,
    due_time TEXT,
    done_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE demos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    lead_id INTEGER,
    title TEXT NOT NULL,
    start_at TEXT NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 45,
    mode TEXT NOT NULL DEFAULT 'virtual',       -- virtual in_person
    location TEXT,
    meeting_link TEXT,
    client_emails TEXT,
    product_emails TEXT,
    include_admin INTEGER NOT NULL DEFAULT 1,
    agenda TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled',   -- scheduled held no_show cancelled
    recording_available INTEGER NOT NULL DEFAULT 0,
    recording_shared INTEGER NOT NULL DEFAULT 0,
    outcome_note TEXT,
    invite_sent_at TEXT,
    invite_channel TEXT,
    ext_event_id TEXT,
    ics_uid TEXT,
    ics_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    exp_date TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    km REAL,
    merchant TEXT,
    note TEXT,
    lead_id INTEGER,
    visit_id INTEGER,
    receipt_file TEXT,
    status TEXT NOT NULL DEFAULT 'draft',       -- draft submitted approved reimbursed rejected
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE partners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    ptype TEXT,                                 -- reseller referral technology channel si
    contact_name TEXT, phone TEXT, email TEXT, city TEXT, website TEXT,
    deal_size REAL,
    stage TEXT NOT NULL DEFAULT 'prospect',     -- prospect talks signed onboarded dropped
    signed_at TEXT,
    onboarded_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE outreach (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    channel TEXT NOT NULL DEFAULT 'email',      -- email linkedin call whatsapp other
    person TEXT,
    company TEXT,
    contact TEXT,
    subject TEXT,
    status TEXT NOT NULL DEFAULT 'sent',        -- sent replied interested meeting not_interested no_response
    sent_date TEXT NOT NULL,
    follow_up_date TEXT,
    lead_id INTEGER,
    notes TEXT,
    replied_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    ref_type TEXT, ref_id INTEGER, lead_id INTEGER,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE INDEX ix_leads_owner ON leads(owner_id, stage);
  CREATE INDEX ix_plans_owner ON plans(owner_id, week_start);
  CREATE INDEX ix_visits_owner ON visits(owner_id, visit_date);
  CREATE INDEX ix_fu_owner ON followups(owner_id, due_date);
  CREATE INDEX ix_demos_owner ON demos(owner_id, start_at);
  CREATE INDEX ix_exp_owner ON expenses(owner_id, exp_date);
  CREATE INDEX ix_out_owner ON outreach(owner_id, sent_date);
  CREATE INDEX ix_act_owner ON activity(owner_id, created_at);
  CREATE INDEX ix_act_lead ON activity(lead_id);
  `,
];

class Database {
  static async open(file) {
    const SQL = await initSqlJs();
    const self = new Database();
    self.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    self.db = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database();
    self.db.run('PRAGMA foreign_keys = ON');
    self.migrate();
    self.saveNow();
    self.backup();
    setInterval(() => self.backup(), 6 * 3600 * 1000).unref();
    return self;
  }

  migrate() {
    const v = this.get('PRAGMA user_version').user_version;
    for (let i = v; i < MIGRATIONS.length; i++) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(MIGRATIONS[i]);
        this.db.exec(`PRAGMA user_version = ${i + 1}`);
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
    }
  }

  _bind(params) {
    return (params || []).map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
  }

  all(sql, params) {
    const st = this.db.prepare(sql);
    try {
      st.bind(this._bind(params));
      const rows = [];
      while (st.step()) rows.push(st.getAsObject());
      return rows;
    } finally {
      st.free();
    }
  }

  get(sql, params) {
    return this.all(sql, params)[0];
  }

  val(sql, params) {
    const r = this.get(sql, params);
    return r ? Object.values(r)[0] : undefined;
  }

  run(sql, params) {
    this.db.run(sql, this._bind(params));
    const changes = this.db.getRowsModified();
    const id = this.db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    this.markDirty();
    return { lastInsertRowid: id, changes };
  }

  tx(fn) {
    if (this._inTx) return fn();
    this._inTx = true;
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this._inTx = false;
      this.markDirty();
    }
  }

  markDirty() {
    if (this._inTx) return;
    clearTimeout(this._t);
    this._t = setTimeout(() => this.saveNow(), 250);
  }

  saveNow() {
    clearTimeout(this._t);
    const data = this.db.export();
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fs.renameSync(tmp, this.file);
  }

  backup() {
    try {
      const dir = path.join(path.dirname(this.file), 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const day = new Date().toISOString().slice(0, 10);
      const target = path.join(dir, `sales-${day}.db`);
      this.saveNow();
      fs.copyFileSync(this.file, target);
      const files = fs.readdirSync(dir).filter((f) => f.startsWith('sales-')).sort();
      while (files.length > 14) fs.unlinkSync(path.join(dir, files.shift()));
    } catch (e) {
      console.warn('[backup] failed:', e.message);
    }
  }
}

module.exports = { Database };
