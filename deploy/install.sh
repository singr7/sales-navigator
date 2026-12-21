#!/usr/bin/env bash
# Panacea Bioedge · Sales Navigator — one-shot installer for Ubuntu / Amazon EC2.
# Run from the project folder:   sudo bash deploy/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1;34m▸ %s\033[0m\n' "$*"; }

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker"
  curl -fsSL https://get.docker.com | sh
fi
if ! docker compose version >/dev/null 2>&1; then
  say "Installing the Docker Compose plugin"
  apt-get update -y && apt-get install -y docker-compose-plugin
fi
systemctl enable --now docker >/dev/null 2>&1 || true
if [ -n "${SUDO_USER:-}" ]; then usermod -aG docker "$SUDO_USER" || true; fi

# 2. Public IP (EC2 metadata first, then a public echo service)
IP=""
TOKEN=$(curl -s -m 2 -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60" || true)
[ -n "$TOKEN" ] && IP=$(curl -s -m 2 -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4 || true)
[ -z "$IP" ] && IP=$(curl -s -m 5 https://api.ipify.org || true)

# 3. .env
if [ ! -f .env ]; then
  cp .env.example .env
  DEF_DOMAIN=""
  [ -n "$IP" ] && DEF_DOMAIN="$(echo "$IP" | tr . -).sslip.io"
  read -rp "Domain for HTTPS [${DEF_DOMAIN:-required}]: " DOMAIN
  DOMAIN=${DOMAIN:-$DEF_DOMAIN}
  [ -z "$DOMAIN" ] && { echo "A domain is required."; exit 1; }
  read -rp "Email for certificate notices (optional): " ACME_EMAIL
  read -rp "Timezone [Asia/Kolkata]: " TZV
  TZV=${TZV:-Asia/Kolkata}
  sed -i "s|^DOMAIN=.*|DOMAIN=${DOMAIN}|; s|^ACME_EMAIL=.*|ACME_EMAIL=${ACME_EMAIL}|; s|^TZ=.*|TZ=${TZV}|" .env
  chmod 600 .env
fi
DOMAIN=$(grep -E '^DOMAIN=' .env | cut -d= -f2-)

# 4. Firewall
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  say "Opening ports 80 and 443 in ufw"
  ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
fi

# 5. Launch
say "Building and starting (first run takes a minute or two)"
docker compose up -d --build

say "Waiting for the HTTPS certificate"
for i in $(seq 1 40); do
  if curl -fsS -m 5 "https://${DOMAIN}/api/auth/state" >/dev/null 2>&1; then
    printf '\n\033[1;32m✓ Sales Navigator is live: https://%s\033[0m\n' "$DOMAIN"
    echo "  Open it and create the first (admin) account."
    exit 0
  fi
  sleep 3
done
echo
echo "Not reachable over HTTPS yet. Check that:"
echo "  • ports 80 and 443 are open (EC2: security group inbound rules)"
echo "  • ${DOMAIN} resolves to ${IP:-the public IP of this server}"
echo "  • logs: docker compose logs caddy"
