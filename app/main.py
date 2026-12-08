import os, re, sqlite3, secrets, hashlib, hmac, time
from contextlib import contextmanager
from datetime import date
from fastapi import FastAPI, HTTPException, Request, Response, Depends
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

DB_PATH = os.getenv("DB_PATH", "./data/countdown.db")
COOKIE = "countdown_session"
SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
SESSION_SECS = int(os.getenv("SESSION_DAYS", "30")) * 86400
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
os.makedirs(os.path.dirname(os.path.abspath(DB_PATH)), exist_ok=True)

@contextmanager
def db():
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    try:
        yield c
        c.commit()
    finally:
        c.close()

def hash_pw(pw, salt=None):
    salt = salt or secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return salt.hex() + "$" + h.hex()

def check_pw(pw, stored):
    s, h = stored.split("$")
    return hmac.compare_digest(hash_pw(pw, bytes.fromhex(s)).split("$")[1], h)

def init():
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS user(id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, pw TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS session(token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS category(id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS event(id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES category(id) ON DELETE CASCADE,
          title TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '', date TEXT NOT NULL);
        """)
        u, p = os.getenv("COUNTDOWN_USERNAME"), os.getenv("COUNTDOWN_PASSWORD")
        row = c.execute("SELECT * FROM user").fetchone()
        if u and p:
            if not row:
                c.execute("INSERT INTO user VALUES(1,?,?)", (u, hash_pw(p)))
            elif row["username"] != u or not check_pw(p, row["pw"]):
                c.execute("UPDATE user SET username=?, pw=? WHERE id=1", (u, hash_pw(p)))
                c.execute("DELETE FROM session")
        elif not row:
            raise SystemExit("Set COUNTDOWN_USERNAME and COUNTDOWN_PASSWORD on first run.")
init()

app = FastAPI(title="Countdown", docs_url=None, redoc_url=None, openapi_url=None)

def token_hash(t): return hashlib.sha256(t.encode()).hexdigest()

def auth(request: Request):
    t = request.cookies.get(COOKIE)
    if t:
        with db() as c:
            r = c.execute("SELECT expires FROM session WHERE token=?", (token_hash(t),)).fetchone()
        if r and r["expires"] > time.time():
            if request.method not in ("GET", "HEAD", "DELETE") and "application/json" not in request.headers.get("content-type", ""):
                raise HTTPException(415, "JSON required")
            return True
    raise HTTPException(401, "Not authenticated")

class Login(BaseModel):
    username: str
    password: str

_fails = {}
@app.post("/api/login")
def login(b: Login, request: Request, response: Response):
    ip = request.client.host if request.client else "?"
    n, ts = _fails.get(ip, (0, 0))
    if n >= 5 and time.time() - ts < 60:
        raise HTTPException(429, "Too many attempts. Try again in a minute.")
    with db() as c:
        u = c.execute("SELECT * FROM user").fetchone()
        ok = u and hmac.compare_digest(u["username"], b.username) and check_pw(b.password, u["pw"])
        if not ok:
            _fails[ip] = (n + 1, time.time())
            raise HTTPException(401, "Invalid username or password")
        _fails.pop(ip, None)
        t = secrets.token_urlsafe(32)
        c.execute("DELETE FROM session WHERE expires<?", (time.time(),))
        c.execute("INSERT INTO session VALUES(?,?)", (token_hash(t), int(time.time()) + SESSION_SECS))
    response.set_cookie(COOKIE, t, max_age=SESSION_SECS, httponly=True, samesite="lax", secure=SECURE, path="/")
    return {"ok": True}

@app.post("/api/logout")
def logout(request: Request, response: Response):
    t = request.cookies.get(COOKIE)
    if t:
        with db() as c:
            c.execute("DELETE FROM session WHERE token=?", (token_hash(t),))
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}

@app.get("/api/me")
def me(_=Depends(auth)): return {"ok": True}

class Cat(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str
class Ev(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    emoji: str = Field(default="", max_length=16)
    date: str

def vcolor(c):
    if not HEX.match(c): raise HTTPException(422, "Invalid color")
def vdate(d):
    try: date.fromisoformat(d)
    except ValueError: raise HTTPException(422, "Invalid date")

@app.get("/api/categories")
def cats(_=Depends(auth)):
    with db() as c:
        return [dict(r) for r in c.execute("SELECT c.*, (SELECT COUNT(*) FROM event e WHERE e.category_id=c.id) AS count FROM category c ORDER BY LOWER(name)")]

@app.post("/api/categories")
def cat_add(b: Cat, _=Depends(auth)):
    vcolor(b.color)
    with db() as c:
        i = c.execute("INSERT INTO category(name,color) VALUES(?,?)", (b.name.strip(), b.color)).lastrowid
    return {"id": i}

@app.put("/api/categories/{cid}")
def cat_edit(cid: int, b: Cat, _=Depends(auth)):
    vcolor(b.color)
    with db() as c:
        if not c.execute("UPDATE category SET name=?,color=? WHERE id=?", (b.name.strip(), b.color, cid)).rowcount:
            raise HTTPException(404)
    return {"ok": True}

@app.delete("/api/categories/{cid}")
def cat_del(cid: int, _=Depends(auth)):
    with db() as c:
        c.execute("DELETE FROM category WHERE id=?", (cid,))
    return {"ok": True}

@app.get("/api/categories/{cid}/events")
def events(cid: int, _=Depends(auth)):
    with db() as c:
        cat = c.execute("SELECT * FROM category WHERE id=?", (cid,)).fetchone()
        if not cat: raise HTTPException(404)
        ev = [dict(r) for r in c.execute("SELECT * FROM event WHERE category_id=?", (cid,))]
    return {"category": dict(cat), "events": ev}

@app.post("/api/categories/{cid}/events")
def ev_add(cid: int, b: Ev, _=Depends(auth)):
    vdate(b.date)
    with db() as c:
        if not c.execute("SELECT 1 FROM category WHERE id=?", (cid,)).fetchone(): raise HTTPException(404)
        i = c.execute("INSERT INTO event(category_id,title,emoji,date) VALUES(?,?,?,?)", (cid, b.title.strip(), b.emoji.strip(), b.date)).lastrowid
    return {"id": i}

@app.put("/api/events/{eid}")
def ev_edit(eid: int, b: Ev, _=Depends(auth)):
    vdate(b.date)
    with db() as c:
        if not c.execute("UPDATE event SET title=?,emoji=?,date=? WHERE id=?", (b.title.strip(), b.emoji.strip(), b.date, eid)).rowcount:
            raise HTTPException(404)
    return {"ok": True}

@app.delete("/api/events/{eid}")
def ev_del(eid: int, _=Depends(auth)):
    with db() as c:
        c.execute("DELETE FROM event WHERE id=?", (eid,))
    return {"ok": True}

STATIC = os.path.join(os.path.dirname(__file__), "static")
app.mount("/static", StaticFiles(directory=STATIC), name="static")
@app.get("/favicon.ico")
def fav(): return FileResponse(os.path.join(STATIC, "logo.svg"), media_type="image/svg+xml")
@app.get("/")
def index(): return FileResponse(os.path.join(STATIC, "index.html"), headers={"Cache-Control": "no-cache"})
