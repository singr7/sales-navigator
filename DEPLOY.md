# Panacea Bioedge · Sales Navigator — run & deploy

## 1. Run it (2 minutes)

```bash
npm install
cp .env.example .env      # set TZ at minimum
npm start                 # → http://localhost:4300
```

The first visit shows **Set up your workspace**: create your account (you become the admin) and set the admin email that gets added to every demo invite.

Requires Node 20+. There is no build step, and the database is a single SQLite file at `data/sales.db`.

**Test drive with sample data** (kept separate from your real data):

```bash
DATA_DIR=./demo-data node scripts/seed-demo.js
DATA_DIR=./demo-data PORT=4301 npm start   # login: demo@example.com / demo12345
```

## 2. Deploy on Ubuntu or AWS EC2 (Docker Compose, HTTPS included)

The stack has two containers: the app, and **Caddy**, which gets and renews a free Let's Encrypt certificate automatically. Phones only allow **location (check-in) and the microphone** on HTTPS pages, so HTTPS is required.

**Before you start**
- **EC2:** Ubuntu 22.04/24.04, t3.small or larger. In the security group, allow inbound **80** and **443** from anywhere (and 22 for SSH). Attach an **Elastic IP** so the address doesn't change.
- **Domain:** point an A record (e.g. `sales.panaceabioedge.com`) at the server IP. No domain yet? Use `<ip-with-dashes>.sslip.io` (e.g. `13-232-10-45.sslip.io`). It resolves to your IP automatically and still gets a real certificate.

**One command** (installs Docker if needed, asks for the domain, opens the firewall, starts everything):

```bash
scp -r MySalesApp ubuntu@SERVER:~/      # or git clone
ssh ubuntu@SERVER
cd MySalesApp && sudo bash deploy/install.sh
```

**Or manually:**

```bash
cp .env.example .env        # set DOMAIN, ACME_EMAIL, TZ
docker compose up -d --build
```

Open `https://YOUR-DOMAIN` and create the admin account.

**Day-to-day**

| Task | Command |
|---|---|
| Logs | `docker compose logs -f app` (or `caddy`) |
| Update after code changes | `docker compose up -d --build` |
| Backup to the host | `docker compose cp app:/data ./backup-$(date +%F)` |
| Reset a password | `docker compose stop app && docker compose run --rm app node scripts/reset-password.js you@x.com 'newpass123' && docker compose start app` |

Data (database, receipts, voice notes, daily backups) lives in the `app-data` Docker volume, and certificates live in `caddy-data`. Both survive restarts and rebuilds. `docker compose down -v` **deletes them**, so don't use `-v` unless you mean it.

### Without Docker (e.g. on your Mac)
Run `npm start` behind Caddy (`caddy reverse-proxy --from sales.yourdomain.com --to localhost:4300`), or use a Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:4300`). To keep it running, use `deploy/com.panaceabioedge.salesnavigator.plist` on macOS or `deploy/sales-navigator.service` on Linux.

## 3. Install on the phone (PWA)

Open the HTTPS URL, then:
- **iPhone:** Safari → Share → *Add to Home Screen*
- **Android:** Chrome → *Install app*

The app opens full-screen, and **Check-in** is the big centre button.

## 4. Demo invites, Teams and recordings

The admin email and the product-team emails (set in Settings) are added to every demo by default, so Teams recordings stay accessible. Invites go out through one of three channels:

| Setup | What happens when you press *Send invite* |
|---|---|
| Nothing configured | You get a calendar file (.ics) to download, plus a pre-filled email. |
| `SMTP_*` in `.env` | The invite is emailed with a calendar attachment that recipients can accept. |
| `MS_*` in `.env` | A Teams meeting is created in the organizer's calendar, and Teams sends the invites. |

**Teams setup:**
1. In the Entra admin centre, go to *App registrations*, choose *New*, and add the **Application** permission `Calendars.ReadWrite` under Microsoft Graph.
2. Grant admin consent, then create a client secret.
3. Fill `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` and `MS_ORGANIZER` (the mailbox that owns the meetings) in `.env`.

Recordings stay in Teams. The app tracks two things: that a meeting happened, and whether its recording is available and shared with the admin. After each demo you're asked about both.

## 5. Users

Go to **Settings → Users → Add user**:
- **Sales execs** see only their own data.
- **Admins** see everyone and can switch views with the person picker in the top bar.

## 6. Backups & maintenance

- **Automatic backups:** a daily copy is saved to `data/backups/`, and the last 14 days are kept.
- **Manual export:** *Settings → Your data*, as CSV per area or a full `.db` backup.
- **To restore:** stop the app, copy a backup over `data/sales.db`, then start it again.
- **Forgot your password?** Stop the app, run `node scripts/reset-password.js you@x.com 'newpass123'`, then start it again.
- **Stop the app before** running any script against the live `data/` folder. The app holds the database in memory, so if it's running when a script writes to the file, the app will overwrite the script's changes.
- **Receipts and voice notes** are stored in `data/uploads/`.
