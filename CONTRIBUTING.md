# Contributing

Thanks for helping improve Finance Tracker. This guide covers local setup, branching, commit style, and what a pull request should include.

## Local setup

Follow [Quick Start: local development](README.md#option-b-local-development) in the README. In short:

```bash
# Backend (Python 3.11 recommended; psycopg2-binary 2.9.9 has no wheels for 3.13)
cd backend
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python app.py            # http://localhost:5001

# Frontend (new terminal)
cd frontend
npm ci
cp .env.example .env
npm start                # http://localhost:3000
```

## Branching

- `main` is the default branch and should stay deployable.
- Create a short-lived branch from the latest `main`:

| Change type | Branch name |
|---|---|
| New feature | `feature/<short-name>` |
| Bug fix | `fix/<short-name>` |
| Documentation | `docs/<short-name>` |
| Tooling, CI, cleanup | `chore/<short-name>` |

- Open pull requests against `main`. Do not push directly to `main`.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add CSV export for transactions
fix: prevent orphaned accounts when deleting a profile
docs: overhaul README and add repo hygiene
chore: fix CI Python matrix parsing
```

## Before opening a pull request

Run the same checks CI runs:

```bash
# Backend
cd backend
python -m compileall -q .
pip install flake8
flake8 . --count --select=E9,F63,F7,F82 --show-source --statistics

# Frontend
cd ../frontend
CI=true npm run build
```

## Pull request checklist

- [ ] The change is scoped to one concern and the PR description explains why.
- [ ] Backend compiles and passes `flake8` critical checks; frontend builds with `CI=true npm run build`.
- [ ] New or changed API endpoints are reflected in the README API reference.
- [ ] New environment variables are added to `env.example`, `backend/.env.example` or `frontend/.env.example` and documented in the README.
- [ ] No secrets, `.env` files, local databases, or build output are committed.
- [ ] Commits follow Conventional Commits.
