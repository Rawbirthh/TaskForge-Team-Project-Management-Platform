# Deploying TaskForge on AWS Free Tier (EC2 + RDS + Docker)

This is the recommended path for a portfolio project on the AWS Free Tier. It matches the setup
already used for the Laravel/Inertia project: **one EC2 instance, RDS, DuckDNS, and SES**.

## Why this instead of ECS Fargate / App Runner

| Option | Free-tier fit | Verdict |
|---|---|---|
| **EC2 + Docker Compose + RDS** (this guide) | t3.micro 750 h/mo + RDS micro 20 GB + EBS; Redis runs as a container | **Best for this project.** You already know EC2/RDS/SES. No ALB or ElastiCache charges. |
| ECS Fargate + ALB + ElastiCache | Fargate/ElastiCache are not meaningfully free-tier | More ops concepts to learn for a portfolio, real monthly cost. Keep as a future upgrade. |
| App Runner / Elastic Beanstalk | Partial; worker still needs a second service | Middle ground, less control over HTTPS/DuckDNS. |
| Single EC2, no RDS (DB container) | Cheapest, but you own backups and upgrades | Fine for local prod-like testing; managed RDS is better on AWS. |

The Docker artifacts are vendor-neutral: the same images also work on ECS/App Runner if you later
move. Only `docker-compose.yml` and this runbook are EC2-specific.

## Architecture

```
DuckDNS hostname (your-app.duckdns.org)
        |
        v  (A record -> Elastic IP)
EC2 t3.micro  [security group: 22 (you), 80, 443]
  +-- web container (Caddy): TLS termination, static SPA, /api + /socket.io proxy
  +-- api container (Express + Socket.IO) :4000
  +-- worker container (BullMQ)
  +-- redis container (internal only)
  +-- migrate one-shot container (Prisma migrate deploy)
        |
        +--> RDS MariaDB (private subnet/SG, port 3306 from EC2 SG only)
        +--> SES SMTP (email)
```

- **Stateless app containers.** All persistent app data lives in RDS; attachments and exports live
  in two named Docker volumes on the instance (single-instance only — see Limitations).
- **Build once, configure only.** Images are built by GitHub Actions and pushed to GHCR. On EC2 you
  only edit `.env` and run two Docker commands. No source checkout or toolchain is needed on the host.

## One-time AWS setup

### 1. RDS MariaDB (free tier)

- Create database `taskforge` (MariaDB, e.g. db.t3.micro, 20 GB — confirm current free-tier
  eligibility in your account).
- Put it in a private subnet group; security group inbound **3306 only from the EC2 security group**.
- Create the app user and database using the SQL in
  [`GETTING_STARTED.md`](GETTING_STARTED.md#2-create-the-databases-and-user) (you only need the
  `taskforge` database/user; `taskforge_test`/`taskforge_shadow` are local-only).
- Note the endpoint, port, username and password for `DATABASE_URL`.

### 2. EC2 instance

