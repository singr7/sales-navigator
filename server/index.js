// Panacea Bioedge — Sales Navigator server
require('./env').load();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { Database } = require('./db');
const U = require('./util');
const I = require('./insights');
const INV = require('./invites');

const PORT = Number(process.env.PORT || 4300);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const SESSION_DAYS = 30;
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DEFAULT_SETTINGS = {
  company_name: 'Panacea Bioedge',
  currency: 'INR',
  locale: 'en-IN',
  weekly_visit_target: '3',
  monthly_partner_target: '2',
  admin_email: '',
  product_team_emails: '',
  mileage_rate: '10',
  default_demo_minutes: '45',
  expense_categories: 'Travel,Fuel,Mileage,Meals,Lodging,Client entertainment,Parking & tolls,Communication,Other',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);

(async function main() {
  const db = await Database.open(path.join(DATA_DIR, 'sales.db'));

  // ------------------------------------------------------------------ settings
  const getSettings = () => {
    const s = { ...DEFAULT_SETTINGS };
    for (const r of db.all('SELECT key, value FROM settings')) s[r.key] = r.value;
    return s;
  };

  // ------------------------------------------------------------------ realtime (SSE)
  const clients = new Set();
  function broadcast(evt, ownerId) {
    const msg = `event: change\ndata: ${JSON.stringify({ ...evt, owner_id: ownerId, at: Date.now() })}\n\n`;
    for (const c of clients) {
      if (c.user.role === 'admin' || c.user.id === ownerId) c.res.write(msg);
    }
  }
  setInterval(() => {
    for (const c of clients) c.res.write(': ping\n\n');
  }, 25000).unref();

  function logActivity(ownerId, kind, summary, { ref_type, ref_id, lead_id } = {}) {
    db.run('INSERT INTO activity (owner_id, kind, ref_type, ref_id, lead_id, summary) VALUES (?,?,?,?,?,?)', [ownerId, kind, ref_type, ref_id, lead_id, summary]);
  }

  // ------------------------------------------------------------------ app
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY !== 'false') app.set('trust proxy', process.env.TRUST_PROXY || 'loopback, linklocal, uniquelocal');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self), camera=(self)');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  app.use(express.json({ limit: '16mb' }));

  // cookies
  const parseCookies = (h) =>
    Object.fromEntries(
      String(h || '')
        .split(';')
        .map((p) => p.trim().split('='))
        .filter((p) => p[0])
        .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))])
    );
  const COOKIE = 'rsg_sid';
  function setSessionCookie(req, res, tok, maxAgeSec) {
    const secure = req.secure ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`);
  }

  // session loader
  app.use('/api', (req, res, next) => {
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (tok) {
      const s = db.get('SELECT s.token, s.expires_at, u.id, u.email, u.name, u.role, u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?', [hashTok(tok)]);
      if (s && s.active && s.expires_at > U.nowIso()) {
        req.user = { id: s.id, email: s.email, name: s.name, role: s.role };
        // sliding renewal once a day
        const renewAt = new Date(Date.now() + (SESSION_DAYS - 1) * 86400e3).toISOString();
        if (s.expires_at < renewAt) {
          db.run('UPDATE sessions SET expires_at=? WHERE token=?', [new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString(), hashTok(tok)]);
          setSessionCookie(req, res, tok, SESSION_DAYS * 86400);
        }
      }
    }
    // CSRF: state-changing API calls must be JSON from our own origin
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Cross-origin request blocked' });
      if (req.headers['x-requested-with'] !== 'rsg') return res.status(403).json({ error: 'Missing request header' });
    }
    next();
  });
  const hashTok = (t) => crypto.createHash('sha256').update(t).digest('hex');

  const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in' }));
  const adminOnly = (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only' }));

  // owner scope: execs see their own data; admins see all, or ?owner=<id>
  function scope(req) {
    if (req.user.role !== 'admin') return req.user.id;
    const o = Number(req.query.owner);
    return o > 0 ? o : null;
  }
  function canEdit(req, row) {
    return row && (req.user.role === 'admin' || row.owner_id === req.user.id);
  }

  const wrap = (fn) => (req, res, next) => {
    try {
      const r = fn(req, res, next);
      if (r && typeof r.then === 'function') r.catch(next);
    } catch (e) {
      next(e);
    }
  };

  // ------------------------------------------------------------------ auth routes
  const loginAttempts = new Map();
  app.get('/api/auth/state', (req, res) => {
    const users = db.val('SELECT COUNT(*) FROM users');
    res.json({ needsSetup: users === 0, user: req.user || null });
  });

  function createSession(req, res, userId) {
    const tok = U.token();
    db.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)', [hashTok(tok), userId, new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString()]);
    db.run('DELETE FROM sessions WHERE expires_at < ?', [U.nowIso()]);
    setSessionCookie(req, res, tok, SESSION_DAYS * 86400);
  }

  app.post('/api/auth/setup', wrap((req, res) => {
    if (db.val('SELECT COUNT(*) FROM users') > 0) throw new HttpError(409, 'Already set up');
    const { name, email, password, admin_email } = req.body || {};
    if (!name || !email || !password) throw bad('Name, email and password are required');
    if (String(password).length < 8) throw bad('Password must be at least 8 characters');
    const r = db.run('INSERT INTO users (email, name, role, pass_hash) VALUES (?,?,?,?)', [email.trim(), name.trim(), 'admin', U.hashPassword(password)]);
    db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', ['admin_email', (admin_email || email).trim()]);
    createSession(req, res, r.lastInsertRowid);
    res.json({ ok: true });
  }));

  app.post('/api/auth/login', wrap((req, res) => {
    const ip = req.ip;
    const a = loginAttempts.get(ip) || { n: 0, until: 0 };
    if (a.until > Date.now()) throw new HttpError(429, 'Too many attempts — try again in a few minutes');
    const { email, password } = req.body || {};
    const u = db.get('SELECT * FROM users WHERE email=? AND active=1', [String(email || '').trim()]);
    if (!u || !U.verifyPassword(String(password || ''), u.pass_hash)) {
      a.n++;
      if (a.n >= 8) Object.assign(a, { n: 0, until: Date.now() + 10 * 60e3 });
      loginAttempts.set(ip, a);
      throw new HttpError(401, 'Email or password is incorrect');
    }
    loginAttempts.delete(ip);
    createSession(req, res, u.id);
    res.json({ ok: true });
  }));

  app.post('/api/auth/logout', (req, res) => {
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (tok) db.run('DELETE FROM sessions WHERE token=?', [hashTok(tok)]);
    setSessionCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  // everything below requires a session
  app.use('/api', auth);

  app.get('/api/meta', (req, res) => {
    const s = getSettings();
    res.json({
      user: req.user,
      settings: s,
      integrations: { smtp: INV.smtpConfigured(), teams: INV.teamsConfigured(), teamsOrganizer: INV.teamsConfigured() ? process.env.MS_ORGANIZER : null },
      users: req.user.role === 'admin' ? db.all('SELECT id, name, role FROM users WHERE active=1 ORDER BY name') : [],
      stages: I.STAGES.concat('lost'),
      stageProb: I.STAGE_PROB,
      today: U.ymd(),
    });
  });

  app.put('/api/settings', adminOnly, wrap((req, res) => {
    const allowed = Object.keys(DEFAULT_SETTINGS);
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!allowed.includes(k)) continue;
      if (['weekly_visit_target', 'monthly_partner_target'].includes(k) && !(Number(v) >= 0)) throw bad('Targets must be numbers');
      db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, String(v ?? '')]);
    }
    broadcast({ entity: 'settings' }, req.user.id);
    res.json(getSettings());
  }));

  app.patch('/api/me', wrap((req, res) => {
    const { name, email, current_password, new_password } = req.body || {};
    const u = db.get('SELECT * FROM users WHERE id=?', [req.user.id]);
    if (new_password) {
      if (!U.verifyPassword(String(current_password || ''), u.pass_hash)) throw bad('Current password is incorrect');
      if (String(new_password).length < 8) throw bad('New password must be at least 8 characters');
      db.run('UPDATE users SET pass_hash=? WHERE id=?', [U.hashPassword(new_password), u.id]);
    }
    if (name) db.run('UPDATE users SET name=? WHERE id=?', [String(name).trim(), u.id]);
    if (email) db.run('UPDATE users SET email=? WHERE id=?', [String(email).trim(), u.id]);
    res.json({ ok: true });
  }));

  // users (admin)
  app.get('/api/users', adminOnly, (req, res) => res.json(db.all('SELECT id, email, name, role, active, created_at FROM users ORDER BY active DESC, name')));
  app.post('/api/users', adminOnly, wrap((req, res) => {
    const { name, email, role, password } = req.body || {};
    if (!name || !email || !password) throw bad('Name, email and a temporary password are required');
    if (String(password).length < 8) throw bad('Password must be at least 8 characters');
    if (db.get('SELECT id FROM users WHERE email=?', [email.trim()])) throw bad('That email is already in use');
    const r = db.run('INSERT INTO users (email, name, role, pass_hash) VALUES (?,?,?,?)', [email.trim(), name.trim(), role === 'admin' ? 'admin' : 'exec', U.hashPassword(password)]);
    res.json({ id: r.lastInsertRowid });
  }));
  app.patch('/api/users/:id', adminOnly, wrap((req, res) => {
    const id = Number(req.params.id);
    const { name, role, active, password } = req.body || {};
    if (id === req.user.id && (role === 'exec' || active === 0 || active === false)) throw bad("You can't demote or deactivate yourself");
    if (name) db.run('UPDATE users SET name=? WHERE id=?', [name, id]);
    if (role) db.run('UPDATE users SET role=? WHERE id=?', [role === 'admin' ? 'admin' : 'exec', id]);
    if (active !== undefined) {
      db.run('UPDATE users SET active=? WHERE id=?', [active ? 1 : 0, id]);
      if (!active) db.run('DELETE FROM sessions WHERE user_id=?', [id]);
    }
    if (password) {
      if (String(password).length < 8) throw bad('Password must be at least 8 characters');
      db.run('UPDATE users SET pass_hash=? WHERE id=?', [U.hashPassword(password), id]);
      db.run('DELETE FROM sessions WHERE user_id=?', [id]);
    }
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ realtime stream
  app.get('/api/stream', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 4000\n\n');
    const c = { res, user: req.user };
    clients.add(c);
    req.on('close', () => clients.delete(c));
  });

  // ------------------------------------------------------------------ dashboards
  app.get('/api/dashboard', (req, res) => res.json(I.dashboard(db, { ownerId: scope(req), settings: getSettings(), user: req.user })));
  app.get('/api/analytics', (req, res) => {
    const days = Math.min(730, Math.max(7, Number(req.query.days) || 90));
    res.json(I.analytics(db, { ownerId: scope(req), days, settings: getSettings() }));
  });
  app.get('/api/activity', (req, res) => {
    const o = scope(req);
    const rows = db.all(
      `SELECT a.*, u.name AS owner_name FROM activity a JOIN users u ON u.id=a.owner_id ${o ? 'WHERE a.owner_id=?' : ''} ORDER BY a.id DESC LIMIT ?`,
      o ? [o, Math.min(200, Number(req.query.limit) || 30)] : [Math.min(200, Number(req.query.limit) || 30)]
    );
    res.json(rows);
  });

  // ------------------------------------------------------------------ generic resources
  const T = 'text', N = 'num', B = 'bool';
  const RES = {
    leads: {
      cols: { company: T, contact_name: T, contact_role: T, phone: T, email: T, city: T, address: T, industry: T, source: T, stage: T, deal_size: N, probability: N, temperature: T, expected_close: T, lost_reason: T, notes: T },
      required: ['company'],
      select: `SELECT t.*, u.name AS owner_name,
        (SELECT MIN(due_date) FROM followups f WHERE f.lead_id=t.id AND f.done_at IS NULL) AS next_due,
        (SELECT MIN(start_at) FROM demos d WHERE d.lead_id=t.id AND d.status='scheduled') AS next_demo,
        (SELECT COUNT(*) FROM visits v WHERE v.lead_id=t.id AND v.status='completed') AS visit_count
        FROM leads t JOIN users u ON u.id=t.owner_id`,
      order: 't.updated_at DESC',
      filters: ['stage', 'temperature', 'source'],
      search: ['t.company', 't.contact_name', 't.city', 't.email', 't.phone', 't.industry'],
      label: (r) => r.company,
    },
    plans: {
      cols: { lead_id: N, title: T, planned_date: T, planned_time: T, purpose: T, status: T, unplanned: B },
      required: ['planned_date'],
      select: 'SELECT t.*, l.company AS lead_company, l.city AS lead_city, l.stage AS lead_stage FROM plans t LEFT JOIN leads l ON l.id=t.lead_id',
      order: "t.planned_date, COALESCE(t.planned_time, '99')",
      filters: ['week_start', 'status', 'lead_id'],
      dateCol: 'planned_date',
      label: (r) => r.title,
    },
    visits: {
      cols: { lead_id: N, company: T, contact_name: T, contact_role: T, contact_phone: T, contact_email: T, visit_date: T, outcome: T, takeaway: T, notes: T, next_step: T, follow_up_date: T, audio_file: T },
      required: [],
      select: 'SELECT t.*, l.stage AS lead_stage FROM visits t LEFT JOIN leads l ON l.id=t.lead_id',
      order: 't.visit_date DESC, t.id DESC',
      filters: ['lead_id', 'status', 'outcome'],
      dateCol: 'visit_date',
      search: ['t.company', 't.contact_name', 't.takeaway', 't.notes'],
      label: (r) => r.company,
    },
    followups: {
      cols: { lead_id: N, partner_id: N, outreach_id: N, title: T, kind: T, due_date: T, due_time: T },
      required: ['title', 'due_date'],
      select: 'SELECT t.*, l.company AS lead_company, p.name AS partner_name FROM followups t LEFT JOIN leads l ON l.id=t.lead_id LEFT JOIN partners p ON p.id=t.partner_id',
      order: "t.done_at IS NOT NULL, t.due_date, COALESCE(t.due_time,'99')",
      filters: ['lead_id', 'partner_id', 'kind'],
      dateCol: 'due_date',
      label: (r) => r.title,
    },
    demos: {
      cols: { lead_id: N, title: T, start_at: T, duration_min: N, mode: T, location: T, meeting_link: T, client_emails: T, product_emails: T, include_admin: B, agenda: T, status: T, recording_available: B, recording_shared: B, outcome_note: T },
      required: ['title', 'start_at'],
      select: 'SELECT t.*, l.company AS lead_company FROM demos t LEFT JOIN leads l ON l.id=t.lead_id',
      order: 't.start_at DESC',
      filters: ['lead_id', 'status', 'mode'],
      label: (r) => r.title,
    },
    expenses: {
      cols: { exp_date: T, category: T, amount: N, km: N, merchant: T, note: T, lead_id: N, visit_id: N, receipt_file: T, status: T },
      required: ['exp_date', 'category'],
      select: 'SELECT t.*, l.company AS lead_company, u.name AS owner_name FROM expenses t LEFT JOIN leads l ON l.id=t.lead_id JOIN users u ON u.id=t.owner_id',
      order: 't.exp_date DESC, t.id DESC',
      filters: ['category', 'status', 'lead_id'],
      dateCol: 'exp_date',
      search: ['t.merchant', 't.note', 't.category'],
      label: (r) => `${r.category} ${r.amount}`,
    },
    partners: {
      cols: { name: T, ptype: T, contact_name: T, phone: T, email: T, city: T, website: T, deal_size: N, stage: T, signed_at: T, onboarded_at: T, notes: T },
      required: ['name'],
      select: 'SELECT t.*, (SELECT MIN(due_date) FROM followups f WHERE f.partner_id=t.id AND f.done_at IS NULL) AS next_due FROM partners t',
      order: "CASE t.stage WHEN 'talks' THEN 0 WHEN 'signed' THEN 1 WHEN 'prospect' THEN 2 WHEN 'onboarded' THEN 3 ELSE 4 END, t.updated_at DESC",
      filters: ['stage', 'ptype'],
      search: ['t.name', 't.contact_name', 't.city'],
      label: (r) => r.name,
    },
    outreach: {
      cols: { channel: T, person: T, company: T, contact: T, subject: T, status: T, sent_date: T, follow_up_date: T, lead_id: N, notes: T },
      required: ['sent_date'],
      select: 'SELECT t.* FROM outreach t',
      order: 't.sent_date DESC, t.id DESC',
      filters: ['channel', 'status', 'lead_id'],
      dateCol: 'sent_date',
      search: ['t.person', 't.company', 't.contact', 't.subject', 't.notes'],
      label: (r) => r.person || r.company,
    },
  };

  function coerce(spec, body, partial) {
    const out = {};
    for (const [k, type] of Object.entries(spec.cols)) {
      if (!(k in body)) continue;
      let v = body[k];
      if (v === '' || v === undefined) v = null;
      if (v !== null) {
        if (type === N) {
          v = Number(v);
          if (!Number.isFinite(v)) throw bad(`${k} must be a number`);
        } else if (type === B) v = v ? 1 : 0;
        else v = String(v).trim().slice(0, 8000) || null;
      }
      out[k] = v;
    }
    if (!partial) for (const r of spec.required) if (out[r] === null || out[r] === undefined) throw bad(`${r.replace(/_/g, ' ')} is required`);
    return out;
  }

  const HOOKS = {
    leads: {
      before(d, prev, req) {
        if (d.stage) {
          const all = I.STAGES;
          if (![...all, 'lost'].includes(d.stage)) throw bad('Unknown stage');
          const idx = all.indexOf(d.stage);
          if (idx >= 0) d.max_stage = Math.max(prev?.max_stage ?? 0, idx);
          if (d.stage === 'won' && prev?.stage !== 'won') d.won_at = U.ymd();
          if (d.stage !== 'won' && prev?.stage === 'won') d.won_at = null;
        }
        if (!prev) d.last_touch_at = U.nowIso();
      },
      after(row, prev, req) {
        if (!prev) logActivity(row.owner_id, 'lead', `New lead: ${row.company}`, { ref_type: 'lead', ref_id: row.id, lead_id: row.id });
        else if (prev.stage !== row.stage) logActivity(row.owner_id, 'stage', `${row.company} moved to ${I.STAGE_LABEL[row.stage]}`, { ref_type: 'lead', ref_id: row.id, lead_id: row.id });
      },
    },
    plans: {
      before(d, prev, req) {
        if (d.planned_date) d.week_start = U.weekStart(d.planned_date);
        if (d.lead_id && !d.title) d.title = db.val('SELECT company FROM leads WHERE id=?', [d.lead_id]);
        if (!prev && !d.title) throw bad('Pick a lead or type a prospect name');
        if (!prev && d.unplanned === undefined) {
          // auto-flag additions made after Monday for the current/past week
          const today = U.ymd();
          d.unplanned = d.week_start <= U.weekStart(today) && today > d.week_start ? 1 : 0;
        }
      },
    },
    followups: {
      after(row, prev) {
        if (!prev && row.lead_id) touchLead(row.lead_id);
      },
    },
    demos: {
      before(d, prev, req) {
        if (!prev) {
          d.ics_uid = `${crypto.randomUUID()}@sales-navigator`;
          if (d.include_admin === undefined) d.include_admin = 1;
          if (!d.product_emails) d.product_emails = getSettings().product_team_emails || null;
        } else if (d.start_at || d.duration_min || d.meeting_link || d.client_emails || d.product_emails || d.title) {
          d.ics_seq = (prev.ics_seq || 0) + 1;
        }
        if (d.start_at) d.start_at = new Date(d.start_at).toISOString();
      },
      after(row, prev) {
        if (!prev) {
          logActivity(row.owner_id, 'demo', `Demo scheduled: ${row.title}`, { ref_type: 'demo', ref_id: row.id, lead_id: row.lead_id });
          if (row.lead_id) {
            const l = db.get('SELECT * FROM leads WHERE id=?', [row.lead_id]);
            const idx = I.STAGES.indexOf(l?.stage);
            if (l && idx >= 0 && idx < I.STAGES.indexOf('demo')) setLeadStage(l, 'demo');
            touchLead(row.lead_id);
          }
        } else if (prev.status !== row.status && row.status === 'held') {
          logActivity(row.owner_id, 'demo', `Demo held: ${row.title}`, { ref_type: 'demo', ref_id: row.id, lead_id: row.lead_id });
          if (row.lead_id) touchLead(row.lead_id);
        }
      },
    },
    expenses: {
      before(d, prev) {
        const cat = d.category ?? prev?.category;
        if (cat === 'Mileage' && d.km != null && (d.amount == null || (prev && d.km !== prev.km && d.amount === prev.amount))) {
          d.amount = Math.round(d.km * Number(getSettings().mileage_rate || 0) * 100) / 100;
        }
        if (!prev && d.amount == null) throw bad('Amount is required');
        if (d.status && !['draft', 'submitted', 'approved', 'reimbursed', 'rejected'].includes(d.status)) throw bad('Unknown status');
      },
    },
    partners: {
      before(d, prev) {
        if (d.stage === 'signed' && !d.signed_at && !prev?.signed_at) d.signed_at = U.ymd();
        if (d.stage === 'onboarded' && !d.onboarded_at && !prev?.onboarded_at) d.onboarded_at = U.ymd();
      },
      after(row, prev) {
        if (!prev) logActivity(row.owner_id, 'partner', `Partner added: ${row.name}`, { ref_type: 'partner', ref_id: row.id });
        else if (prev.stage !== row.stage) logActivity(row.owner_id, 'partner', `${row.name} → ${row.stage}`, { ref_type: 'partner', ref_id: row.id });
      },
    },
    outreach: {
      before(d, prev) {
        if (d.status && d.status !== 'sent' && d.status !== 'no_response' && (!prev || prev.status === 'sent' || prev.status === 'no_response')) d.replied_at = U.nowIso();
      },
      after(row, prev) {
        if (prev && prev.status !== row.status && row.status === 'meeting') logActivity(row.owner_id, 'outreach', `Meeting booked via ${row.channel}: ${row.person || row.company}`, { ref_type: 'outreach', ref_id: row.id, lead_id: row.lead_id });
        if (row.lead_id) touchLead(row.lead_id);
      },
    },
    visits: {},
  };

  function touchLead(leadId) {
    db.run('UPDATE leads SET last_touch_at=? WHERE id=?', [U.nowIso(), leadId]);
  }
  function setLeadStage(lead, stage) {
    const idx = I.STAGES.indexOf(stage);
    db.run("UPDATE leads SET stage=?, max_stage=MAX(max_stage, ?), won_at=CASE WHEN ?='won' THEN COALESCE(won_at, ?) ELSE won_at END, updated_at=? WHERE id=?", [stage, Math.max(idx, 0), stage, U.ymd(), U.nowIso(), lead.id]);
    logActivity(lead.owner_id, 'stage', `${lead.company} moved to ${I.STAGE_LABEL[stage]}`, { ref_type: 'lead', ref_id: lead.id, lead_id: lead.id });
  }

  function getRow(name, id) {
    const spec = RES[name];
    return db.get(`${spec.select} WHERE t.id=?`, [id]);
  }

  for (const [name, spec] of Object.entries(RES)) {
    const hooks = HOOKS[name] || {};

    app.get(`/api/${name}`, (req, res) => {
      const where = [];
      const params = [];
      const o = scope(req);
      if (o) {
        where.push('t.owner_id=?');
        params.push(o);
      }
      for (const f of spec.filters || []) {
        if (req.query[f] !== undefined && req.query[f] !== '') {
          where.push(`t.${f}=?`);
          params.push(req.query[f]);
        }
      }
      if (spec.dateCol && req.query.from) {
        where.push(`t.${spec.dateCol}>=?`);
        params.push(req.query.from);
      }
      if (spec.dateCol && req.query.to) {
        where.push(`t.${spec.dateCol}<=?`);
        params.push(req.query.to);
      }
      if (name === 'followups') {
        if (req.query.open === '1') where.push('t.done_at IS NULL');
        if (req.query.done === '1') where.push('t.done_at IS NOT NULL');
      }
      if (name === 'demos' && req.query.upcoming === '1') {
        where.push("t.status='scheduled'");
      }
      if (name === 'leads') {
        if (req.query.open === '1') where.push("t.stage NOT IN ('won','lost')");
        if (req.query.stale === '1') {
          where.push("t.stage NOT IN ('won','lost') AND COALESCE(t.last_touch_at,t.created_at) < ?");
          params.push(new Date(Date.now() - 14 * 86400e3).toISOString());
        }
        if (req.query.nonext === '1')
          where.push("t.stage IN ('contacted','qualified','demo','proposal') AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.lead_id=t.id AND f.done_at IS NULL) AND NOT EXISTS (SELECT 1 FROM demos d WHERE d.lead_id=t.id AND d.status='scheduled')");
      }
      if (req.query.q && spec.search) {
        where.push('(' + spec.search.map((c) => `${c} LIKE ?`).join(' OR ') + ')');
        for (const _ of spec.search) params.push(`%${req.query.q}%`);
      }
      const limit = Math.min(1000, Number(req.query.limit) || 500);
      const sql = `${spec.select} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${spec.order} LIMIT ${limit}`;
      res.json(db.all(sql, params));
    });

    app.get(`/api/${name}/:id`, (req, res) => {
      const row = getRow(name, Number(req.params.id));
      if (!row || (req.user.role !== 'admin' && row.owner_id !== req.user.id)) return res.status(404).json({ error: 'Not found' });
      res.json(row);
    });

    app.post(`/api/${name}`, wrap((req, res) => {
      if (name === 'visits') return createManualVisit(req, res);
      const d = coerce(spec, req.body || {}, false);
      const result = db.tx(() => {
        hooks.before?.(d, null, req);
        d.owner_id = req.user.id;
        const keys = Object.keys(d);
        const r = db.run(`INSERT INTO ${name} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => d[k]));
        const row = getRow(name, r.lastInsertRowid);
        hooks.after?.(row, null, req);
        return row;
      });
      broadcast({ entity: name, action: 'create', id: result.id }, result.owner_id);
      res.status(201).json(result);
    }));

    app.patch(`/api/${name}/:id`, wrap((req, res) => {
      const id = Number(req.params.id);
      const prev = db.get(`SELECT * FROM ${name} WHERE id=?`, [id]);
      if (!canEdit(req, prev)) throw new HttpError(404, 'Not found');
      const d = coerce(spec, req.body || {}, true);
      if (name === 'followups' && 'done' in (req.body || {})) d.done_at = req.body.done ? U.nowIso() : null;
      for (const r of spec.required) if (r in d && (d[r] === null || d[r] === '')) throw bad(`${r.replace(/_/g, ' ')} is required`);
      const result = db.tx(() => {
        hooks.before?.(d, prev, req);
        d.updated_at = U.nowIso();
        const keys = Object.keys(d);
        db.run(`UPDATE ${name} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, [...keys.map((k) => d[k]), id]);
        const row = getRow(name, id);
        hooks.after?.(row, prev, req);
        if (name === 'followups' && d.done_at && row.lead_id) touchLead(row.lead_id);
        return row;
      });
      broadcast({ entity: name, action: 'update', id }, result.owner_id);
      res.json(result);
    }));

    app.delete(`/api/${name}/:id`, wrap((req, res) => {
      const id = Number(req.params.id);
      const prev = db.get(`SELECT * FROM ${name} WHERE id=?`, [id]);
      if (!canEdit(req, prev)) throw new HttpError(404, 'Not found');
      db.tx(() => {
        db.run(`DELETE FROM ${name} WHERE id=?`, [id]);
        if (name === 'leads') {
          for (const t of ['plans', 'visits', 'followups', 'demos', 'expenses', 'outreach']) db.run(`UPDATE ${t} SET lead_id=NULL WHERE lead_id=?`, [id]);
          db.run('UPDATE activity SET lead_id=NULL WHERE lead_id=?', [id]);
        }
        if (name === 'visits') db.run("UPDATE plans SET status='planned', visit_id=NULL WHERE visit_id=?", [id]);
      });
      broadcast({ entity: name, action: 'delete', id }, prev.owner_id);
      res.json({ ok: true });
    }));
  }

  // ------------------------------------------------------------------ leads: detail with timeline
  app.get('/api/leads/:id/timeline', (req, res) => {
    const id = Number(req.params.id);
    const lead = getRow('leads', id);
    if (!lead || (req.user.role !== 'admin' && lead.owner_id !== req.user.id)) return res.status(404).json({ error: 'Not found' });
    res.json({
      lead,
      visits: db.all('SELECT * FROM visits WHERE lead_id=? ORDER BY visit_date DESC, id DESC', [id]),
      followups: db.all('SELECT * FROM followups WHERE lead_id=? ORDER BY done_at IS NOT NULL, due_date', [id]),
      demos: db.all('SELECT * FROM demos WHERE lead_id=? ORDER BY start_at DESC', [id]),
      outreach: db.all('SELECT * FROM outreach WHERE lead_id=? ORDER BY sent_date DESC', [id]),
      plans: db.all("SELECT * FROM plans WHERE lead_id=? AND status='planned' ORDER BY planned_date", [id]),
      activity: db.all('SELECT * FROM activity WHERE lead_id=? ORDER BY id DESC LIMIT 50', [id]),
    });
  });

  // ------------------------------------------------------------------ visits: check-in / check-out
  function ensureLead(req, { lead_id, company, contact_name, contact_phone, contact_email, contact_role, source = 'field' }) {
    if (lead_id) {
      const l = db.get('SELECT * FROM leads WHERE id=?', [lead_id]);
      if (!canEdit(req, l)) throw bad('Lead not found');
      return l;
    }
    company = String(company || '').trim();
    if (!company) throw bad('Pick a lead or type the company name');
    const existing = db.get('SELECT * FROM leads WHERE owner_id=? AND company=? COLLATE NOCASE', [req.user.id, company]);
    if (existing) return existing;
    const r = db.run('INSERT INTO leads (owner_id, company, contact_name, contact_role, phone, email, source, stage, last_touch_at) VALUES (?,?,?,?,?,?,?,?,?)', [
      req.user.id, company, contact_name || null, contact_role || null, contact_phone || null, contact_email || null, source, 'new', U.nowIso(),
    ]);
    logActivity(req.user.id, 'lead', `New lead: ${company}`, { ref_type: 'lead', ref_id: r.lastInsertRowid, lead_id: r.lastInsertRowid });
    return db.get('SELECT * FROM leads WHERE id=?', [r.lastInsertRowid]);
  }

  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  app.post('/api/checkin', wrap((req, res) => {
    const b = req.body || {};
    const active = db.get("SELECT id, company FROM visits WHERE owner_id=? AND status='active'", [req.user.id]);
    if (active) throw new HttpError(409, `You're still checked in at ${active.company}. Check out first.`);
    const row = db.tx(() => {
      let plan = null;
      if (b.plan_id) {
        plan = db.get('SELECT * FROM plans WHERE id=? AND owner_id=?', [b.plan_id, req.user.id]);
        if (!plan) throw bad('Plan not found');
      }
      const lead = ensureLead(req, { lead_id: b.lead_id || plan?.lead_id, company: b.company || plan?.title });
      if (plan && !plan.lead_id) db.run('UPDATE plans SET lead_id=? WHERE id=?', [lead.id, plan.id]);
      const now = U.nowIso();
      const r = db.run(
        `INSERT INTO visits (owner_id, lead_id, plan_id, company, contact_name, contact_role, contact_phone, contact_email, visit_date, checkin_at, checkin_lat, checkin_lng, checkin_acc, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'active')`,
        [req.user.id, lead.id, plan?.id, lead.company, lead.contact_name, lead.contact_role, lead.phone, lead.email, U.ymd(), now, num(b.lat), num(b.lng), num(b.acc)]
      );
      logActivity(req.user.id, 'checkin', `Checked in at ${lead.company}`, { ref_type: 'visit', ref_id: r.lastInsertRowid, lead_id: lead.id });
      return getRow('visits', r.lastInsertRowid);
    });
    broadcast({ entity: 'visits', action: 'checkin', id: row.id }, req.user.id);
    res.status(201).json(row);
  }));

  app.get('/api/checkin/active', (req, res) => {
    res.json(db.get("SELECT t.*, l.stage AS lead_stage FROM visits t LEFT JOIN leads l ON l.id=t.lead_id WHERE t.owner_id=? AND t.status='active' ORDER BY t.id DESC LIMIT 1", [req.user.id]) || null);
  });

  function validateCapture(b) {
    if (!String(b.contact_name || '').trim()) throw bad('Who did you meet? Add the contact name.');
    if (!['positive', 'neutral', 'negative'].includes(b.outcome)) throw bad('Pick how the visit went.');
    if (!String(b.takeaway || '').trim()) throw bad('Add one key takeaway — even a single line helps.');
    if (!String(b.next_step || '').trim() && !b.no_next_step) throw bad('Add the next step, or mark “no next step”.');
    if (b.follow_up_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.follow_up_date)) throw bad('Follow-up date looks wrong');
  }

  function completeVisit(req, visit, b) {
    const s = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
    const fields = {
      contact_name: s(b.contact_name), contact_role: s(b.contact_role), contact_phone: s(b.contact_phone), contact_email: s(b.contact_email),
      outcome: b.outcome, takeaway: s(b.takeaway), notes: s(b.notes), next_step: b.no_next_step ? null : s(b.next_step),
      follow_up_date: b.no_next_step ? null : s(b.follow_up_date), audio_file: s(b.audio_file) || visit.audio_file,
      status: 'completed', updated_at: U.nowIso(),
    };
    const keys = Object.keys(fields);
    db.run(`UPDATE visits SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, [...keys.map((k) => fields[k]), visit.id]);

    const lead = visit.lead_id ? db.get('SELECT * FROM leads WHERE id=?', [visit.lead_id]) : null;
    if (lead) {
      // fill contact gaps on the lead without overwriting what's there
      db.run(
        `UPDATE leads SET contact_name=COALESCE(contact_name, ?), contact_role=COALESCE(contact_role, ?), phone=COALESCE(phone, ?), email=COALESCE(email, ?), last_touch_at=?, updated_at=? WHERE id=?`,
        [fields.contact_name, fields.contact_role, fields.contact_phone, fields.contact_email, U.nowIso(), U.nowIso(), lead.id]
      );
      const target = b.stage && [...I.STAGES, 'lost'].includes(b.stage) ? b.stage : lead.stage === 'new' ? 'contacted' : null;
      if (target && target !== lead.stage) setLeadStage(lead, target);
      if (b.deal_size !== undefined && num(b.deal_size) !== null) db.run('UPDATE leads SET deal_size=? WHERE id=?', [num(b.deal_size), lead.id]);
    }

    // keep the weekly plan honest: link to a plan, or record as unplanned
    let planId = visit.plan_id;
    if (!planId && visit.lead_id) {
      const p = db.get("SELECT id FROM plans WHERE owner_id=? AND lead_id=? AND status='planned' AND week_start=? ORDER BY planned_date LIMIT 1", [visit.owner_id, visit.lead_id, U.weekStart(visit.visit_date)]);
      planId = p?.id;
    }
    if (planId) db.run("UPDATE plans SET status='done', visit_id=?, updated_at=? WHERE id=?", [visit.id, U.nowIso(), planId]);
    else {
      const r = db.run("INSERT INTO plans (owner_id, week_start, lead_id, title, planned_date, planned_time, purpose, status, unplanned, visit_id) VALUES (?,?,?,?,?,?,?,'done',1,?)", [
        visit.owner_id, U.weekStart(visit.visit_date), visit.lead_id, visit.company, visit.visit_date,
        visit.checkin_at ? new Date(visit.checkin_at).toTimeString().slice(0, 5) : null, 'Unplanned visit', visit.id,
      ]);
      planId = r.lastInsertRowid;
    }
    db.run('UPDATE visits SET plan_id=? WHERE id=?', [planId, visit.id]);

    if (fields.follow_up_date) {
      db.run('INSERT INTO followups (owner_id, lead_id, title, kind, due_date) VALUES (?,?,?,?,?)', [
        visit.owner_id, visit.lead_id, fields.next_step || `Follow up with ${visit.company}`, b.follow_up_kind || 'call', fields.follow_up_date,
      ]);
    }
    const mood = { positive: '👍', neutral: '•', negative: '👎' }[fields.outcome] || '';
    logActivity(visit.owner_id, 'visit', `Visited ${visit.company} ${mood} — ${fields.takeaway}`, { ref_type: 'visit', ref_id: visit.id, lead_id: visit.lead_id });
    return getRow('visits', visit.id);
  }

  app.post('/api/visits/:id/checkout', wrap((req, res) => {
    const v = db.get('SELECT * FROM visits WHERE id=?', [Number(req.params.id)]);
    if (!canEdit(req, v)) throw new HttpError(404, 'Visit not found');
    if (v.status !== 'active') throw bad('This visit is already checked out');
    const b = req.body || {};
    validateCapture(b);
    const row = db.tx(() => {
      db.run('UPDATE visits SET checkout_at=?, checkout_lat=?, checkout_lng=?, checkout_acc=? WHERE id=?', [U.nowIso(), num(b.lat), num(b.lng), num(b.acc), v.id]);
      return completeVisit(req, { ...v }, b);
    });
    broadcast({ entity: 'visits', action: 'checkout', id: row.id }, row.owner_id);
    res.json(row);
  }));

  app.post('/api/visits/:id/cancel-checkin', wrap((req, res) => {
    const v = db.get('SELECT * FROM visits WHERE id=?', [Number(req.params.id)]);
    if (!canEdit(req, v) || v.status !== 'active') throw new HttpError(404, 'No active check-in');
    db.run('DELETE FROM visits WHERE id=?', [v.id]);
    broadcast({ entity: 'visits', action: 'delete', id: v.id }, v.owner_id);
    res.json({ ok: true });
  }));

  function createManualVisit(req, res) {
    const b = req.body || {};
    validateCapture(b);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.visit_date || '') ? b.visit_date : U.ymd();
    const row = db.tx(() => {
      let plan = b.plan_id ? db.get('SELECT * FROM plans WHERE id=? AND owner_id=?', [b.plan_id, req.user.id]) : null;
      const lead = ensureLead(req, { lead_id: b.lead_id || plan?.lead_id, company: b.company || plan?.title, contact_name: b.contact_name, contact_phone: b.contact_phone, contact_email: b.contact_email, contact_role: b.contact_role });
      const r = db.run("INSERT INTO visits (owner_id, lead_id, plan_id, company, visit_date, status) VALUES (?,?,?,?,?, 'active')", [req.user.id, lead.id, plan?.id, lead.company, date]);
      return completeVisit(req, db.get('SELECT * FROM visits WHERE id=?', [r.lastInsertRowid]), b);
    });
    broadcast({ entity: 'visits', action: 'create', id: row.id }, row.owner_id);
    res.status(201).json(row);
  }

  // ------------------------------------------------------------------ plans helpers
  app.post('/api/plans/carry-forward', wrap((req, res) => {
    const to = U.weekStart(req.body?.week_start || U.ymd());
    const from = U.addDays(to, -7);
    const rows = db.all("SELECT * FROM plans WHERE owner_id=? AND week_start=? AND status='planned'", [req.user.id, from]);
    let n = 0;
    db.tx(() => {
      for (const p of rows) {
        const dow = U.daysBetween(from, p.planned_date);
        const nd = U.addDays(to, Math.min(Math.max(dow, 0), 4));
        db.run('INSERT INTO plans (owner_id, week_start, lead_id, title, planned_date, planned_time, purpose, status, unplanned) VALUES (?,?,?,?,?,?,?,?,0)', [req.user.id, to, p.lead_id, p.title, nd, p.planned_time, p.purpose, 'planned']);
        db.run("UPDATE plans SET status='missed', updated_at=? WHERE id=?", [U.nowIso(), p.id]);
        n++;
      }
    });
    broadcast({ entity: 'plans', action: 'bulk' }, req.user.id);
    res.json({ moved: n });
  }));

  // ------------------------------------------------------------------ outreach → lead
  app.post('/api/outreach/:id/convert', wrap((req, res) => {
    const o = db.get('SELECT * FROM outreach WHERE id=?', [Number(req.params.id)]);
    if (!canEdit(req, o)) throw new HttpError(404, 'Not found');
    if (o.lead_id) return res.json(getRow('leads', o.lead_id));
    const lead = db.tx(() => {
      const contact = String(o.contact || '');
      const l = ensureLead(req, {
        company: o.company || o.person, contact_name: o.person,
        contact_email: contact.includes('@') ? contact : null, contact_phone: /^[+\d][\d\s-]{6,}$/.test(contact) ? contact : null, source: 'outreach',
      });
      db.run('UPDATE outreach SET lead_id=?, updated_at=? WHERE id=?', [l.id, U.nowIso(), o.id]);
      if (l.stage === 'new') setLeadStage(l, 'contacted');
      return getRow('leads', l.id);
    });
    broadcast({ entity: 'leads', action: 'create', id: lead.id }, lead.owner_id);
    res.json(lead);
  }));

  // ------------------------------------------------------------------ demos: invites & ICS
  function demoFor(req) {
    const d = db.get('SELECT * FROM demos WHERE id=?', [Number(req.params.id)]);
    if (!canEdit(req, d)) throw new HttpError(404, 'Demo not found');
    return d;
  }
  app.get('/api/demos/:id/ics', wrap((req, res) => {
    const d = demoFor(req);
    const lead = d.lead_id ? db.get('SELECT * FROM leads WHERE id=?', [d.lead_id]) : null;
    const owner = db.get('SELECT name, email FROM users WHERE id=?', [d.owner_id]);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="demo-${d.id}.ics"`);
    res.send(INV.buildIcs(d, lead, owner, getSettings()));
  }));

  app.post('/api/demos/:id/invite', wrap(async (req, res) => {
    const d = demoFor(req);
    const settings = getSettings();
    const lead = d.lead_id ? db.get('SELECT * FROM leads WHERE id=?', [d.lead_id]) : null;
    const owner = db.get('SELECT name, email FROM users WHERE id=?', [d.owner_id]);
    const { all } = INV.recipientsFor(d, settings);
    if (!all.length) throw bad('Add at least one attendee email (client, product team or admin).');
    let channel, recipients, link = d.meeting_link, extId = d.ext_event_id;
    if (INV.teamsConfigured()) {
      const r = await INV.upsertTeamsMeeting(d, lead, settings);
      channel = 'teams';
      recipients = r.recipients;
      link = r.joinUrl;
      extId = r.id;
    } else if (INV.smtpConfigured()) {
      recipients = await INV.sendInviteEmail(d, lead, owner, settings);
      channel = 'email';
    } else {
      return res.json({ fallback: true, recipients: all, message: 'Email is not configured on the server — download the invite or open it in your mail app.' });
    }
    db.run('UPDATE demos SET invite_sent_at=?, invite_channel=?, meeting_link=?, ext_event_id=?, updated_at=? WHERE id=?', [U.nowIso(), channel, link, extId, U.nowIso(), d.id]);
    logActivity(d.owner_id, 'demo', `Invite sent for ${d.title} (${recipients.length} attendees)`, { ref_type: 'demo', ref_id: d.id, lead_id: d.lead_id });
    broadcast({ entity: 'demos', action: 'update', id: d.id }, d.owner_id);
    res.json({ ok: true, channel, recipients, demo: getRow('demos', d.id) });
  }));

  app.post('/api/demos/:id/mark-sent', wrap((req, res) => {
    const d = demoFor(req);
    db.run('UPDATE demos SET invite_sent_at=?, invite_channel=?, updated_at=? WHERE id=?', [U.nowIso(), 'manual', U.nowIso(), d.id]);
    broadcast({ entity: 'demos', action: 'update', id: d.id }, d.owner_id);
    res.json(getRow('demos', d.id));
  }));

  app.post('/api/demos/:id/cancel', wrap(async (req, res) => {
    const d = demoFor(req);
    db.run("UPDATE demos SET status='cancelled', ics_seq=ics_seq+1, updated_at=? WHERE id=?", [U.nowIso(), d.id]);
    const nd = db.get('SELECT * FROM demos WHERE id=?', [d.id]);
    let notified = null;
    try {
      if (d.invite_channel === 'teams' && d.ext_event_id && INV.teamsConfigured()) {
        await INV.cancelTeamsMeeting(d);
        notified = 'teams';
      } else if (d.invite_channel === 'email' && INV.smtpConfigured()) {
        const lead = d.lead_id ? db.get('SELECT * FROM leads WHERE id=?', [d.lead_id]) : null;
        await INV.sendInviteEmail(nd, lead, db.get('SELECT name, email FROM users WHERE id=?', [d.owner_id]), getSettings());
        notified = 'email';
      }
    } catch (e) {
      notified = 'failed: ' + e.message;
    }
    logActivity(d.owner_id, 'demo', `Demo cancelled: ${d.title}`, { ref_type: 'demo', ref_id: d.id, lead_id: d.lead_id });
    broadcast({ entity: 'demos', action: 'update', id: d.id }, d.owner_id);
    res.json({ ok: true, notified, demo: getRow('demos', d.id) });
  }));

  // ------------------------------------------------------------------ uploads (receipts, voice notes)
  const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3' };
  app.post('/api/uploads', wrap((req, res) => {
    const m = /^data:([\w/+.-]+)(?:;[\w=-]+)*;base64,(.+)$/s.exec(String(req.body?.dataUrl || ''));
    if (!m) throw bad('Upload not understood');
    const mime = m[1].toLowerCase();
    const ext = MIME_EXT[mime];
    if (!ext) throw bad('Only images, PDFs and audio are accepted');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 12 * 1024 * 1024) throw bad('File too large (12 MB max)');
    const name = `${U.token(18)}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    res.status(201).json({ file: name, size: buf.length, mime });
  }));
  app.get('/api/files/:name', (req, res) => {
    const name = path.basename(req.params.name);
    if (!/^[\w-]+\.\w+$/.test(name)) return res.status(400).end();
    const p = path.join(UPLOAD_DIR, name);
    if (!fs.existsSync(p)) return res.status(404).end();
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(p);
  });

  // ------------------------------------------------------------------ search
  app.get('/api/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const o = scope(req);
    const own = o ? 'AND owner_id=?' : '';
    const p = (n) => [...Array(n).fill(`%${q}%`), ...(o ? [o] : [])];
    const out = [
      ...db.all(`SELECT 'lead' AS type, id, company AS title, COALESCE(contact_name,'') || CASE WHEN city IS NOT NULL THEN ' · ' || city ELSE '' END AS sub, stage AS tag FROM leads WHERE (company LIKE ? OR contact_name LIKE ? OR city LIKE ? OR email LIKE ? OR phone LIKE ?) ${own} LIMIT 8`, p(5)),
      ...db.all(`SELECT 'partner' AS type, id, name AS title, COALESCE(contact_name,'') AS sub, stage AS tag FROM partners WHERE (name LIKE ? OR contact_name LIKE ?) ${own} LIMIT 5`, p(2)),
      ...db.all(`SELECT 'outreach' AS type, id, COALESCE(person, company) AS title, COALESCE(company,'') || ' · ' || channel AS sub, status AS tag FROM outreach WHERE (person LIKE ? OR company LIKE ? OR contact LIKE ?) ${own} LIMIT 5`, p(3)),
      ...db.all(`SELECT 'visit' AS type, id, company AS title, visit_date || ' · ' || COALESCE(takeaway,'') AS sub, outcome AS tag, lead_id FROM visits WHERE status='completed' AND (takeaway LIKE ? OR notes LIKE ?) ${own} LIMIT 5`, p(2)),
    ];
    res.json(out);
  });

  // ------------------------------------------------------------------ exports
  app.get('/api/export/:file', (req, res) => {
    const m = /^(\w+)\.csv$/.exec(req.params.file);
    if (m && RES[m[1]]) {
      const name = m[1];
      const o = scope(req);
      const rows = db.all(`${RES[name].select} ${o ? 'WHERE t.owner_id=?' : ''} ORDER BY t.id`, o ? [o] : []);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}-${U.ymd()}.csv"`);
      return res.send('\ufeff' + U.csv(rows));
    }
    if (req.params.file === 'backup.db' && req.user.role === 'admin') {
      db.saveNow();
      res.setHeader('Content-Disposition', `attachment; filename="sales-navigator-${U.ymd()}.db"`);
      return res.sendFile(path.join(DATA_DIR, 'sales.db'));
    }
    res.status(404).json({ error: 'Unknown export' });
  });

  // ------------------------------------------------------------------ errors
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message });
  });

  // ------------------------------------------------------------------ static + SPA
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      setHeaders(res, p) {
        if (p.endsWith('sw.js') || p.endsWith('.html') || p.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
        else res.setHeader('Cache-Control', 'public, max-age=300');
      },
    })
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  const server = app.listen(PORT, HOST, () => {
    console.log(`\n  Panacea Bioedge · Sales Navigator`);
    console.log(`  → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`  data: ${DATA_DIR}`);
    console.log(`  email invites: ${INV.smtpConfigured() ? 'SMTP on' : 'off (ICS download)'} · Teams: ${INV.teamsConfigured() ? 'on' : 'off'}\n`);
  });

  const shutdown = () => {
    console.log('Saving and shutting down…');
    try {
      db.saveNow();
    } catch (e) {
      console.error(e);
    }
    for (const c of clients) c.res.end();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
