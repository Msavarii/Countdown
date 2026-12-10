<p align="center">
  <img src="app/static/logo.svg" alt="Countdown logo" width="120">
</p>

<h1 align="center">Countdown</h1>

A clean, light-themed, self-hosted, single-user web app that tracks past, present and future events using Gregorian dates. Events live in categories, and each event card shows a live day counter (`12 days left`, `Today`, `7 days ago`).

- **Stack:** FastAPI, SQLite, dependency-free vanilla JS frontend
- **Deploy:** one Docker container and one volume
- **Mobile-first:** 48px tap targets, bottom action sheets, safe-area support

## Features

- Single owner account with salted scrypt password hashing and HttpOnly, SameSite=Lax session cookies
- Categories with a base color and event counts
- Events with emoji, title and date, sorted by date or distance from today
- Sequential shading: the latest event shows the category's full color and earlier events get progressively lighter
- Tap an event (or a category's menu button) for an Edit / Delete sheet

## Screenshots

<p align="center">
  <img src="docs/screenshots/DesktopView.png" alt="Countdown desktop view" width="800">
</p>

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/Home.png" alt="Categories home page" width="240"><br><sub>Categories</sub></td>
    <td align="center"><img src="docs/screenshots/CategoryPage.PNG" alt="Category events page" width="240"><br><sub>Events</sub></td>
    <td align="center"><img src="docs/screenshots/AddEvent.PNG" alt="Add event form" width="240"><br><sub>Add event</sub></td>
  </tr>
</table>

## Quick start (Docker)

```bash
git clone https://github.com/Msavarii/Countdown.git
cd Countdown
cp .env.example .env
nano .env                      # set COUNTDOWN_USERNAME and COUNTDOWN_PASSWORD
docker compose up -d --build
```

Open http://localhost:8000. If port 8000 is taken, change `"8000:8000"` in `docker-compose.yml` to e.g. `"8080:8000"`.

Data is stored in `./data/countdown.db` on the host.

## Run without Docker

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export COUNTDOWN_USERNAME=admin COUNTDOWN_PASSWORD='choose-a-strong-one' DB_PATH=./data/countdown.db
uvicorn app.main:app --port 8000
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `COUNTDOWN_USERNAME` | required on first run | Owner username |
| `COUNTDOWN_PASSWORD` | required on first run | Owner password (stored hashed) |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `SESSION_DAYS` | `30` | Session lifetime |
| `TZ` | `America/Toronto` | Container timezone |
| `DB_PATH` | `./data/countdown.db` | SQLite file path |

Changing the username or password in `.env` and restarting updates the account and signs out all sessions.

## Security notes

- Passwords are hashed with scrypt and a per-account random salt; only a SHA-256 of each session token is stored.
- Login is rate-limited to 5 failures per minute per IP.
- Write requests require a JSON content type.
- Put the app behind an HTTPS reverse proxy (Caddy, Traefik, Nginx) if exposed beyond your LAN, and set `COOKIE_SECURE=true`.
- `.env` and `data/` are git-ignored. Never commit them.

## Updating without losing data

```bash
cd Countdown
cp -a data data-backup-$(date +%F)   # optional backup
git pull
docker compose up -d --build
```

The database lives in the `./data` bind mount, so rebuilding is safe. Avoid `docker compose down -v` and do not delete `data/`.

## Customizing

- Shading strength: `MAX_LIGHT` at the top of `app/static/app.js`
- Logo and favicon: replace `app/static/logo.svg`

## Project layout

```
app/main.py          API, auth, SQLite
app/static/          index.html, style.css, app.js, logo.svg
Dockerfile  docker-compose.yml  .env.example
```

## License

MIT