- Launch **Ubuntu 24.04** or **Amazon Linux 2023**, t3.micro, ~30 GB EBS (free-tier allowance).
- Security group inbound: **SSH 22 from your IP only**, **80** and **443** from `0.0.0.0/0`
  (needed for Caddy/Let's Encrypt HTTP-01 challenge); outbound: all.
- Allocate an **Elastic IP** and associate it. This keeps the DuckDNS record stable across reboots.
- Install Docker Engine + Compose plugin (follow Docker's official install guide for your distro).
  Add your user to the `docker` group so you can run `docker compose` without `sudo`.

### 3. DuckDNS

- Create a subdomain (e.g. `your-app.duckdns.org`) and set its IP to the Elastic IP.
- If you ever drop the Elastic IP, run the DuckDNS updater cron on the instance instead.
- Confirm `dig +short your-app.duckdns.org` returns the Elastic IP before requesting HTTPS.

### 4. SES for email

- Verify a sending domain or email identity in SES in the **same region** as the EC2 instance.
- In the SES console, create an **SMTP user** and save the SMTP username/password.
- Use the regional SMTP endpoint, e.g. `email-smtp.ap-southeast-1.amazonaws.com:587`.
- Sandbox limitation: you can only send **to verified recipients**. Request production access when
  you want real users to receive invites/notifications.
- Set `SMTP_FROM` to an identity verified in SES.

### 5. GHCR images

- The workflow in `.github/workflows/docker-images.yml` builds and pushes four images on every push
  to `main` (and on `v*` tags):
  - `ghcr.io/<owner>/taskforge-api`
  - `ghcr.io/<owner>/taskforge-worker`
  - `ghcr.io/<owner>/taskforge-web`
  - `ghcr.io/<owner>/taskforge-migrate`
- If the repository/packages are **public**, EC2 can pull without credentials. If private, create a
  GitHub PAT with `read:packages` and run `docker login ghcr.io` once on the instance.
- On first run, edit `docker-compose.yml` image names to your GHCR owner, or set the env overrides
  (`API_IMAGE`, `WORKER_IMAGE`, `WEB_IMAGE`, `MIGRATE_IMAGE`) in `.env`.

## Deploy = configuration only

On the EC2 instance (one time):

```bash
sudo mkdir -p /opt/taskforge && sudo chown $USER /opt/taskforge
cd /opt/taskforge
# Copy only these files from the repo — no source code or toolchain needed:
#   docker-compose.yml, deploy/Caddyfile, deploy/.env.example
cp deploy/.env.example .env
chmod 600 .env
```

Edit `.env` with the values from the steps above, then deploy:

```bash
docker compose pull
docker compose up -d
```

That's the whole AWS-side deployment. `migrate` runs first and exits; `api`, `worker`, `redis` and
`web` then start. Caddy automatically obtains/renews the Let's Encrypt certificate for `DOMAIN`.

Redeploy after a new image is pushed:

```bash
cd /opt/taskforge
docker compose pull
docker compose up -d
```

## Environment reference (the only thing you configure)

Full annotated list: [`deploy/.env.example`](../deploy/.env.example) (mirrors
`apps/api/.env.example`). Key values:

| Variable | Where it comes from |
|---|---|
| `DOMAIN` | DuckDNS hostname (use `http://localhost` for a local plain-HTTP test) |
| `DATABASE_URL` | RDS endpoint + user/password; must be a `mysql://` URL with a database name |
| `CORS_ORIGINS` | `https://your-app.duckdns.org` — exact browser origin, never `*` |
| `APP_PUBLIC_URL` | same HTTPS URL; used in emails/links |
| `JWT_ACCESS_SECRET` | `openssl rand -base64 48` |
| `TRUST_PROXY=true` | required so Express honors HTTPS behind Caddy and issues `Secure` cookies |
| `MAIL_PROVIDER=smtp` + `SMTP_*` | SES SMTP credentials and regional endpoint |
| `REDIS_URL` | `redis://redis:6379` (compose overrides it; keep the example value) |
| `STORAGE_LOCAL_ROOT`, `WORKSPACE_EXPORT_LOCAL_ROOT` | `/data/...` volumes (compose overrides them) |

`NODE_ENV=production` makes refresh cookies `Secure` and `SameSite=Strict`, so **HTTPS is mandatory**
in production — do not expose the API over plain HTTP.

## Operations

```bash
# Status / logs
docker compose ps
docker compose logs -f api worker web redis

# Re-run migrations explicitly (normally automatic on up)
docker compose run --rm migrate

# Restart one service after changing .env
docker compose up -d --force-recreate api worker web

# Backups
#   RDS: enable automated snapshots (free tier includes backup storage allowance).
#   Volumes: snapshot the EBS volume, or docker run --rm -v <volume>:/data ... tar backups.
```

Upgrade path: point DuckDNS at the new IP if the instance is replaced; Caddy certs are in the
`caddy-data` volume — back it up with the EBS snapshot to avoid re-issuing certificates.

## Smoke checklist

- [ ] `https://your-app.duckdns.org` loads and has a valid Let's Encrypt certificate
- [ ] `https://your-app.duckdns.org/api/v1/health` returns `status: ok`
- [ ] `https://your-app.duckdns.org/api/v1/health/ready` returns `ready` (DB reachable, migrations applied)
- [ ] Register/login/refresh/logout works (cookie is `Secure`, no CORS errors)
- [ ] Create workspace/project; board/list/calendar load; task move persists
- [ ] Socket.IO connects and an authenticated update arrives
- [ ] An SES email is delivered to a verified recipient
- [ ] Worker processes a job (e.g. export or reminder) — check `docker compose logs worker`
- [ ] No secrets in logs; errors include a request ID

## Limitations / honest caveats

- **Local storage is single-instance.** Attachments/exports live in Docker volumes on this one EC2.
  `STORAGE_PROVIDER=s3` is not implemented yet, so do not run multiple API replicas against separate
  volumes. Snapshot the EBS volume.
- **No Redis adapter** for Socket.IO: realtime is safe with one API instance. Scaling out needs the
  adapter and a shared store.
- **SES sandbox** restricts recipients until production access is granted.
- **Free tier is time-limited** (typically 12 months for many services); verify your account's
  current entitlements. No paid SLA is implied.
- MariaDB versions on RDS may differ from the local MariaDB 10.4 — run the migration/status checks in
  the smoke list against the real RDS instance before relying on it.

## Local build / verification before pushing images

```bash
docker build --target api .
docker build --target worker .
docker build --target migrate .
docker build --target web .
docker compose config          # validate compose file + .env interpolation
# Local plain-HTTP smoke (no DB needed to check static serving):
#   DOMAIN=http://localhost docker compose up -d web
#   curl -I http://localhost/
```

See also: [`deployment.md`](deployment.md) (provider-agnostic runbook) and
[`GETTING_STARTED.md`](GETTING_STARTED.md) (local development).
