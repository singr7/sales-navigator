// Seeds realistic sample data for a test drive. Refuses to touch a database
// that already has users unless --force is given.
//   DATA_DIR=./demo-data node scripts/seed-demo.js
//   DATA_DIR=./demo-data PORT=4301 npm start      (login: demo@example.com / demo12345)
require('../server/env').load();
const path = require('path');
const { Database } = require('../server/db');
const U = require('../server/util');

(async () => {
  const dir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
  const db = await Database.open(path.join(dir, 'sales.db'));
  if (db.val('SELECT COUNT(*) FROM users') > 0 && !process.argv.includes('--force')) {
    console.error(`Refusing: ${dir} already has users. Use a fresh DATA_DIR (or --force).`);
    process.exit(1);
  }
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const today = U.ymd();
  const iso = (dateStr, h = 11, m = 0) => { const d = U.parseYmd(dateStr); d.setHours(h, m); return d.toISOString(); };

  db.tx(() => {
    const uid = db.run('INSERT INTO users (email, name, role, pass_hash) VALUES (?,?,?,?)', ['demo@example.com', 'Aarav Mehta', 'admin', U.hashPassword('demo12345')]).lastInsertRowid;
    for (const [k, v] of Object.entries({ admin_email: 'admin@yourcompany.com', product_team_emails: 'product@yourcompany.com, solutions@yourcompany.com' }))
      db.run('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)', [k, v]);

    const companies = ['Sunrise Multispeciality Hospital', 'Apex Diagnostics', 'MedLine Pharma Distributors', 'Lotus Fertility Centre', 'Carewell Clinics', 'Nova Cancer Institute', 'GreenLeaf Biotech', 'Orbit Pathology Labs', 'Vedanta Eye Hospital', 'Pulse Cardiac Care', 'Trinity Medical College', 'Shanti Nursing Home', 'Genome Path Labs', 'Kalpa Ayurveda', 'Meridian Hospitals', 'Aster Wellness Chain', 'BioNova Research', 'CityCare Polyclinic', 'Zenith Orthopaedics', 'Harmony Maternity Home'];
    const people = ['Anita Rao', 'Vikram Shah', 'Priya Nair', 'Rahul Verma', 'Neha Kapoor', 'Arjun Iyer', 'Kavya Menon', 'Rohan Das', 'Sneha Pillai', 'Karan Malhotra'];
    const cities = ['Bengaluru', 'Mumbai', 'Pune', 'Hyderabad', 'Chennai', 'Gurugram'];
    const stages = ['new', 'contacted', 'contacted', 'qualified', 'qualified', 'demo', 'proposal', 'won', 'won', 'lost', 'new', 'qualified', 'demo', 'contacted', 'proposal', 'new', 'won', 'qualified', 'lost', 'contacted'];
    const idx = { new: 0, contacted: 1, qualified: 2, demo: 3, proposal: 4, won: 5, lost: 2 };
    const takeaways = ['Purchase committee meets on the 15th; needs a costed proposal', 'Current supplier contract ends in March — strong opening', 'Keen on a 3-month pilot in the pathology wing', 'Wants integration with their HIS before deciding', 'Pricing is the main objection; asked for volume tiers', 'Medical director is a champion, procurement is cautious', 'Asked for a reference hospital in the same city', 'Budget frozen until the new financial year'];

    const leadIds = companies.map((c, i) => {
      const created = U.addDays(today, -Math.floor(rnd() * 110) - 5);
      const st = stages[i];
      const r = db.run(
        `INSERT INTO leads (owner_id, company, contact_name, contact_role, phone, email, city, industry, source, stage, max_stage, deal_size, temperature, expected_close, lost_reason, last_touch_at, won_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [uid, c, people[i % people.length], pick(['Medical Director', 'Procurement Head', 'Lab Director', 'CEO', 'Head of Operations']), `+91 9${Math.floor(100000000 + rnd() * 899999999)}`, `${people[i % people.length].split(' ')[0].toLowerCase()}@${c.split(' ')[0].toLowerCase()}.com`,
          pick(cities), pick(['Hospital', 'Diagnostics', 'Pharma', 'Research', 'Clinic chain', 'Biotech']), pick(['field', 'field', 'referral', 'outreach', 'inbound', 'event', 'partner']), st, idx[st],
          Math.round((2 + rnd() * 28)) * 50000, pick(['hot', 'warm', 'warm', 'cold']), st === 'won' || st === 'lost' ? null : U.addDays(today, 10 + Math.floor(rnd() * 60)),
          st === 'lost' ? pick(['Went with incumbent', 'Budget cut', 'No decision']) : null,
          i % 6 === 4 ? iso(U.addDays(today, -20)) : iso(U.addDays(today, -Math.floor(rnd() * 10))), st === 'won' ? U.addDays(today, -Math.floor(rnd() * 120)) : null, iso(created), iso(created)]
      ).lastInsertRowid;
      return { id: r, company: c, contact: people[i % people.length] };
    });

    // visits over 10 weeks
    const ws = U.weekStart(today);
    for (let w = 9; w >= 0; w--) {
      const n = w === 0 ? 2 : 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const d = U.addDays(U.addDays(ws, -7 * w), Math.min(4, k * 2));
        if (d > today) continue;
        const L = pick(leadIds);
        const out = pick(['positive', 'positive', 'neutral', 'negative']);
        const vid = db.run(
          `INSERT INTO visits (owner_id, lead_id, company, contact_name, contact_phone, visit_date, checkin_at, checkin_lat, checkin_lng, checkin_acc, checkout_at, checkout_lat, checkout_lng, outcome, takeaway, next_step, follow_up_date, status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'completed')`,
          [uid, L.id, L.company, L.contact, '+91 98450 00000', d, iso(d, 10 + k, 15), 12.97 + rnd() / 10, 77.59 + rnd() / 10, 15, iso(d, 11 + k, 5), 12.97, 77.59, out, pick(takeaways), 'Send proposal', U.addDays(d, 5)]
        ).lastInsertRowid;
        db.run("INSERT INTO plans (owner_id, week_start, lead_id, title, planned_date, planned_time, purpose, status, unplanned, visit_id) VALUES (?,?,?,?,?,?,?,'done',?,?)", [uid, U.weekStart(d), L.id, L.company, d, `${10 + k}:00`, 'Discovery', rnd() < 0.25 ? 1 : 0, vid]);
        db.run('INSERT INTO activity (owner_id, kind, ref_type, ref_id, lead_id, summary, created_at) VALUES (?,?,?,?,?,?,?)', [uid, 'visit', 'visit', vid, L.id, `Visited ${L.company}`, iso(d, 12)]);
      }
    }
    // this week's open plans
    [[1, '11:00', 'Proposal discussion'], [2, '15:30', 'Intro meeting'], [3, '10:00', 'Product walkthrough']].forEach(([off, t, p], i) => {
      const d = U.addDays(today, off - 1 + (i === 0 ? 0 : 0));
      const L = leadIds[i + 3];
      db.run("INSERT INTO plans (owner_id, week_start, lead_id, title, planned_date, planned_time, purpose, status, unplanned) VALUES (?,?,?,?,?,?,?,'planned',0)", [uid, U.weekStart(d), L.id, L.company, d, t, p]);
    });
    // one ad-hoc visit this week, so the plan shows how unplanned work is tagged
    db.run("INSERT INTO plans (owner_id, week_start, lead_id, title, planned_date, planned_time, purpose, status, unplanned) VALUES (?,?,?,?,?,?,?,'done',1)", [uid, U.weekStart(today), leadIds[8].id, leadIds[8].company, today, '09:30', 'Drop-in visit']);
    // follow-ups
    [[-2, 'Send revised pricing to Apex Diagnostics'], [0, 'Call Dr. Vikram re: pilot scope'], [0, 'Share hospital case study with MedLine'], [1, 'Confirm demo attendees'], [4, 'Check in on contract redlines']].forEach(([off, t], i) =>
      db.run('INSERT INTO followups (owner_id, lead_id, title, kind, due_date, due_time) VALUES (?,?,?,?,?,?)', [uid, leadIds[i + 1].id, t, pick(['call', 'email']), U.addDays(today, off), off === 0 ? '16:00' : null]));
    // demos
    const dIn = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
    db.run("INSERT INTO demos (owner_id, lead_id, title, start_at, duration_min, mode, client_emails, product_emails, include_admin, status, invite_sent_at, invite_channel, ics_uid) VALUES (?,?,?,?,?,?,?,?,1,'scheduled',?,?,?)", [uid, leadIds[5].id, `Panacea Bioedge demo — ${leadIds[5].company}`, dIn(2, 15), 45, 'virtual', 'kavya@meridian.com', 'product@yourcompany.com', U.nowIso(), 'email', 'seed-1@rsg']);
    db.run("INSERT INTO demos (owner_id, lead_id, title, start_at, duration_min, mode, client_emails, product_emails, include_admin, status, ics_uid) VALUES (?,?,?,?,?,?,?,?,1,'scheduled',?)", [uid, leadIds[12].id, `Panacea Bioedge demo — ${leadIds[12].company}`, dIn(5, 11), 60, 'virtual', 'neha@lumen.com', 'product@yourcompany.com', 'seed-2@rsg']);
    db.run("INSERT INTO demos (owner_id, lead_id, title, start_at, duration_min, mode, include_admin, status, recording_available, recording_shared, outcome_note, ics_uid) VALUES (?,?,?,?,?,?,1,'held',1,1,?,?)", [uid, leadIds[6].id, `Panacea Bioedge demo — ${leadIds[6].company}`, dIn(-6, 14), 45, 'virtual', 'Loved the reporting module; asked about data security', 'seed-3@rsg']);
    db.run("INSERT INTO demos (owner_id, lead_id, title, start_at, duration_min, mode, include_admin, status, ics_uid) VALUES (?,?,?,?,?,?,1,'scheduled',?)", [uid, leadIds[3].id, `Panacea Bioedge demo — ${leadIds[3].company}`, dIn(-1, 12), 45, 'virtual', 'seed-4@rsg']);
    // outreach
    for (let i = 0; i < 26; i++) {
      const d = U.addDays(today, -Math.floor(rnd() * 40));
      const st = pick(['sent', 'sent', 'sent', 'no_response', 'replied', 'interested', 'meeting', 'not_interested']);
      db.run('INSERT INTO outreach (owner_id, channel, person, company, contact, subject, status, sent_date, follow_up_date) VALUES (?,?,?,?,?,?,?,?,?)', [uid, pick(['email', 'email', 'linkedin', 'linkedin', 'call', 'whatsapp']), pick(people), pick(companies), 'contact@example.com', pick(['Faster lab turnaround, proven in 40 hospitals', 'Quick question on your diagnostics workflow', 'Congrats on the new wing']), st, d, st === 'sent' ? U.addDays(d, 4) : null]);
    }
    // partners
    const mStart = U.monthStart(today);
    [['CureLink Distributors', 'si', 'onboarded', U.addDays(mStart, 3)], ['Prism Medical Supplies', 'channel', 'signed', null], ['Northstar Health Consulting', 'referral', 'talks', null], ['Atlas HealthTech', 'technology', 'onboarded', U.addDays(mStart, -20)], ['Vega Pharma Channel', 'reseller', 'prospect', null]].forEach(([n, t, s, on]) =>
      db.run('INSERT INTO partners (owner_id, name, ptype, contact_name, city, deal_size, stage, onboarded_at) VALUES (?,?,?,?,?,?,?,?)', [uid, n, t, pick(people), pick(cities), Math.round(3 + rnd() * 20) * 100000, s, on]));
    // expenses
    for (let i = 0; i < 12; i++) {
      const cat = pick(['Travel', 'Fuel', 'Meals', 'Mileage', 'Parking & tolls', 'Client entertainment']);
      const km = cat === 'Mileage' ? 20 + Math.floor(rnd() * 60) : null;
      db.run('INSERT INTO expenses (owner_id, exp_date, category, amount, km, merchant, status) VALUES (?,?,?,?,?,?,?)', [uid, U.addDays(today, -Math.floor(rnd() * 25)), cat, km ? km * 10 : Math.round(150 + rnd() * 2500), km, cat === 'Mileage' ? null : pick(['Uber', 'Café Coffee Day', 'HP Petrol', 'Hotel Residency', 'FASTag']), pick(['draft', 'submitted', 'approved', 'reimbursed'])]);
    }
  });
  db.saveNow();
  console.log(`Seeded demo data in ${dir}\nLogin: demo@example.com / demo12345`);
  process.exit(0);
})();
