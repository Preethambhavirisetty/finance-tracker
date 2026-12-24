# Finance Tracker

![React](https://img.shields.io/badge/React-18-20232A?logo=react&logoColor=61DAFB)
![Flask](https://img.shields.io/badge/Flask-3.0-000000?logo=flask&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Plaid](https://img.shields.io/badge/Plaid-optional-111111)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

A multi-user personal finance tracker. Each user can keep several finance profiles, and each profile has its own accounts, income and expense transactions, categories, tags, monthly budgets and receipt attachments. Bank accounts can optionally be linked through Plaid to import transactions and balances. The stack is a React single-page app, a Flask JSON API and SQLite (local development) or PostgreSQL (Docker and production).

## Table of contents

- [Features](#features)
- [Architecture and system design](#architecture-and-system-design)
- [Tech stack](#tech-stack)
- [Repository structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [API reference](#api-reference)
- [Data model](#data-model)
- [Testing, linting and quality checks](#testing-linting-and-quality-checks)
- [Common operations and troubleshooting](#common-operations-and-troubleshooting)
- [Deployment notes](#deployment-notes)
- [Security considerations and known limitations](#security-considerations-and-known-limitations)
- [Contributing and Git workflow](#contributing-and-git-workflow)
- [License](#license)

## Features

All features below are implemented in the current code.

- **Accounts and sessions.** Register and log in with a username and password. Passwords are hashed with Werkzeug `pbkdf2:sha256`. Authentication uses a signed, HttpOnly session cookie. Login and registration are rate limited per client.
- **Multiple profiles.** A user can create, rename and delete finance profiles and switch between them. Every profile owns its own data.
- **Transactions.** Create and delete income and expense transactions with amount, category, date, description, account and tags. Attach up to 5 receipt or statement files (images, PDF, DOC, DOCX, max 3 MB each) per transaction.
- **Accounts.** Track cash, bank, checking, savings, credit card, investment, loan and other accounts with balances and currency. Manual accounts update their balance when transactions are added, edited or deleted; credit cards increase the balance owed on expenses. Credit cards support a credit limit.
- **Categories and tags.** Per-profile income and expense categories with icon and color, and colored tags that can be attached to transactions.
- **Budgets.** Monthly budgets, either per category or for all expenses, with an alert threshold (default 80%). Each budget reports spent, remaining, percentage used, and warning or exceeded flags.
- **Dashboard.** "Financial overview" with stats, an accounts deck, revenue flow and expense breakdown charts, and recent transactions with merchant icons.
- **Transactions page.** Search across description and category, and filter by account, type, category and period (month, week, custom range or all dates). Filtering happens in the browser.
- **Plaid bank linking (optional).** Connect a bank through Plaid Link, import accounts and transactions with Plaid's `/transactions/sync`, map Plaid categories to local categories, refresh balances on sync, and disconnect a bank. Requires Plaid credentials.
- **Operations.** Docker Compose stack (nginx frontend, Gunicorn backend, PostgreSQL 15, optional backup service), `make` shortcuts for builds, logs, backups and restores, GitHub Actions workflows, a Render blueprint and EC2 deployment scripts.

## Architecture and system design

```mermaid
flowchart LR
    Browser["Browser<br/>React 18 SPA"]

    subgraph FE["Frontend container (nginx:alpine, port 80)"]
        Nginx["nginx<br/>static build + SPA fallback"]
    end

    subgraph BE["Backend container (python:3.11-slim, port 5001)"]
        Gunicorn["Gunicorn<br/>app:app"]
        Flask["Flask app factory<br/>CORS, security headers, error handlers"]
        Auth["auth.py<br/>session checks, ownership checks,<br/>validation, rate limiting"]
        Routes["routes/*<br/>auth, profiles, transactions, categories,<br/>tags, accounts, budgets, documents, plaid, health"]
        ORM["Flask-SQLAlchemy models<br/>core/models.py"]
        PlaidSvc["plaid_service.py"]
    end

    DB[("PostgreSQL 15<br/>(or SQLite in local dev)")]
    Plaid["Plaid API"]
    PlaidCDN["Plaid Link JS<br/>cdn.plaid.com"]

    Browser -- "loads UI" --> Nginx
    Browser -. "loads Plaid Link" .-> PlaidCDN
    Browser -- "JSON over HTTPS/HTTP<br/>fetch with credentials: include" --> Gunicorn
    Gunicorn --> Flask --> Routes
    Routes --> Auth
    Routes --> ORM --> DB
    Routes -- "link, exchange, sync" --> PlaidSvc --> Plaid
```

**Request flow.** The browser loads the static React bundle from nginx (Docker) or the CRA dev server (local). The React app calls the API directly at the URL baked in at build time (`REACT_APP_API_URL`, default `http://localhost:5001/api`) and always sends the session cookie (`credentials: 'include'`). nginx does not proxy `/api`, so the API must be reachable from the browser and CORS must allow the frontend origin.

**Backend layout.** `backend/app.py` uses an application factory: it loads `Config`, configures CORS, initializes the database, registers a single `/api` blueprint that nests one blueprint per resource (`backend/routes/`), and registers JSON 404/500 handlers. `backend/auth.py` holds the decorators and validators. `backend/plaid_service.py` wraps the Plaid SDK.

**Authentication and session model.**
- `POST /api/login` and `POST /api/register` store `user_id`, `created_at` and `last_activity` in the Flask session, which is a signed cookie (`HttpOnly`, `SameSite=Lax`, `Secure` controlled by `SESSION_COOKIE_SECURE`).
- `require_auth` rejects requests without a session (401) and clears sessions idle for more than 30 minutes (401, "Session expired"). Each authenticated request refreshes `last_activity`.
- Ownership is enforced per request: profile-scoped routes look up the profile with `user_id == current user`, and transaction- or document-scoped routes join through `profiles`. A resource owned by someone else returns 404 (or 403 for accounts, categories, tags and budgets).
- The frontend keeps auth state in `AuthContext`, checks `GET /api/check-auth` on load, and resets auth state when any API call returns 401.

**Persistence.** SQLAlchemy models in `backend/core/models.py`. On startup the app runs `db.create_all()` and then a list of idempotent `ALTER TABLE ... ADD COLUMN` statements for columns added after the initial schema (Plaid and merchant fields, credit limits). Flask-Migrate is initialized but no migration directory is committed. Receipt files are stored as base64 data URIs in the `transaction_documents` table.

**Plaid flow.** The frontend loads Plaid Link from `cdn.plaid.com`, asks the backend for a link token, and sends the resulting `public_token` back. The backend exchanges it for an access token, stores it encrypted with Fernet (`ENCRYPTION_KEY`), creates or updates local accounts, and imports transactions. Later syncs use the stored cursor and apply added, modified and removed transactions.

**Design decisions and trade-offs.**
- *Cookie sessions instead of tokens.* Simple and keeps credentials out of JavaScript storage, but the frontend and API must be same-site (or served over HTTPS with appropriate cookie settings) and there is no CSRF token.
- *Schema creation at startup instead of migrations.* Easy to run anywhere, but schema changes are not versioned and `ALTER TABLE` failures are silently ignored.
- *Denormalized category name on transactions.* `transactions.category` stores the category name alongside `category_id`, and budgets compute spending by matching the name. This keeps older data working but renaming a category does not update existing transactions.
- *Files in the database.* Receipts need no object storage or volume, at the cost of larger database rows and backups.
- *Money as `FLOAT`.* Simple, but floating point is not exact for currency.

## Tech stack

| Layer | Technology | Version (from manifests) | Role |
|---|---|---|---|
| Frontend | React / React DOM | ^18.2.0 | UI |
| Frontend | react-router-dom | ^6.20.0 | Client-side routing |
| Frontend | react-scripts (Create React App) | 5.0.1 | Dev server, build, ESLint (react-app) |
| Frontend | Tailwind CSS / PostCSS / Autoprefixer | ^3.4.18 / ^8.5.6 / ^10.4.21 | Styling (plus `studio.css`, `dashboard.css`) |
| Frontend | lucide-react | ^0.294.0 | Icons |
| Frontend runtime | Node.js image | node:18-alpine (Docker build) | Builds the static bundle |
| Web server | nginx image | nginx:alpine | Serves the build, SPA fallback, `/health` |
| Backend | Flask | 3.0.0 | JSON API |
| Backend | Flask-SQLAlchemy / SQLAlchemy | 3.1.1 / 2.0.45 | ORM |
| Backend | Flask-Migrate | 4.0.7 | Migration support (no migrations committed) |
| Backend | Flask-Cors | 4.0.0 | CORS with credentials |
| Backend | Werkzeug | 3.0.1 | Password hashing, filename sanitizing |
| Backend | gunicorn | 21.2.0 | Production WSGI server |
| Backend | psycopg2-binary | 2.9.9 | PostgreSQL driver |
| Backend | plaid-python | 29.0.0 | Plaid API client |
| Backend | cryptography | >=41.0.0 | Fernet encryption of Plaid tokens |
| Backend | python-dotenv | 1.2.1 | Loads `.env` files |
| Backend runtime | Python image | python:3.11-slim (Dockerfile) | Runs the API |
| Database | PostgreSQL image | postgres:15-alpine | Docker database |
| Database | SQLite | bundled with Python | Default for local development |

## Repository structure

```
.
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                  # Installs deps, flake8 critical checks, frontend build
│   │   └── docker-build.yml        # Builds images, smoke-tests containers and Compose stack
│   └── PULL_REQUEST_TEMPLATE.md
├── automation/
│   ├── deploy-ec2.sh               # EC2 deploy: .env setup, swap, sequential builds, health checks
│   ├── deploy-low-memory.sh        # EC2 deploy for < 1 GB RAM instances
│   ├── fix-database.sh             # Destructive: drops the Docker DB volume and restarts
│   ├── start-backend.sh            # Local backend: venv, install, python app.py
│   └── start-frontend.sh           # Local frontend: npm install, npm start
├── backend/
│   ├── core/
│   │   ├── config.py               # Environment loading and Flask configuration
│   │   ├── database.py             # SQLAlchemy and Flask-Migrate setup
│   │   └── models.py               # ORM models
│   ├── routes/
│   │   ├── __init__.py             # /api blueprint that registers all route modules
│   │   ├── auth.py                 # register, login, logout, check-auth
│   │   ├── profiles.py             # finance profiles
│   │   ├── transactions.py         # transactions
│   │   ├── categories.py           # categories
│   │   ├── tags.py                 # tags
│   │   ├── accounts.py             # accounts
│   │   ├── budgets.py              # budgets
│   │   ├── documents.py            # receipt uploads
│   │   ├── plaid.py                # Plaid link, exchange, sync, disconnect
│   │   └── health.py               # /api/health, /api/docs
│   ├── utils/errors.py             # JSON error handlers
│   ├── app.py                      # App factory, startup schema creation, dev entry point
│   ├── auth.py                     # Auth decorators, validators, rate limiter
│   ├── plaid_service.py            # Plaid client and category/account mapping
│   ├── migrate_cascade.py          # One-off PostgreSQL FK fix for older databases
│   ├── requirements.txt
│   ├── Dockerfile
│   ├── docker-entrypoint.sh        # Starts Gunicorn with env-based settings
│   ├── Procfile                    # gunicorn for Heroku-style platforms
│   └── .env.example
├── frontend/
│   ├── public/                     # index.html and merchant logos
│   ├── src/
│   │   ├── components/
│   │   │   ├── auth/               # Login / register form
│   │   │   ├── common/             # Modal, document viewer
│   │   │   ├── dashboard/          # Overview, stats, accounts deck, insights, transaction form/detail
│   │   │   ├── landing/            # Public landing page
│   │   │   ├── layout/             # ProtectedRoute, Workspace (nav, profile menu)
│   │   │   ├── profile/            # Profile selection
│   │   │   ├── settings/           # Accounts (+ Plaid), categories, tags, budgets
│   │   │   └── transactions/       # All transactions, period filter
│   │   ├── context/AuthContext.js  # Auth state
│   │   ├── utils/                  # api.js (fetch client), validation.js
│   │   ├── App.js                  # Routes
│   │   └── index.js                # React entry point
│   ├── Dockerfile                  # Multi-stage: Node build -> nginx
│   ├── nginx.conf
│   ├── package.json
│   └── .env.example
├── docker-compose.yml              # db, backend, frontend, optional backup service
├── docker-compose.prod.yml         # Production override (no public DB port, resource limits, log rotation)
├── Makefile                        # Docker, backup and deploy shortcuts
├── render.yaml                     # Render blueprint (backend + PostgreSQL)
├── env.example                     # Root .env template for Docker Compose
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

## Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Python | 3.11 recommended (matches the Docker image). The CI matrix covers 3.9, 3.10 and 3.11. Python 3.13 fails to install `psycopg2-binary==2.9.9` because it has no 3.13 wheel and falls back to building from source. | Local backend |
| Node.js and npm | Node 18 (Docker build) or newer; verified locally with Node 24 | Local frontend |
| Docker Engine with Compose v2 (`docker compose`) | Recent release | Docker workflow |
| PostgreSQL | 15 in Docker; only needed locally if you don't want SQLite | Optional |
| Plaid developer account | Sandbox credentials | Optional bank linking |

## Quick start

### Option A: Docker Compose

```bash
git clone https://github.com/Preethambhavirisetty/finance-tracker.git
cd finance-tracker

cp env.example .env
# Edit .env: set POSTGRES_PASSWORD and SECRET_KEY (and Plaid keys if you use Plaid).
python3 -c "import secrets; print(secrets.token_hex(32))"   # value for SECRET_KEY

docker compose build
docker compose up -d
docker compose ps
```

Or with the Makefile: `make install` (creates `.env`), then `make build && make up`.

| Service | URL |
|---|---|
| Frontend | http://localhost |
| Backend API | http://localhost:5001 |
| API health | http://localhost:5001/api/health |
| Frontend health | http://localhost/health |
| PostgreSQL | localhost:5432 (published on the host by default) |

Register an account in the UI, create a profile, and start adding accounts and transactions. Tables are created automatically when the backend starts.

```bash
docker compose logs -f backend     # follow backend logs (or: make logs)
docker compose down                # stop and remove containers; database volume is kept
docker compose down -v             # stop and DELETE the database volume
```

The `backup` service is defined in `docker-compose.yml` and starts with `up`. Use `make backup` for an on-demand dump (see [Common operations](#common-operations-and-troubleshooting)).

### Option B: local development

**Backend** (terminal 1):

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env               # SQLite by default
python app.py                      # http://localhost:5001
```

The SQLite file is created at `backend/instance/finance_tracker.db`. There is no separate migration or seed step.

**Frontend** (terminal 2):

```bash
cd frontend
npm ci                             # or: npm install
cp .env.example .env               # REACT_APP_API_URL=http://localhost:5001/api
npm start                          # http://localhost:3000
```

Open http://localhost:3000. The default `CORS_ORIGINS` already includes `http://localhost:3000`. Stop either server with `Ctrl+C`.

The helper scripts `./automation/start-backend.sh` and `./automation/start-frontend.sh` do the same install-and-start steps.

### Production build and start

Frontend static build:

```bash
cd frontend
npm ci
REACT_APP_API_URL=https://api.example.com/api npm run build   # output in frontend/build
```

Backend with Gunicorn (from `backend/`, as in `backend/Procfile`):

```bash
cd backend
gunicorn app:app --bind 0.0.0.0:$PORT
```

The backend Docker image runs `backend/docker-entrypoint.sh`, which starts Gunicorn with `GUNICORN_BIND` (default `0.0.0.0:5001`), `GUNICORN_WORKERS` (default 4) and `GUNICORN_TIMEOUT` (default 120).

## Environment variables

Three templates exist: [`env.example`](env.example) for the root `.env` used by Docker Compose, [`backend/.env.example`](backend/.env.example) for local backend runs, and [`frontend/.env.example`](frontend/.env.example) for local frontend runs. The backend loads `backend/.env`, then `backend/dev.env` (or `backend/prod.env` when `FLASK_ENV=production`), without overriding variables already set in the environment.

| Variable | Read by | Required | Default | Description |
|---|---|---|---|---|
| `SECRET_KEY` | backend `core/config.py` | Yes in production | built-in development value | Signs session cookies. With `FLASK_ENV=production` the app refuses to start if this is unset. |
| `FLASK_ENV` | backend | No | `development` | `production` turns off debug mode and enables the HSTS header. |
| `DATABASE_URL` | backend | No | `sqlite:///finance_tracker.db` | SQLAlchemy URL. `postgres://` is rewritten to `postgresql://` for Render. Docker Compose builds it from the `POSTGRES_*` values. |
| `PORT` | backend, Dockerfile health check | No | `5001` | Port for `python app.py`. Render sets it automatically. |
| `BACKEND_PORT` | Docker Compose | No | `5001` | Host and container port for the backend in Compose. |
| `CORS_ORIGINS` | backend | No | `http://localhost:3000,http://localhost` | Comma-separated allowed browser origins (credentials enabled). |
| `SESSION_COOKIE_SECURE` | backend | No | `false` | Send the session cookie only over HTTPS. |
| `SESSION_LIFETIME_DAYS` | backend | No | `7` | Permanent session cookie lifetime. |
| `DB_POOL_PRE_PING` | backend | No | `true` | Check pooled connections before use. |
| `DB_POOL_RECYCLE` | backend | No | `300` | Recycle pooled connections after N seconds. |
| `LOG_LEVEL` | backend | No | `INFO` | Python logging level. |
| `PLAID_CLIENT_ID` | backend `plaid_service.py` | Only for Plaid | empty | Plaid client ID. |
| `PLAID_SECRET` | backend `plaid_service.py` | Only for Plaid | empty | Plaid secret for the chosen environment. |
| `PLAID_ENV` | backend `plaid_service.py` | No | `sandbox` | `production` uses Plaid Production; any other value uses Plaid Sandbox. |
| `PLAID_WEBHOOK_URL` | backend `plaid_service.py` | No | unset | Webhook URL attached to new link tokens. No webhook receiver route exists in this repo. |
| `ENCRYPTION_KEY` | backend `routes/plaid.py` | Only for Plaid | empty | Fernet key for encrypting Plaid access tokens. |
| `GUNICORN_BIND` | `docker-entrypoint.sh` | No | `0.0.0.0:5001` | Gunicorn bind address in Docker. |
| `GUNICORN_WORKERS` | `docker-entrypoint.sh` | No | `4` | Gunicorn worker processes. |
| `GUNICORN_TIMEOUT` | `docker-entrypoint.sh` | No | `120` | Gunicorn worker timeout in seconds. |
| `POSTGRES_DB` | Compose `db` | No | `finance_tracker` | Database name. |
| `POSTGRES_USER` | Compose `db` | No | `financeuser` | Database user. |
| `POSTGRES_PASSWORD` | Compose `db` | Yes (production) | `changeme` | Database password. `docker-compose.prod.yml` requires it to be set. |
| `POSTGRES_PORT` | Compose `db` | No | `5432` | Host port for PostgreSQL. |
| `FRONTEND_PORT` | Compose `frontend` | No | `80` | Host port for the nginx frontend. |
| `REACT_APP_API_URL` | frontend (build time) | No | `http://localhost:5001/api` | API base URL baked into the bundle. |
| `BACKUP_KEEP_DAYS` | Compose `backup` | No | `7` (`30` in prod override) | Retention for automatic backups. |

Generate keys:

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"                                   # SECRET_KEY
python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"   # ENCRYPTION_KEY
```

## API reference

Base path: `/api`. All request and response bodies are JSON. **Auth** means a valid session cookie is required; send cookies from scripts with `curl -b cookies.txt -c cookies.txt`. Errors have the shape `{"error": "message"}`.

| Method | Path | Auth | Request | Success response |
|---|---|---|---|---|
| GET | `/` | No | none | API name, status, version, links |
| GET | `/api/health` | No | none | `{status, database, version}` |
| GET | `/api/docs` | No | none | Partial endpoint listing |
| POST | `/api/register` | No | `{username, email, password}` | 201 `{message, user}`, sets session |
| POST | `/api/login` | No | `{username, password}` | 200 `{message, user}`, sets session |
| POST | `/api/logout` | Yes | none | 200 `{message}` |
| GET | `/api/check-auth` | No | none | 200 `{authenticated, user?}` |
| GET | `/api/profiles` | Yes | none | Array of profiles |
| POST | `/api/profiles` | Yes | `{name}` | 201 profile |
| PUT | `/api/profiles/<profile_id>` | Yes | `{name}` | Profile |
| DELETE | `/api/profiles/<profile_id>` | Yes | none | `{message}` |
| GET | `/api/profiles/<profile_id>/transactions` | Yes | Query: `start_date`, `end_date` (`YYYY-MM-DD`, optional) | Array of transactions, newest first |
| POST | `/api/profiles/<profile_id>/transactions` | Yes | `{type, amount, category, date, description?, category_id?, account_id?, tag_ids?}` | 201 transaction |
| GET | `/api/transactions/<transaction_id>` | Yes | none | Transaction |
| PUT | `/api/transactions/<transaction_id>` | Yes | Any of `type, amount, category, description, date, category_id, account_id` | Transaction |
| DELETE | `/api/transactions/<transaction_id>` | Yes | none | `{message}` |
| GET | `/api/profiles/<profile_id>/categories` | Yes | none | Array of categories |
| POST | `/api/profiles/<profile_id>/categories` | Yes | `{name, type, icon?, color?, is_default?}` | 201 category |
| PUT | `/api/categories/<category_id>` | Yes | Any of `name, icon, color` | Category |
| DELETE | `/api/categories/<category_id>` | Yes | none | `{message}` |
| GET | `/api/profiles/<profile_id>/tags` | Yes | none | Array of tags |
| POST | `/api/profiles/<profile_id>/tags` | Yes | `{name, color?}` | 201 tag |
| DELETE | `/api/tags/<tag_id>` | Yes | none | `{message}` |
| GET | `/api/profiles/<profile_id>/accounts` | Yes | none | Array of accounts |
| POST | `/api/profiles/<profile_id>/accounts` | Yes | `{name, type?, balance?, currency?, icon?, color?, credit_limit?}` | 201 account |
| PUT | `/api/accounts/<account_id>` | Yes | Any of `name, balance, icon, color, is_active, credit_limit` | Account |
| DELETE | `/api/accounts/<account_id>` | Yes | none | `{message}` |
| GET | `/api/profiles/<profile_id>/budgets` | Yes | Query: `month`, `year` (default: current) | Array of budgets with `spent`, `remaining`, `percentage` |
| POST | `/api/profiles/<profile_id>/budgets` | Yes | `{amount, category_id?, month?, year?, period?, alert_threshold?}` | 201 budget |
| PUT | `/api/budgets/<budget_id>` | Yes | Any of `amount, alert_threshold` | Budget |
| DELETE | `/api/budgets/<budget_id>` | Yes | none | `{message}` |
| POST | `/api/transactions/<transaction_id>/documents` | Yes | `{file_data (base64 data URI), filename, file_type?}` | 201 document metadata |
| GET | `/api/documents/<document_id>/data` | Yes | none | `{id, filename, file_data, file_type, file_size}` |
| DELETE | `/api/documents/<document_id>` | Yes | none | `{message}` |
| POST | `/api/plaid/create-link-token` | Yes | none | `{link_token}` |
| POST | `/api/plaid/exchange-token` | Yes | `{profile_id, public_token, metadata?: {institution}}` | `{item, accounts_synced, transactions_added}` |
| GET | `/api/profiles/<profile_id>/plaid/items` | Yes | none | Array of active Plaid items |
| POST | `/api/plaid/items/<item_id>/sync` | Yes | none | `{transactions_added, item}` |
| DELETE | `/api/plaid/items/<item_id>` | Yes | none | `{message}` (unlinks local accounts, marks item inactive) |

Validation rules enforced by the backend:
- Username: 3 to 80 characters, letters, digits, `_` and `-`. Password: 8 to 128 characters with upper case, lower case and a digit.
- Transaction: `type` is `income` or `expense`; `amount` > 0 and <= 999999999; `category` required (max 100 chars); `date` required as `YYYY-MM-DD`; `description` max 500 chars.
- Account `type`: `cash`, `bank`, `credit_card`, `investment`, `savings`, `checking`, `loans`, `other`.
- Documents: allowed types are JPEG, PNG, GIF, WebP, PDF, DOC and DOCX; max 3 MB; max 5 per transaction.

Rate limits: login allows 5 attempts per 5 minutes per IP and username; registration allows 10 per hour per IP. Exceeding them returns 429.

Example:

```bash
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"username":"demo_user","password":"Password1"}' \
  http://localhost:5001/api/login

curl -b cookies.txt http://localhost:5001/api/profiles
```

## Data model

```mermaid
erDiagram
    users ||--o{ profiles : owns
    users ||--o{ plaid_items : links
    profiles ||--o{ plaid_items : links
    profiles ||--o{ transactions : has
    profiles ||--o{ categories : has
    profiles ||--o{ tags : has
    profiles ||--o{ accounts : has
    profiles ||--o{ budgets : has
    categories ||--o{ transactions : "category_id"
    accounts ||--o{ transactions : "account_id"
    plaid_items ||--o{ accounts : "plaid_item_id"
    transactions ||--o{ transaction_documents : has
    transactions }o--o{ tags : transaction_tags
    categories ||--o{ budgets : "category_id"
```

| Table | Key columns | Notes |
|---|---|---|
| `users` | `id`, `username` (unique), `email` (unique), `password_hash`, `created_at`, `last_login` | |
| `profiles` | `id`, `name`, `user_id` (FK, indexed), `created_at` | Only `transactions` is deleted with the profile by the ORM; see limitations. |
| `transactions` | `id`, `profile_id`, `category_id`, `account_id`, `type`, `amount` (float), `category` (name), `description`, `date`, `merchant_name`, `merchant_website`, `merchant_logo_url`, `plaid_transaction_id` (unique), `created_at` | Indexed on profile, category, account, type and date. |
| `transaction_tags` | `transaction_id`, `tag_id` | Many-to-many join table. |
| `transaction_documents` | `id`, `transaction_id` (FK, `ON DELETE CASCADE`), `filename`, `file_data` (base64 data URI), `file_type`, `file_size`, `uploaded_at` | |
| `categories` | `id`, `profile_id`, `name`, `type`, `icon`, `color`, `is_default`, `created_at` | |
| `tags` | `id`, `profile_id`, `name`, `color`, `created_at` | |
| `accounts` | `id`, `profile_id`, `name`, `type`, `balance`, `currency`, `icon`, `color`, `is_active`, `credit_limit`, `available_credit`, `plaid_account_id` (unique), `plaid_item_id`, `created_at` | Plaid-linked balances are snapshots from the bank. |
| `budgets` | `id`, `profile_id`, `category_id` (null = all expenses), `amount`, `period`, `month`, `year`, `alert_threshold`, `created_at` | `spent` is computed on read. |
| `plaid_items` | `id`, `user_id`, `profile_id`, `access_token_enc`, `item_id` (unique), `institution_id`, `institution_name`, `cursor`, `last_synced_at`, `is_active`, `created_at` | Access token stored Fernet-encrypted. |

The frontend keeps no persistent browser storage for app data; auth state lives in React state and the session cookie.

## Testing, linting and quality checks

There are no automated backend or frontend tests in the repository (`npm test` reports "No tests found"). The checks that exist:

```bash
# Backend: syntax check and flake8 critical errors (same as CI)
cd backend
python -m compileall -q .
pip install flake8
flake8 . --count --select=E9,F63,F7,F82 --show-source --statistics

# Frontend: production build (warnings are errors when CI=true) and lint via CRA
cd ../frontend
CI=true npm run build
```

Results on this revision, run locally with Python 3.11.18 and Node 24.24.0:
- `python -m compileall -q .` passed; flake8 critical checks reported 0 errors.
- `npm ci` and `CI=true npm run build` passed ("Compiled successfully").
- API smoke test against SQLite passed: health check, register, create profile, create account, create an expense (account balance updated from 100 to 87.5), create budget, unauthenticated request returned 401, unknown route returned 404. Plaid link token returned 503 without Plaid credentials, as expected.

GitHub Actions:
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pushes and pull requests to `main` and `develop`.
- [`.github/workflows/docker-build.yml`](.github/workflows/docker-build.yml) builds both images, smoke-tests the containers and the Compose stack.

Manual smoke-test checklist:
1. `curl http://localhost:5001/api/health` returns `"database": "connected"`.
2. Register, log out, log back in.
3. Create a profile and open its dashboard.
4. Add an account, add an income and an expense, and confirm the account balance changes.
5. Upload a receipt to a transaction and open it.
6. Create a category budget and confirm spent and remaining values.
7. Search and filter on the Transactions page.
8. If Plaid is configured, link a Sandbox bank and sync it.

## Common operations and troubleshooting

| Task | Command |
|---|---|
| Show all Make targets | `make help` |
| Service status | `make status` or `docker compose ps` |
| Follow logs | `make logs`, `make logs-backend`, `make logs-frontend`, `make logs-db` |
| Health of all services | `make health` |
| Database backup | `make backup` (writes `backups/manual_backup_<timestamp>.sql`) |
| Restore latest backup | `make restore` |
| PostgreSQL shell | `make shell-db` |
| Backend container shell | `make shell-backend` |
| Pull `main` and redeploy | `make update` |
| Remove containers and volumes (deletes data) | `make clean` |

**Troubleshooting**

- **`pip install` fails on `psycopg2-binary`.** You are probably on Python 3.13. Use Python 3.11, or install PostgreSQL development headers so it can build from source.
- **Login works but later requests return 401.** The session cookie is not being sent or stored. Check that the frontend origin is listed in `CORS_ORIGINS`, that the frontend and API are same-site, and that `SESSION_COOKIE_SECURE=true` is only used over HTTPS. Sessions also expire after 30 minutes of inactivity.
- **Browser console shows a CORS error.** Add the exact frontend origin (scheme, host and port) to `CORS_ORIGINS` and restart the backend.
- **Docker frontend calls `localhost:5001` from another machine.** `REACT_APP_API_URL` is baked in at build time. Set it in `.env` to an address the browser can reach, for example `http://<server-ip>:5001/api`, then rebuild: `docker compose build frontend && docker compose up -d frontend`.
- **Port already in use.** Change `FRONTEND_PORT`, `BACKEND_PORT` or `POSTGRES_PORT` in `.env`, or stop the process using 3000 or 5001.
- **Backend exits with "SECRET_KEY must be configured in production".** Set `SECRET_KEY` when `FLASK_ENV=production`.
- **Plaid returns 503.** `PLAID_CLIENT_ID` and `PLAID_SECRET` are missing, or `ENCRYPTION_KEY` is missing or invalid when linking.
- **Reset the local SQLite database.** Stop the backend and delete `backend/instance/finance_tracker.db`; it is recreated on start.
- **Backend cannot reach PostgreSQL right after `up`.** The backend waits for the database health check; check `docker compose logs db`.

## Deployment notes

**Docker on a server (for example EC2).**
```bash
cp env.example .env
# Set SECRET_KEY, POSTGRES_PASSWORD, CORS_ORIGINS and REACT_APP_API_URL for the server's IP or domain.
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
# or: make deploy-prod
```
The production override removes the public PostgreSQL port, adds memory limits and rotates container logs. `automation/deploy-ec2.sh` automates setup on EC2, and `automation/deploy-low-memory.sh` targets instances under 1 GB RAM.

**Render.** [`render.yaml`](render.yaml) defines the backend web service and a PostgreSQL database. It generates `SECRET_KEY` and wires `DATABASE_URL`. `CORS_ORIGINS` must be set manually. It does not deploy the frontend, does not set Plaid variables, and does not set `FLASK_ENV=production` session cookie options for cross-site hosting.

**Frontend elsewhere (for example a static host).** Build with the hosted API URL and serve `frontend/build` with SPA fallback to `index.html`.

Missing for a hardened production setup: TLS termination and a reverse proxy in front of the API, a versioned migration tool in use, off-host backups, and monitoring.

## Security considerations and known limitations

Security notes based on the current code:
- No `.env` files, database files or credentials are committed. Keep it that way; `.gitignore` excludes them.
- Passwords are hashed with PBKDF2-SHA256, and session cookies are `HttpOnly` and `SameSite=Lax`.
- There is no CSRF token. `SameSite=Lax` reduces but does not eliminate CSRF risk for cookie-authenticated APIs.
- Login rate limiting is stored in process memory, so limits are per Gunicorn worker and reset on restart. The limiter trusts `X-Forwarded-For` without a trusted-proxy configuration.
- Plaid access tokens are encrypted with Fernet. If `ENCRYPTION_KEY` is set to an invalid value, the backend fails at startup (verified: `ValueError: Fernet key must be 32 url-safe base64-encoded bytes`). Changing the key later makes already stored tokens undecryptable.
- Docker Compose falls back to default `SECRET_KEY` and `POSTGRES_PASSWORD` values when `.env` is missing, and publishes PostgreSQL on the host port unless the production override is used.
- `automation/deploy-ec2.sh` and `automation/deploy-low-memory.sh` run `docker system prune -af --volumes`, which deletes unused Docker volumes, including this app's database volume if its containers are stopped. `automation/fix-database.sh` deliberately deletes the database volume and references an old directory name and IP address.
- Document uploads trust the client-provided `file_type` and store the data URI as given.

Known limitations and recommended follow-ups (not changed in this PR):
- **Deleting a profile leaves orphan rows.** Verified locally on SQLite: after deleting a profile, its accounts and budgets remained. On PostgreSQL, which enforces foreign keys, deleting a profile that has accounts, categories, tags, budgets or Plaid items is likely to fail. Add cascading deletes or explicit cleanup.
- **Transaction updates skip full validation.** `PUT /api/transactions/<id>` does not run `validate_transaction_data`, and `tag_ids` cannot be changed after creation.
- **Create and update accept IDs from other profiles.** `category_id` and `account_id` on transaction creation are not checked against the profile; balances are only updated when the account belongs to the profile.
- **Deleting an account** leaves its transactions pointing at a missing `account_id`.
- **Schema management** relies on `create_all()` plus ad hoc `ALTER TABLE` statements whose errors are ignored. Adopt Flask-Migrate revisions.
- **No automated tests.** Add API tests (pytest) and component tests.
- The frontend API client does not call `PUT /api/transactions/<id>` or `PUT /api/profiles/<id>`, so editing transactions and renaming profiles are API-only.
- `/api/docs` lists only a subset of endpoints.
- `PLAID_ENV=development` maps to Plaid Sandbox, not Plaid's Development environment.
- CI uses end-of-life Node 16 in its matrix and `actions/*@v3`; consider Node 18/20 and current action versions.

## Contributing and Git workflow

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: branch from `main` (`feature/...`, `fix/...`, `docs/...`, `chore/...`), use [Conventional Commits](https://www.conventionalcommits.org/), run the checks above, and open a pull request against `main`.

## License

[MIT](LICENSE) © 2026 Preetham Bhavirisetty
