require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const QRCode = require('qrcode');
const bwipjs = require('bwip-js');

const app = express();
const PORT = process.env.PORT || 3000;

const LOG_DIR = path.join(__dirname, 'logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
const LOG_FILE = path.join(LOG_DIR, 'server.log');

function log(statusCode, method, url, message = '') {
  const line = `[${new Date().toISOString()}] [${statusCode}] [${method}] ${url} ${message}`;
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) { console.error(e.message); }
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'raktar',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true
});

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-valtoztasd',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 8
  }
}));

app.use((req, res, next) => {
  res.on('finish', () => log(res.statusCode, req.method, req.originalUrl));
  next();
});

const JOGOK = [
  'jog_adminisztracio',
  'jog_bevetel',
  'jog_kiszedes',
  'jog_cikk',
  'jog_kimutatas',
  'jog_keszletfigyeles',
  'jog_leltar'
];

const OLDAL_JOG = {
  '/private/bevetel.html': 'jog_bevetel',
  '/private/kiszedes.html': 'jog_kiszedes',
  '/private/cikk.html': 'jog_cikk',
  '/private/leltar.html': 'jog_leltar',
  '/private/admin/tarhely.html': 'jog_adminisztracio',
  '/private/admin/cimke.html': 'jog_adminisztracio',
  '/private/kimutatas.html': 'jog_kimutatas',
  '/private/figyelmezes.html': 'jog_keszletfigyeles',
  '/private/admin/webshop.html': 'jog_adminisztracio',
  '/private/admin/felhasznalo.html': 'jog_adminisztracio',
  '/private/admin/naplo.html': 'jog_adminisztracio',
  '/private/admin/szinkron.html': 'jog_adminisztracio'
};

function hiba(res, err) {
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ success: false, error: 'Ez az adat már létezik' });
  }
  if (err.code === 'ER_ROW_IS_REFERENCED_2') {
    return res.status(409).json({ success: false, error: 'Ehhez az adathoz más sor is tartozik, ezért nem törölhető' });
  }
  const kod = err.status || 500;
  res.status(kod).json({ success: false, error: err.message });
}

function requireCeg(req, res, next) {
  if (req.session && req.session.ceg) return next();
  return res.status(401).json({ success: false, error: 'A céget előbb be kell léptetni' });
}

function requireUser(req, res, next) {
  if (req.session && req.session.user) return next();
  return res.status(401).json({ success: false, error: 'Bejelentkezés szükséges' });
}

function requireJog(mezo) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      return res.status(401).json({ success: false, error: 'Bejelentkezés szükséges' });
    }
    if (!req.session.user[mezo]) {
      return res.status(403).json({ success: false, error: 'Nincs jogosultság' });
    }
    next();
  };
}

function temaSuti(res, tema) {
  const szam = Number(tema);
  if (szam < 1 || szam > 5) return;
  res.append('Set-Cookie', 'tema=' + szam + '; Path=/; SameSite=Lax; Max-Age=28800');
}

function felhasznaloAdat(sor) {
  const adat = {
    id: sor.id,
    nev: sor.nev,
    felhasznalonev: sor.felhasznalonev,
    szerep: sor.szerep,
    tema: sor.tema,
    kod: sor.kod
  };
  JOGOK.forEach(mezo => { adat[mezo] = sor[mezo]; });
  return adat;
}

function tisztaKod(kod) {
  return String(kod || '').trim().replace(/^(SKU:|LOC:|USR:)/i, '');
}

function adoszamErvenyes(szoveg) {
  const talalat = String(szoveg || '').trim().match(/^(\d{8})-(\d)-(\d{2})$/);
  if (!talalat) return false;
  const torzs = talalat[1];
  const suly = [9, 7, 3, 1, 9, 7, 3];
  let osszeg = 0;
  for (let i = 0; i < 7; i++) osszeg += Number(torzs[i]) * suly[i];
  const ellenorzo = (10 - (osszeg % 10)) % 10;
  if (ellenorzo !== Number(torzs[7])) return false;
  const afa = Number(talalat[2]);
  if (afa < 1 || afa > 5) return false;
  const megye = Number(talalat[3]);
  if (megye === 51) return true;
  if (megye >= 2 && megye <= 20) return true;
  if (megye >= 22 && megye <= 44) return true;
  return false;
}

function emailErvenyes(szoveg) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(szoveg || '').trim());
}

function egesz(ertek) {
  const n = Number(ertek);
  if (!Number.isInteger(n)) return null;
  return n;
}

async function cikkKeres(cegId, kod) {
  const tiszta = tisztaKod(kod);
  const teljes = String(kod || '').trim();
  const [sorok] = await pool.query(
    `SELECT * FROM cikk
     WHERE ceg_id = ? AND (kod = ? OR kod = ? OR cikkszam = ? OR vonalkod = ?)`,
    [cegId, teljes, 'SKU:' + tiszta, tiszta, tiszta]
  );
  return sorok[0] || null;
}

async function tarhelyKeres(cegId, kod) {
  const tiszta = tisztaKod(kod);
  const teljes = String(kod || '').trim();
  const [sorok] = await pool.query(
    'SELECT * FROM tarhely WHERE ceg_id = ? AND (kod = ? OR kod = ?)',
    [cegId, teljes, tiszta]
  );
  return sorok[0] || null;
}

async function keszletHozzaad(conn, cikkId, tarhelyId, delta) {
  const [sorok] = await conn.query(
    'SELECT id, mennyiseg FROM keszlet WHERE cikk_id = ? AND tarhely_id = ?',
    [cikkId, tarhelyId]
  );
  if (sorok.length === 0) {
    if (delta < 0) {
      const err = new Error('Nincs elég készlet');
      err.status = 400;
      throw err;
    }
    await conn.query(
      'INSERT INTO keszlet (cikk_id, tarhely_id, mennyiseg) VALUES (?, ?, ?)',
      [cikkId, tarhelyId, delta]
    );
    return delta;
  }
  const uj = sorok[0].mennyiseg + delta;
  if (uj < 0) {
    const err = new Error('Nincs elég készlet');
    err.status = 400;
    throw err;
  }
  await conn.query('UPDATE keszlet SET mennyiseg = ? WHERE id = ?', [uj, sorok[0].id]);
  return uj;
}

async function mozgasRogzit(conn, adat) {
  await conn.query(
    `INSERT INTO mozgas
      (ceg_id, felhasznalo_id, ido, tipus, cikk_id, tarhely_id, cel_tarhely_id,
       mennyiseg, nyilvantartott, szamolt, idotartam_mp, reszlet, eszkoz, szinkron)
     VALUES (?, ?, NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'helyben')`,
    [
      adat.cegId, adat.felhasznaloId, adat.tipus, adat.cikkId, adat.tarhelyId,
      adat.celTarhelyId || null, adat.mennyiseg, adat.nyilvantartott ?? null,
      adat.szamolt ?? null, adat.idotartamMp ?? null, adat.reszlet, adat.eszkoz || null
    ]
  );
}

async function visszaEgy(conn, sor) {
  if (sor.visszaallitva) {
    const err = new Error('Ezt a műveletet már visszaállították');
    err.status = 400;
    throw err;
  }
  if (sor.tipus === 'atpakolas') {
    await keszletHozzaad(conn, sor.cikk_id, sor.cel_tarhely_id, -sor.mennyiseg);
    await keszletHozzaad(conn, sor.cikk_id, sor.tarhely_id, sor.mennyiseg);
  } else if (sor.tipus === 'leltar') {
    await conn.query(
      'UPDATE keszlet SET mennyiseg = ? WHERE cikk_id = ? AND tarhely_id = ?',
      [sor.nyilvantartott, sor.cikk_id, sor.tarhely_id]
    );
  } else if (sor.cikk_id && sor.tarhely_id) {
    await keszletHozzaad(conn, sor.cikk_id, sor.tarhely_id, -sor.mennyiseg);
  }
  await conn.query('UPDATE mozgas SET visszaallitva = 1 WHERE id = ?', [sor.id]);
}

async function initDb() {
  try {
    const c = await pool.getConnection();
    console.log('Adatbazis OK');
    c.release();
  } catch (e) {
    console.error('Adatbazis hiba:', e.message);
  }
}

app.post('/api/regisztracio', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const nev = String(req.body.nev || '').trim();
    const azonosito = String(req.body.azonosito || '').trim().toUpperCase();
    const adoszam = String(req.body.adoszam || '').trim();
    const szekhely = String(req.body.szekhely || '').trim();
    const telefon = String(req.body.telefon || '').trim();
    const email = String(req.body.email || '').trim();
    const kapcsolat = String(req.body.kapcsolat || '').trim();
    const ffnev = String(req.body.ffnev || '').trim();
    const jelszo = String(req.body.jelszo || '');
    const jelszo2 = String(req.body.jelszo2 || '');
    if (!nev) return res.status(400).json({ success: false, error: 'Cégnév kitöltése kötelező' });
    if (!adoszam) return res.status(400).json({ success: false, error: 'Adószám kitöltése kötelező' });
    if (!adoszamErvenyes(adoszam)) return res.status(400).json({ success: false, error: 'Az adószám nem érvényes' });
    if (!szekhely) return res.status(400).json({ success: false, error: 'Székhely kitöltése kötelező' });
    if (!kapcsolat) return res.status(400).json({ success: false, error: 'Kapcsolattartó kitöltése kötelező' });
    if (!telefon) return res.status(400).json({ success: false, error: 'Telefon kitöltése kötelező' });
    if (!email) return res.status(400).json({ success: false, error: 'E-mail kitöltése kötelező' });
    if (!emailErvenyes(email)) return res.status(400).json({ success: false, error: 'Az e-mail cím nem érvényes' });
    if (!azonosito) return res.status(400).json({ success: false, error: 'Cégazonosító kitöltése kötelező' });
    if (!ffnev) return res.status(400).json({ success: false, error: 'Felhasználónév kitöltése kötelező' });
    if (!jelszo) return res.status(400).json({ success: false, error: 'Jelszó kitöltése kötelező' });
    if (jelszo.length < 6) {
      return res.status(400).json({ success: false, error: 'A jelszó legalább 6 karakter legyen' });
    }
    if (jelszo !== jelszo2) {
      return res.status(400).json({ success: false, error: 'A két jelszó nem egyezik' });
    }
    const [van] = await pool.query('SELECT id FROM ceg WHERE azonosito = ?', [azonosito]);
    if (van.length > 0) {
      return res.status(409).json({ success: false, error: 'Ez a cégazonosító már foglalt' });
    }
    const hash = await bcrypt.hash(jelszo, 10);
    await conn.beginTransaction();
    const [ceg] = await conn.query(
      `INSERT INTO ceg (nev, azonosito, jelszo, adoszam, szekhely, telefon, email, kapcsolattarto)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [nev, azonosito, hash, adoszam, szekhely, telefon, email, kapcsolat]
    );
    await conn.query(
      `INSERT INTO felhasznalo
        (ceg_id, nev, felhasznalonev, jelszo, szerep, tema, kod,
         jog_adminisztracio, jog_bevetel, jog_kiszedes, jog_cikk,
         jog_kimutatas, jog_keszletfigyeles, jog_leltar)
       VALUES (?, ?, ?, ?, 'fofiok', 1, ?, 1, 1, 1, 1, 1, 1, 1)`,
      [ceg.insertId, kapcsolat || ffnev, ffnev, hash, 'USR:' + ffnev]
    );
    await conn.query(
      'INSERT INTO tarhely (ceg_id, kod, ideiglenes) VALUES (?, ?, 1)',
      [ceg.insertId, 'IDEG']
    );
    await conn.commit();
    req.session.ceg = { id: ceg.insertId, nev, azonosito };
    req.session.user = null;
    res.status(201).json({
      success: true,
      message: 'Sikeres regisztráció',
      data: req.session.ceg,
      redirect: '/profil.html'
    });
  } catch (err) {
    await conn.rollback();
    log(500, 'POST', '/api/regisztracio', err.message);
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.post('/api/ceg/belepes', async (req, res) => {
  try {
    const azonosito = String(req.body.azonosito || '').trim().toUpperCase();
    const jelszo = String(req.body.jelszo || '');
    if (!azonosito) return res.status(400).json({ success: false, error: 'Cégazonosító kitöltése kötelező' });
    if (!jelszo) return res.status(400).json({ success: false, error: 'Jelszó kitöltése kötelező' });
    const [sorok] = await pool.query(
      'SELECT id, nev, azonosito, jelszo FROM ceg WHERE azonosito = ?',
      [azonosito]
    );
    if (sorok.length === 0) {
      return res.status(401).json({ success: false, error: 'Hibás cégazonosító vagy jelszó' });
    }
    const ok = await bcrypt.compare(jelszo, sorok[0].jelszo);
    if (!ok) {
      return res.status(401).json({ success: false, error: 'Hibás cégazonosító vagy jelszó' });
    }
    req.session.ceg = { id: sorok[0].id, nev: sorok[0].nev, azonosito: sorok[0].azonosito };
    req.session.user = null;
    res.status(200).json({
      success: true,
      message: 'A cég beléptetve',
      data: req.session.ceg,
      redirect: '/profil.html'
    });
  } catch (err) {
    log(500, 'POST', '/api/ceg/belepes', err.message);
    hiba(res, err);
  }
});

app.get('/api/profilok', requireCeg, async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT id, nev, felhasznalonev, szerep FROM felhasznalo
       WHERE ceg_id = ? AND aktiv = 1 ORDER BY szerep = 'fofiok' DESC, nev`,
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, count: sorok.length, data: sorok });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/belepes', requireCeg, async (req, res) => {
  try {
    const id = egesz(req.body.felhasznalo_id);
    const jelszo = String(req.body.jelszo || '');
    if (!id) return res.status(400).json({ success: false, error: 'Profil kitöltése kötelező' });
    if (!jelszo) return res.status(400).json({ success: false, error: 'Jelszó kitöltése kötelező' });
    const [sorok] = await pool.query(
      'SELECT * FROM felhasznalo WHERE id = ? AND ceg_id = ? AND aktiv = 1',
      [id, req.session.ceg.id]
    );
    if (sorok.length === 0) {
      return res.status(401).json({ success: false, error: 'Hibás profil vagy jelszó' });
    }
    const ok = await bcrypt.compare(jelszo, sorok[0].jelszo);
    if (!ok) {
      return res.status(401).json({ success: false, error: 'Hibás profil vagy jelszó' });
    }
    await pool.query('UPDATE felhasznalo SET utolso_belepes = NOW() WHERE id = ?', [id]);
    req.session.user = felhasznaloAdat(sorok[0]);
    temaSuti(res, req.session.user.tema);
    res.status(200).json({
      success: true,
      message: 'Sikeres belépés',
      data: req.session.user,
      redirect: '/private/menu.html'
    });
  } catch (err) {
    log(500, 'POST', '/api/belepes', err.message);
    hiba(res, err);
  }
});

app.post('/api/belepes-kod', requireCeg, async (req, res) => {
  try {
    const kod = String(req.body.kod || '').trim();
    const tiszta = tisztaKod(kod);
    if (!kod) {
      return res.status(400).json({ success: false, error: 'Dolgozói kód kitöltése kötelező' });
    }
    const [sorok] = await pool.query(
      `SELECT * FROM felhasznalo
       WHERE ceg_id = ? AND aktiv = 1 AND (kod = ? OR kod = ? OR felhasznalonev = ?)`,
      [req.session.ceg.id, kod, 'USR:' + tiszta, tiszta]
    );
    if (sorok.length === 0) {
      return res.status(401).json({ success: false, error: 'Ismeretlen dolgozói kód' });
    }
    await pool.query('UPDATE felhasznalo SET utolso_belepes = NOW() WHERE id = ?', [sorok[0].id]);
    req.session.user = felhasznaloAdat(sorok[0]);
    temaSuti(res, req.session.user.tema);
    res.status(200).json({
      success: true,
      message: 'Sikeres belépés',
      data: req.session.user,
      redirect: '/private/menu.html'
    });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/kilepes', (req, res) => {
  req.session.user = null;
  res.status(200).json({ success: true, message: 'Kijelentkezve', redirect: '/profil.html' });
});

app.post('/api/ceg-kilepes', async (req, res) => {
  try {
    if (!req.session || !req.session.ceg) {
      return res.status(401).json({ success: false, error: 'A céget előbb be kell léptetni' });
    }
    const jelszo = String(req.body.jelszo || '');
    if (!jelszo) {
      return res.status(400).json({ success: false, error: 'Főfiók jelszava kitöltése kötelező' });
    }
    const [sorok] = await pool.query(
      "SELECT jelszo FROM felhasznalo WHERE ceg_id = ? AND szerep = 'fofiok' LIMIT 1",
      [req.session.ceg.id]
    );
    if (sorok.length === 0) {
      return res.status(400).json({ success: false, error: 'Nincs főfiók' });
    }
    const ok = await bcrypt.compare(jelszo, sorok[0].jelszo);
    if (!ok) {
      return res.status(401).json({ success: false, error: 'A főfiók jelszava nem megfelelő' });
    }
    req.session.destroy(() => {
      res.clearCookie('connect.sid');
      res.status(200).json({ success: true, message: 'A cég kijelentkezett', redirect: '/index.html' });
    });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session || (!req.session.ceg && !req.session.user)) {
    return res.status(401).json({ success: false, error: 'Nincs bejelentkezve' });
  }
  if (req.session.user) temaSuti(res, req.session.user.tema);
  res.status(200).json({
    success: true,
    data: {
      ceg: req.session.ceg || null,
      user: req.session.user || null
    }
  });
});

app.get('/api/status', async (req, res) => {
  try {
    const [sorok] = await pool.query('SELECT DATABASE() AS db');
    res.status(200).json({ success: true, adatbazis: sorok[0].db });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/beallitasok', requireUser, async (req, res) => {
  try {
    const [ceg] = await pool.query(
      `SELECT nev, azonosito, adoszam, szekhely, keszletfigyeles, elorejelzes_nap, webshop_lathato
       FROM ceg WHERE id = ?`,
      [req.session.ceg.id]
    );
    const cegAdat = { nev: ceg[0].nev, azonosito: ceg[0].azonosito };
    let fofiok = null;
    if (req.session.user.jog_adminisztracio) {
      cegAdat.adoszam = ceg[0].adoszam;
      cegAdat.szekhely = ceg[0].szekhely;
      cegAdat.webshop_lathato = ceg[0].webshop_lathato;
      const [fo] = await pool.query(
        "SELECT nev, felhasznalonev FROM felhasznalo WHERE ceg_id = ? AND szerep = 'fofiok' LIMIT 1",
        [req.session.ceg.id]
      );
      fofiok = fo[0] || null;
    }
    if (req.session.user.jog_keszletfigyeles) {
      cegAdat.keszletfigyeles = ceg[0].keszletfigyeles;
      cegAdat.elorejelzes_nap = ceg[0].elorejelzes_nap;
    }
    res.status(200).json({
      success: true,
      data: { ceg: cegAdat, fofiok, user: req.session.user }
    });
  } catch (err) {
    hiba(res, err);
  }
});

app.put('/api/beallitasok', requireUser, async (req, res) => {
  try {
    if (req.body.tema !== undefined) {
      const tema = egesz(req.body.tema);
      if (!tema || tema < 1 || tema > 5) {
        return res.status(400).json({ success: false, error: 'A téma 1 és 5 között lehet' });
      }
      await pool.query('UPDATE felhasznalo SET tema = ? WHERE id = ?', [tema, req.session.user.id]);
      req.session.user.tema = tema;
    }
    const figyel = req.body.keszletfigyeles !== undefined || req.body.elorejelzes_nap !== undefined;
    const webshop = req.body.webshop_lathato !== undefined;
    if (figyel && !req.session.user.jog_keszletfigyeles) {
      return res.status(403).json({ success: false, error: 'Nincs jogosultság' });
    }
    if (webshop && !req.session.user.jog_adminisztracio) {
      return res.status(403).json({ success: false, error: 'Nincs jogosultság' });
    }
    if (figyel || webshop) {
      const nap = egesz(req.body.elorejelzes_nap);
      if (nap !== null && ![7, 14, 30, 60].includes(nap)) {
        return res.status(400).json({ success: false, error: 'Az ablak 7, 14, 30 vagy 60 nap lehet' });
      }
      await pool.query(
        `UPDATE ceg SET
           keszletfigyeles = COALESCE(?, keszletfigyeles),
           elorejelzes_nap = COALESCE(?, elorejelzes_nap),
           webshop_lathato = COALESCE(?, webshop_lathato)
         WHERE id = ?`,
        [
          req.body.keszletfigyeles === undefined ? null : (req.body.keszletfigyeles ? 1 : 0),
          nap,
          req.body.webshop_lathato === undefined ? null : (req.body.webshop_lathato ? 1 : 0),
          req.session.ceg.id
        ]
      );
    }
    temaSuti(res, req.session.user.tema);
    res.status(200).json({ success: true, message: 'Beállítás mentve', data: req.session.user });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/felhasznalok', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT id, nev, felhasznalonev, szerep, tema, kod, aktiv, utolso_belepes,
              jog_adminisztracio, jog_bevetel, jog_kiszedes, jog_cikk,
              jog_kimutatas, jog_keszletfigyeles, jog_leltar
       FROM felhasznalo WHERE ceg_id = ? ORDER BY szerep = 'fofiok' DESC, nev`,
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, count: sorok.length, data: sorok });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/felhasznalok', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const nev = String(req.body.nev || '').trim();
    const felhasznalonev = String(req.body.felhasznalonev || '').trim();
    const jelszo = String(req.body.jelszo || '');
    if (!nev) return res.status(400).json({ success: false, error: 'Név kitöltése kötelező' });
    if (!felhasznalonev) return res.status(400).json({ success: false, error: 'Felhasználónév kitöltése kötelező' });
    if (!jelszo) return res.status(400).json({ success: false, error: 'Jelszó kitöltése kötelező' });
    if (jelszo.length < 6) {
      return res.status(400).json({ success: false, error: 'A jelszó legalább 6 karakter legyen' });
    }
    const tema = egesz(req.body.tema) || 1;
    const hash = await bcrypt.hash(jelszo, 10);
    const jog = {};
    JOGOK.forEach(mezo => { jog[mezo] = req.body[mezo] ? 1 : 0; });
    const [eredmeny] = await pool.query(
      `INSERT INTO felhasznalo
        (ceg_id, nev, felhasznalonev, jelszo, szerep, tema, kod,
         jog_adminisztracio, jog_bevetel, jog_kiszedes, jog_cikk,
         jog_kimutatas, jog_keszletfigyeles, jog_leltar)
       VALUES (?, ?, ?, ?, 'raktaros', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.session.ceg.id, nev, felhasznalonev, hash, tema, 'USR:' + felhasznalonev,
        jog.jog_adminisztracio, jog.jog_bevetel, jog.jog_kiszedes, jog.jog_cikk,
        jog.jog_kimutatas, jog.jog_keszletfigyeles, jog.jog_leltar
      ]
    );
    res.status(201).json({ success: true, message: 'Fiók létrehozva', data: { id: eredmeny.insertId } });
  } catch (err) {
    log(500, 'POST', '/api/felhasznalok', err.message);
    hiba(res, err);
  }
});

app.put('/api/felhasznalok/:id', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      'SELECT * FROM felhasznalo WHERE id = ? AND ceg_id = ?',
      [req.params.id, req.session.ceg.id]
    );
    if (sorok.length === 0) return res.status(404).json({ success: false, error: 'Nem található' });
    const regi = sorok[0];
    const nev = String(req.body.nev || '').trim();
    const felhasznalonev = String(req.body.felhasznalonev || '').trim();
    if (!nev) return res.status(400).json({ success: false, error: 'Név kitöltése kötelező' });
    if (!felhasznalonev) return res.status(400).json({ success: false, error: 'Felhasználónév kitöltése kötelező' });
    const tema = egesz(req.body.tema) || regi.tema;
    let hash = regi.jelszo;
    if (req.body.jelszo) {
      if (String(req.body.jelszo).length < 6) {
        return res.status(400).json({ success: false, error: 'A jelszó legalább 6 karakter legyen' });
      }
      hash = await bcrypt.hash(String(req.body.jelszo), 10);
    }
    const jog = {};
    JOGOK.forEach(mezo => {
      if (regi.szerep === 'fofiok') jog[mezo] = 1;
      else jog[mezo] = req.body[mezo] ? 1 : 0;
    });
    await pool.query(
      `UPDATE felhasznalo SET nev = ?, felhasznalonev = ?, jelszo = ?, tema = ?, kod = ?,
         jog_adminisztracio = ?, jog_bevetel = ?, jog_kiszedes = ?, jog_cikk = ?,
         jog_kimutatas = ?, jog_keszletfigyeles = ?, jog_leltar = ?
       WHERE id = ?`,
      [
        nev, felhasznalonev, hash, tema, 'USR:' + felhasznalonev,
        jog.jog_adminisztracio, jog.jog_bevetel, jog.jog_kiszedes, jog.jog_cikk,
        jog.jog_kimutatas, jog.jog_keszletfigyeles, jog.jog_leltar, regi.id
      ]
    );
    if (req.session.user.id === regi.id) {
      req.session.user = felhasznaloAdat({ ...regi, ...jog, nev, felhasznalonev, tema, kod: 'USR:' + felhasznalonev });
      temaSuti(res, req.session.user.tema);
    }
    res.status(200).json({ success: true, message: 'Fiók mentve' });
  } catch (err) {
    hiba(res, err);
  }
});

app.delete('/api/felhasznalok/:id', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      'SELECT * FROM felhasznalo WHERE id = ? AND ceg_id = ?',
      [req.params.id, req.session.ceg.id]
    );
    if (sorok.length === 0) return res.status(404).json({ success: false, error: 'Nem található' });
    if (sorok[0].szerep === 'fofiok') {
      return res.status(403).json({ success: false, error: 'A főfiók nem törölhető' });
    }
    if (req.session.user.id === sorok[0].id) {
      return res.status(400).json({ success: false, error: 'A saját fiók nem törölhető' });
    }
    await pool.query('DELETE FROM felhasznalo WHERE id = ?', [sorok[0].id]);
    res.status(200).json({ success: true, message: 'Fiók törölve' });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/cikkek/keres', requireUser, async (req, res) => {
  try {
    const cikk = await cikkKeres(req.session.ceg.id, req.query.kod);
    if (!cikk) return res.status(404).json({ success: false, error: 'Nincs ilyen cikk' });
    const [keszlet] = await pool.query(
      `SELECT COALESCE(SUM(k.mennyiseg), 0) db, t.kod polc
       FROM keszlet k JOIN tarhely t ON t.id = k.tarhely_id
       WHERE k.cikk_id = ? GROUP BY t.id ORDER BY db DESC LIMIT 1`,
      [cikk.id]
    );
    const [osszes] = await pool.query(
      'SELECT COALESCE(SUM(mennyiseg), 0) db FROM keszlet WHERE cikk_id = ?',
      [cikk.id]
    );
    res.status(200).json({
      success: true,
      data: { ...cikk, keszlet: osszes[0].db, polc: keszlet[0] ? keszlet[0].polc : null }
    });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/cikkek', requireJog('jog_cikk'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const nev = String(req.body.nev || '').trim();
    const cikkszam = String(req.body.cikkszam || '').trim();
    const vonalkod = String(req.body.vonalkod || '').trim();
    const polc = String(req.body.polc || '').trim();
    const egyseg = String(req.body.mertekegyseg || 'db');
    const minimum = egesz(req.body.minimum);
    const nyito = egesz(req.body.nyito);
    if (!nev) return res.status(400).json({ success: false, error: 'Megnevezés kitöltése kötelező' });
    if (!cikkszam) return res.status(400).json({ success: false, error: 'Cikkszám kitöltése kötelező' });
    if (!vonalkod) return res.status(400).json({ success: false, error: 'Vonalkód kitöltése kötelező' });
    if (!polc) return res.status(400).json({ success: false, error: 'Kezdő tárhely kitöltése kötelező' });
    if (String(req.body.minimum ?? '').trim() === '') {
      return res.status(400).json({ success: false, error: 'Minimumkészlet kitöltése kötelező' });
    }
    if (String(req.body.nyito ?? '').trim() === '') {
      return res.status(400).json({ success: false, error: 'Kezdőkészlet kitöltése kötelező' });
    }
    if (minimum === null || minimum < 0) {
      return res.status(400).json({ success: false, error: 'Minimumkészlet csak egész szám lehet' });
    }
    if (nyito === null || nyito < 0) {
      return res.status(400).json({ success: false, error: 'Kezdőkészlet csak egész szám lehet' });
    }
    if (!['db', 'doboz', 'par', 'meter'].includes(egyseg)) {
      return res.status(400).json({ success: false, error: 'Ismeretlen mértékegység' });
    }
    const tarhely = await tarhelyKeres(req.session.ceg.id, polc);
    if (!tarhely || tarhely.ideiglenes) {
      return res.status(400).json({ success: false, error: 'Nincs ilyen polc' });
    }
    const kod = 'SKU:' + cikkszam;
    await conn.beginTransaction();
    const [cikk] = await conn.query(
      `INSERT INTO cikk (ceg_id, nev, cikkszam, vonalkod, kod, mertekegyseg, minimum)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.session.ceg.id, nev, cikkszam, vonalkod, kod, egyseg, minimum]
    );
    await keszletHozzaad(conn, cikk.insertId, tarhely.id, nyito);
    await mozgasRogzit(conn, {
      cegId: req.session.ceg.id,
      felhasznaloId: req.session.user.id,
      tipus: 'uj_cikk',
      cikkId: cikk.insertId,
      tarhelyId: tarhely.id,
      mennyiseg: nyito,
      reszlet: nev + ' · kezdő ' + nyito + ' db · ' + tarhely.kod
    });
    await conn.commit();
    res.status(201).json({ success: true, message: 'Cikk rögzítve', data: { id: cikk.insertId, kod } });
  } catch (err) {
    await conn.rollback();
    log(500, 'POST', '/api/cikkek', err.message);
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.post('/api/bevetel', requireJog('jog_bevetel'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    if (!String(req.body.cikk || '').trim()) {
      return res.status(400).json({ success: false, error: 'Cikk kódja kitöltése kötelező' });
    }
    if (!String(req.body.polc || '').trim()) {
      return res.status(400).json({ success: false, error: 'Polc kódja kitöltése kötelező' });
    }
    const mennyiseg = egesz(req.body.mennyiseg);
    if (!mennyiseg || mennyiseg < 1) {
      return res.status(400).json({ success: false, error: 'Bevételezendő mennyiség kitöltése kötelező' });
    }
    const cikk = await cikkKeres(req.session.ceg.id, req.body.cikk);
    const tarhely = await tarhelyKeres(req.session.ceg.id, req.body.polc);
    if (!cikk) return res.status(404).json({ success: false, error: 'Nincs ilyen cikk' });
    if (!tarhely || tarhely.ideiglenes) return res.status(404).json({ success: false, error: 'Nincs ilyen polc' });
    await conn.beginTransaction();
    const uj = await keszletHozzaad(conn, cikk.id, tarhely.id, mennyiseg);
    await mozgasRogzit(conn, {
      cegId: req.session.ceg.id,
      felhasznaloId: req.session.user.id,
      tipus: 'bevetel',
      cikkId: cikk.id,
      tarhelyId: tarhely.id,
      mennyiseg,
      reszlet: '+' + mennyiseg + ' ' + cikk.nev + ' · ' + tarhely.kod
    });
    await conn.commit();
    res.status(201).json({
      success: true,
      message: 'Betárolva',
      data: { nev: cikk.nev, cikkszam: cikk.cikkszam, polc: tarhely.kod, mennyiseg, keszlet: uj }
    });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.get('/api/bevetel/elozo', requireJog('jog_bevetel'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT ido, reszlet FROM mozgas
       WHERE ceg_id = ? AND tipus = 'bevetel'
       ORDER BY ido DESC, id DESC LIMIT 1`,
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, data: sorok[0] || null });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/tarhelyek', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT t.id, t.sor, t.oszlop, t.szint, t.kod, t.ideiglenes,
              COALESCE(SUM(k.mennyiseg), 0) mennyiseg,
              SUM(CASE WHEN c.minimum > 0 AND k.mennyiseg < c.minimum THEN 1 ELSE 0 END) hiany
       FROM tarhely t
       LEFT JOIN keszlet k ON k.tarhely_id = t.id
       LEFT JOIN cikk c ON c.id = k.cikk_id
       WHERE t.ceg_id = ?
       GROUP BY t.id
       ORDER BY t.ideiglenes, t.sor, t.oszlop, t.szint`,
      [req.session.ceg.id]
    );
    const [zona] = await pool.query(
      `SELECT m.reszlet, m.ido FROM mozgas m
       JOIN tarhely t ON t.id = m.cel_tarhely_id
       WHERE m.ceg_id = ? AND m.tipus = 'atpakolas' AND t.ideiglenes = 1 AND m.visszaallitva = 0
       ORDER BY m.ido DESC LIMIT 1`,
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, data: sorok, zona: zona[0] || null });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/tarhelyek/bovites', requireJog('jog_adminisztracio'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const irany = String(req.body.irany || '');
    if (!['sor', 'oszlop', 'szint'].includes(irany)) {
      return res.status(400).json({ success: false, error: 'Az irány sor, oszlop vagy szint lehet' });
    }
    const [meglevo] = await pool.query(
      'SELECT sor, oszlop, szint FROM tarhely WHERE ceg_id = ? AND ideiglenes = 0',
      [req.session.ceg.id]
    );
    const ujak = [];
    if (meglevo.length === 0) {
      ujak.push({ sor: 'A', oszlop: 1, szint: 1 });
    } else {
      const sorok = [...new Set(meglevo.map(x => x.sor))].sort();
      const oszlopok = [...new Set(meglevo.map(x => x.oszlop))].sort((a, b) => a - b);
      const szintek = [...new Set(meglevo.map(x => x.szint))].sort((a, b) => a - b);
      if (irany === 'sor') {
        const kov = String.fromCharCode(sorok[sorok.length - 1].charCodeAt(0) + 1);
        oszlopok.forEach(oszlop => szintek.forEach(szint => ujak.push({ sor: kov, oszlop, szint })));
      }
      if (irany === 'oszlop') {
        const kov = oszlopok[oszlopok.length - 1] + 1;
        sorok.forEach(sor => szintek.forEach(szint => ujak.push({ sor, oszlop: kov, szint })));
      }
      if (irany === 'szint') {
        const kov = szintek[szintek.length - 1] + 1;
        sorok.forEach(sor => oszlopok.forEach(oszlop => ujak.push({ sor, oszlop, szint: kov })));
      }
    }
    await conn.beginTransaction();
    for (const p of ujak) {
      const kod = p.sor + '-' + String(p.oszlop).padStart(2, '0') + '-' + p.szint;
      await conn.query(
        'INSERT INTO tarhely (ceg_id, sor, oszlop, szint, kod, ideiglenes) VALUES (?, ?, ?, ?, ?, 0)',
        [req.session.ceg.id, p.sor, p.oszlop, p.szint, kod]
      );
    }
    await conn.commit();
    res.status(201).json({ success: true, message: ujak.length + ' polc hozzáadva', data: { db: ujak.length } });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.post('/api/atpakolas', requireJog('jog_adminisztracio'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const honnan = egesz(req.body.honnan);
    const hova = egesz(req.body.hova);
    const mennyiseg = egesz(req.body.mennyiseg);
    if (!honnan) return res.status(400).json({ success: false, error: 'Polc kitöltése kötelező' });
    if (!hova) return res.status(400).json({ success: false, error: 'Cél kitöltése kötelező' });
    if (!mennyiseg || mennyiseg < 1) {
      return res.status(400).json({ success: false, error: 'Átpakolandó mennyiség kitöltése kötelező' });
    }
    if (honnan === hova) {
      return res.status(400).json({ success: false, error: 'A cél nem lehet ugyanaz a polc' });
    }
    const [forras] = await pool.query(
      'SELECT * FROM tarhely WHERE id = ? AND ceg_id = ?',
      [honnan, req.session.ceg.id]
    );
    const [cel] = await pool.query(
      'SELECT * FROM tarhely WHERE id = ? AND ceg_id = ?',
      [hova, req.session.ceg.id]
    );
    if (!forras.length || !cel.length) {
      return res.status(404).json({ success: false, error: 'Nincs ilyen polc' });
    }
    const [keszlet] = await pool.query(
      `SELECT k.cikk_id, k.mennyiseg, c.nev FROM keszlet k
       JOIN cikk c ON c.id = k.cikk_id
       WHERE k.tarhely_id = ? AND k.mennyiseg > 0
       ORDER BY k.mennyiseg DESC LIMIT 1`,
      [honnan]
    );
    if (!keszlet.length) {
      return res.status(400).json({ success: false, error: 'A polc üres' });
    }
    await conn.beginTransaction();
    await keszletHozzaad(conn, keszlet[0].cikk_id, honnan, -mennyiseg);
    await keszletHozzaad(conn, keszlet[0].cikk_id, hova, mennyiseg);
    await mozgasRogzit(conn, {
      cegId: req.session.ceg.id,
      felhasznaloId: req.session.user.id,
      tipus: 'atpakolas',
      cikkId: keszlet[0].cikk_id,
      tarhelyId: honnan,
      celTarhelyId: hova,
      mennyiseg,
      reszlet: keszlet[0].nev + ' · ' + mennyiseg + ' db · ' + forras[0].kod + ' → ' + cel[0].kod
    });
    await conn.commit();
    res.status(200).json({ success: true, message: 'Átpakolva' });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.get('/api/leltar', requireJog('jog_leltar'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT k.cikk_id, k.tarhely_id, k.mennyiseg, c.nev, c.cikkszam, c.kod, t.kod polc
       FROM keszlet k
       JOIN cikk c ON c.id = k.cikk_id
       JOIN tarhely t ON t.id = k.tarhely_id
       WHERE c.ceg_id = ? AND t.ideiglenes = 0
       ORDER BY t.kod, c.nev`,
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, data: sorok });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/leltar', requireJog('jog_leltar'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const cikkId = egesz(req.body.cikk_id);
    const tarhelyId = egesz(req.body.tarhely_id);
    const szamolt = egesz(req.body.szamolt);
    if (!cikkId || !tarhelyId) {
      return res.status(400).json({ success: false, error: 'Polc kitöltése kötelező' });
    }
    if (szamolt === null || szamolt < 0) {
      return res.status(400).json({ success: false, error: 'Számolt mennyiség kitöltése kötelező' });
    }
    const [sorok] = await pool.query(
      `SELECT k.mennyiseg, c.nev, t.kod FROM keszlet k
       JOIN cikk c ON c.id = k.cikk_id
       JOIN tarhely t ON t.id = k.tarhely_id
       WHERE k.cikk_id = ? AND k.tarhely_id = ? AND c.ceg_id = ?`,
      [cikkId, tarhelyId, req.session.ceg.id]
    );
    if (!sorok.length) return res.status(404).json({ success: false, error: 'Nincs ilyen készlet' });
    const regi = sorok[0].mennyiseg;
    await conn.beginTransaction();
    await conn.query(
      'UPDATE keszlet SET mennyiseg = ? WHERE cikk_id = ? AND tarhely_id = ?',
      [szamolt, cikkId, tarhelyId]
    );
    await mozgasRogzit(conn, {
      cegId: req.session.ceg.id,
      felhasznaloId: req.session.user.id,
      tipus: 'leltar',
      cikkId,
      tarhelyId,
      mennyiseg: szamolt - regi,
      nyilvantartott: regi,
      szamolt,
      reszlet: sorok[0].kod + ' igazítva · ' + regi + ' → ' + szamolt
    });
    await conn.commit();
    res.status(200).json({ success: true, message: 'Leltár igazítva', data: { elteres: szamolt - regi } });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.get('/api/kiszedes', requireJog('jog_kiszedes'), async (req, res) => {
  try {
    const [lista] = await pool.query(
      `SELECT * FROM rendeles
       WHERE ceg_id = ? AND allapot IN ('foglalva', 'kiszedes')
       ORDER BY prioritas DESC, letrehozva LIMIT 1`,
      [req.session.ceg.id]
    );
    if (!lista.length) return res.status(200).json({ success: true, data: null });
    const rendeles = lista[0];
    if (rendeles.allapot === 'foglalva') {
      await pool.query("UPDATE rendeles SET allapot = 'kiszedes' WHERE id = ?", [rendeles.id]);
      await pool.query(
        `UPDATE rendeles_tetel SET allapot = 'kovetkezo'
         WHERE rendeles_id = ? ORDER BY sorrend LIMIT 1`,
        [rendeles.id]
      );
      rendeles.allapot = 'kiszedes';
    }
    const [tetelek] = await pool.query(
      `SELECT rt.id, rt.mennyiseg, rt.sorrend, rt.allapot, c.nev, c.kod, t.kod polc
       FROM rendeles_tetel rt
       JOIN cikk c ON c.id = rt.cikk_id
       JOIN tarhely t ON t.id = rt.tarhely_id
       WHERE rt.rendeles_id = ?
       ORDER BY rt.sorrend`,
      [rendeles.id]
    );
    res.status(200).json({ success: true, data: { rendeles, tetelek } });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/kiszedes/beolvas', requireJog('jog_kiszedes'), async (req, res) => {
  try {
    const rendelesId = egesz(req.body.rendeles_id);
    const cikk = await cikkKeres(req.session.ceg.id, req.body.kod);
    if (!String(req.body.kod || '').trim()) {
      return res.status(400).json({ success: false, error: 'Olvasó kitöltése kötelező' });
    }
    if (!rendelesId || !cikk) {
      return res.status(400).json({ success: false, error: 'Rendelés és cikk kód kötelező' });
    }
    const [tetelek] = await pool.query(
      `SELECT * FROM rendeles_tetel
       WHERE rendeles_id = ? AND cikk_id = ? AND allapot <> 'beolvasva'
       ORDER BY sorrend LIMIT 1`,
      [rendelesId, cikk.id]
    );
    if (!tetelek.length) {
      return res.status(400).json({ success: false, error: 'Ez a cikk nem hátralévő tétel' });
    }
    await pool.query("UPDATE rendeles_tetel SET allapot = 'beolvasva' WHERE id = ?", [tetelek[0].id]);
    await pool.query(
      `UPDATE rendeles_tetel SET allapot = 'kovetkezo'
       WHERE rendeles_id = ? AND allapot = 'utana'
       ORDER BY sorrend LIMIT 1`,
      [rendelesId]
    );
    res.status(200).json({ success: true, message: 'Beolvasva' });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/kiszedes/lezar', requireJog('jog_kiszedes'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const rendelesId = egesz(req.body.rendeles_id);
    const [rendeles] = await conn.query(
      'SELECT * FROM rendeles WHERE id = ? AND ceg_id = ?',
      [rendelesId, req.session.ceg.id]
    );
    if (!rendeles.length) return res.status(404).json({ success: false, error: 'Nincs ilyen rendelés' });
    const [tetelek] = await conn.query(
      `SELECT rt.*, c.nev, t.kod polc FROM rendeles_tetel rt
       JOIN cikk c ON c.id = rt.cikk_id
       JOIN tarhely t ON t.id = rt.tarhely_id
       WHERE rt.rendeles_id = ?`,
      [rendelesId]
    );
    if (tetelek.some(t => t.allapot !== 'beolvasva')) {
      return res.status(400).json({ success: false, error: 'Még nincs minden tétel beolvasva' });
    }
    const kezdet = new Date(rendeles[0].letrehozva).getTime();
    const mp = Math.max(1, Math.round((Date.now() - kezdet) / 1000 / tetelek.length));
    await conn.beginTransaction();
    for (const tetel of tetelek) {
      await keszletHozzaad(conn, tetel.cikk_id, tetel.tarhely_id, -tetel.mennyiseg);
      await mozgasRogzit(conn, {
        cegId: req.session.ceg.id,
        felhasznaloId: req.session.user.id,
        tipus: 'kiszedes',
        cikkId: tetel.cikk_id,
        tarhelyId: tetel.tarhely_id,
        mennyiseg: -tetel.mennyiseg,
        idotartamMp: mp,
        reszlet: rendeles[0].azonosito + ' · −' + tetel.mennyiseg + ' ' + tetel.nev + ' · ' + tetel.polc
      });
    }
    await conn.query("UPDATE rendeles SET allapot = 'lezarva' WHERE id = ?", [rendelesId]);
    await conn.commit();
    res.status(200).json({ success: true, message: 'Kiszedés lezárva' });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.get('/api/naplo', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const feltetel = ['m.ceg_id = ?'];
    const param = [req.session.ceg.id];
    if (req.query.felhasznalo_id) {
      feltetel.push('m.felhasznalo_id = ?');
      param.push(Number(req.query.felhasznalo_id));
    }
    if (req.query.ettol) {
      feltetel.push('m.ido >= ?');
      param.push(String(req.query.ettol).replace('T', ' '));
    }
    if (req.query.eddig) {
      feltetel.push('m.ido <= ?');
      param.push(String(req.query.eddig).replace('T', ' '));
    }
    const [sorok] = await pool.query(
      `SELECT m.id, m.ido, m.tipus, m.reszlet, m.mennyiseg, m.visszaallitva, f.nev
       FROM mozgas m
       LEFT JOIN felhasznalo f ON f.id = m.felhasznalo_id
       WHERE ${feltetel.join(' AND ')}
       ORDER BY m.ido DESC, m.id DESC`,
      param
    );
    const [profilok] = await pool.query(
      'SELECT id, nev FROM felhasznalo WHERE ceg_id = ? AND aktiv = 1 ORDER BY nev',
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, data: sorok, profilok });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/naplo/vissza', requireJog('jog_adminisztracio'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const feltetel = ['ceg_id = ?', 'visszaallitva = 0'];
    const param = [req.session.ceg.id];
    if (req.body.felhasznalo_id) {
      feltetel.push('felhasznalo_id = ?');
      param.push(Number(req.body.felhasznalo_id));
    }
    if (req.body.ettol) {
      feltetel.push('ido >= ?');
      param.push(String(req.body.ettol).replace('T', ' '));
    }
    if (req.body.eddig) {
      feltetel.push('ido <= ?');
      param.push(String(req.body.eddig).replace('T', ' '));
    }
    const [sorok] = await conn.query(
      `SELECT * FROM mozgas WHERE ${feltetel.join(' AND ')} ORDER BY ido DESC, id DESC`,
      param
    );
    await conn.beginTransaction();
    for (const sor of sorok) await visszaEgy(conn, sor);
    await conn.commit();
    res.status(200).json({ success: true, message: sorok.length + ' művelet visszaállítva' });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.post('/api/naplo/:id/vissza', requireJog('jog_adminisztracio'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [sorok] = await conn.query(
      'SELECT * FROM mozgas WHERE id = ? AND ceg_id = ?',
      [req.params.id, req.session.ceg.id]
    );
    if (!sorok.length) return res.status(404).json({ success: false, error: 'Nem található' });
    await conn.beginTransaction();
    await visszaEgy(conn, sorok[0]);
    await conn.commit();
    res.status(200).json({ success: true, message: 'Művelet visszaállítva' });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.get('/api/szinkron', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT id, ido, tipus, reszlet, eszkoz, szinkron
       FROM mozgas WHERE ceg_id = ? AND szinkron <> 'helyben'
       ORDER BY ido DESC`,
      [req.session.ceg.id]
    );
    const varakozik = sorok.filter(s => s.szinkron === 'varakozik').length;
    res.status(200).json({ success: true, data: sorok, varakozik });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/szinkron', requireJog('jog_adminisztracio'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    // 1. Szerver oldali várakozó műveletek szinkronizálása
    const [sorok] = await conn.query(
      `SELECT * FROM mozgas WHERE ceg_id = ? AND szinkron = 'varakozik' ORDER BY ido, id`,
      [req.session.ceg.id]
    );
    await conn.beginTransaction();
    for (const sor of sorok) {
      if (sor.cikk_id && sor.tarhely_id) {
        await keszletHozzaad(conn, sor.cikk_id, sor.tarhely_id, sor.mennyiseg);
      }
      await conn.query("UPDATE mozgas SET szinkron = 'szinkronizalva' WHERE id = ?", [sor.id]);
    }

    // 2. Kliensről jövő offline műveletek feldolgozása
    if (req.body && Array.isArray(req.body.offlineQueue)) {
      for (const item of req.body.offlineQueue) {
        try {
          if (item.url === '/api/bevetel' && item.method === 'POST') {
            const cikk = await cikkKeres(req.session.ceg.id, item.body.cikk);
            const tarhely = await tarhelyKeres(req.session.ceg.id, item.body.polc);
            if (cikk && tarhely && !tarhely.ideiglenes) {
              await keszletHozzaad(conn, cikk.id, tarhely.id, item.body.mennyiseg);
              await mozgasRogzit(conn, {
                cegId: req.session.ceg.id,
                felhasznaloId: req.session.user.id,
                tipus: 'bevetel',
                cikkId: cikk.id,
                tarhelyId: tarhely.id,
                mennyiseg: item.body.mennyiseg,
                reszlet: 'Offline: +' + item.body.mennyiseg + ' ' + cikk.nev + ' · ' + tarhely.kod
              });
            }
          } else if (item.url === '/api/leltar' && item.method === 'POST') {
            await conn.query(
              'UPDATE keszlet SET mennyiseg = ? WHERE cikk_id = ? AND tarhely_id = ?',
              [item.body.szamolt, item.body.cikk_id, item.body.tarhely_id]
            );
            await mozgasRogzit(conn, {
              cegId: req.session.ceg.id,
              felhasznaloId: req.session.user.id,
              tipus: 'leltar',
              cikkId: item.body.cikk_id,
              tarhelyId: item.body.tarhely_id,
              mennyiseg: item.body.szamolt,
              reszlet: 'Offline leltár igazítás'
            });
          } else if (item.url === '/api/atpakolas' && item.method === 'POST') {
            await keszletHozzaad(conn, item.body.cikk_id, item.body.honnan, -item.body.mennyiseg);
            await keszletHozzaad(conn, item.body.cikk_id, item.body.hova, item.body.mennyiseg);
            await mozgasRogzit(conn, {
              cegId: req.session.ceg.id,
              felhasznaloId: req.session.user.id,
              tipus: 'atpakolas',
              cikkId: item.body.cikk_id,
              tarhelyId: item.body.honnan,
              celTarhelyId: item.body.hova,
              mennyiseg: item.body.mennyiseg,
              reszlet: 'Offline átpakolás'
            });
          }
        } catch (e) {
          console.error('Offline művelet feldolgozási hiba:', e.message);
        }
      }
    }

    await conn.query('UPDATE ceg SET webshop_egyeztetes = NOW() WHERE id = ?', [req.session.ceg.id]);
    await conn.commit();
    res.status(200).json({ success: true, message: sorok.length + ' szerver oldali művelet szinkronizálva', data: { db: sorok.length } });
  } catch (err) {
    await conn.rollback();
    hiba(res, err);
  } finally {
    conn.release();
  }
});

app.get('/api/keszletmasolat', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      `SELECT t.kod, c.nev, k.mennyiseg
       FROM keszlet k
       JOIN tarhely t ON t.id = k.tarhely_id
       JOIN cikk c ON c.id = k.cikk_id
       WHERE c.ceg_id = ? AND k.mennyiseg > 0
       ORDER BY t.kod, c.nev`,
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, count: sorok.length, data: sorok });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/kimutatas', requireJog('jog_kimutatas'), async (req, res) => {
  try {
    const nap = Number(req.query.nap) || 30;
    const cegId = req.session.ceg.id;
    const [cikkDb] = await pool.query('SELECT COUNT(*) db FROM cikk WHERE ceg_id = ?', [cegId]);
    const [most] = await pool.query(
      `SELECT COALESCE(SUM(-mennyiseg), 0) db FROM mozgas
       WHERE ceg_id = ? AND tipus = 'kiszedes' AND visszaallitva = 0
       AND ido >= DATE_SUB(NOW(), INTERVAL ? DAY)`,
      [cegId, nap]
    );
    const [elotte] = await pool.query(
      `SELECT COALESCE(SUM(-mennyiseg), 0) db FROM mozgas
       WHERE ceg_id = ? AND tipus = 'kiszedes' AND visszaallitva = 0
       AND ido >= DATE_SUB(NOW(), INTERVAL ? DAY) AND ido < DATE_SUB(NOW(), INTERVAL ? DAY)`,
      [cegId, nap * 2, nap]
    );
    const [keszlet] = await pool.query(
      `SELECT COALESCE(SUM(k.mennyiseg), 0) db FROM keszlet k
       JOIN cikk c ON c.id = k.cikk_id WHERE c.ceg_id = ?`,
      [cegId]
    );
    const [hiany] = await pool.query(
      `SELECT COUNT(*) db FROM (
         SELECT c.id, c.minimum, COALESCE(SUM(k.mennyiseg), 0) keszlet
         FROM cikk c
         LEFT JOIN keszlet k ON k.cikk_id = c.id
         WHERE c.ceg_id = ? AND c.minimum > 0
         GROUP BY c.id, c.minimum
       ) x
       WHERE x.keszlet < x.minimum`,
      [cegId]
    );
    const [fogyas] = await pool.query(
      `SELECT c.nev, COALESCE(SUM(-m.mennyiseg), 0) db
       FROM mozgas m JOIN cikk c ON c.id = m.cikk_id
       WHERE m.ceg_id = ? AND m.tipus = 'kiszedes' AND m.visszaallitva = 0
       AND m.ido >= DATE_SUB(NOW(), INTERVAL ? DAY)
       GROUP BY c.id ORDER BY db DESC LIMIT 5`,
      [cegId, nap]
    );
    const [dolgozok] = await pool.query(
      `SELECT f.nev,
         COALESCE(SUM(CASE WHEN m.tipus IN ('bevetel', 'uj_cikk') THEN m.mennyiseg ELSE 0 END), 0) felvitt,
         COALESCE(SUM(CASE WHEN m.tipus = 'kiszedes' THEN 1 ELSE 0 END), 0) kiszedes,
         ROUND(AVG(m.idotartam_mp)) tempo
       FROM felhasznalo f
       LEFT JOIN mozgas m ON m.felhasznalo_id = f.id AND m.visszaallitva = 0
         AND m.ido >= DATE_SUB(NOW(), INTERVAL ? DAY)
       WHERE f.ceg_id = ? AND f.aktiv = 1
       GROUP BY f.id
       ORDER BY AVG(m.idotartam_mp) IS NULL, AVG(m.idotartam_mp)`,
      [nap, cegId]
    );
    let szazalek = null;
    if (Number(elotte[0].db) > 0) {
      szazalek = Math.round((Number(most[0].db) - Number(elotte[0].db)) / Number(elotte[0].db) * 100);
    }
    let rotacio = null;
    if (Number(most[0].db) > 0) {
      rotacio = Math.round(Number(keszlet[0].db) / (Number(most[0].db) / nap));
    }
    res.status(200).json({
      success: true,
      data: {
        cikkszam: cikkDb[0].db,
        szazalek,
        rotacio,
        hiany: hiany[0].db,
        sorok: fogyas,
        dolgozok
      }
    });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/figyelmezes', requireJog('jog_keszletfigyeles'), async (req, res) => {
  try {
    const [ceg] = await pool.query(
      'SELECT keszletfigyeles, elorejelzes_nap FROM ceg WHERE id = ?',
      [req.session.ceg.id]
    );
    if (!ceg[0].keszletfigyeles) {
      return res.status(200).json({ success: true, data: { szezon: [], hiany: [] } });
    }
    const [hiany] = await pool.query(
      `SELECT c.nev, c.minimum, COALESCE(SUM(k.mennyiseg), 0) db,
         (SELECT t.kod FROM keszlet k2
          JOIN tarhely t ON t.id = k2.tarhely_id
          WHERE k2.cikk_id = c.id
          ORDER BY k2.mennyiseg DESC LIMIT 1) polc
       FROM cikk c
       LEFT JOIN keszlet k ON k.cikk_id = c.id
       WHERE c.ceg_id = ? AND c.minimum > 0
       GROUP BY c.id
       HAVING db < c.minimum`,
      [req.session.ceg.id]
    );
    const honap = new Date().getMonth();
    const szezon = [];
    if (honap === 10 || honap === 11 || honap === 0) {
      szezon.push('November–január: a téli időszakban a fogyás magasabb lehet.');
    }
    const [fogyas] = await pool.query(
      `SELECT c.nev, COALESCE(SUM(k.mennyiseg), 0) keszlet, COALESCE(SUM(-m.mennyiseg), 0) fogyott
       FROM cikk c
       LEFT JOIN keszlet k ON k.cikk_id = c.id
       LEFT JOIN mozgas m ON m.cikk_id = c.id AND m.tipus = 'kiszedes' AND m.visszaallitva = 0
         AND m.ido >= DATE_SUB(NOW(), INTERVAL ? DAY)
       WHERE c.ceg_id = ?
       GROUP BY c.id
       HAVING fogyott > 0 AND keszlet < fogyott`,
      [ceg[0].elorejelzes_nap, req.session.ceg.id]
    );
    fogyas.forEach(sor => {
      szezon.push(sor.nev + ': a következő ' + ceg[0].elorejelzes_nap + ' napra a készlet kevés lehet.');
    });
    res.status(200).json({ success: true, data: { szezon, hiany } });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/webshop', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [ceg] = await pool.query(
      'SELECT webshop_lathato, webshop_egyeztetes FROM ceg WHERE id = ?',
      [req.session.ceg.id]
    );
    const [rendelesek] = await pool.query(
      `SELECT * FROM rendeles WHERE ceg_id = ? AND allapot <> 'lezarva'
       ORDER BY prioritas DESC, letrehozva`,
      [req.session.ceg.id]
    );
    for (const rendeles of rendelesek) {
      const [tetelek] = await pool.query(
        `SELECT rt.mennyiseg, c.nev, t.kod FROM rendeles_tetel rt
         JOIN cikk c ON c.id = rt.cikk_id
         JOIN tarhely t ON t.id = rt.tarhely_id
         WHERE rt.rendeles_id = ? ORDER BY rt.sorrend`,
        [rendeles.id]
      );
      rendeles.tetelek = tetelek;
    }
    const [keszlet] = await pool.query(
      `SELECT COALESCE(SUM(k.mennyiseg), 0) db FROM keszlet k
       JOIN cikk c ON c.id = k.cikk_id WHERE c.ceg_id = ?`,
      [req.session.ceg.id]
    );
    const [foglalt] = await pool.query(
      `SELECT COALESCE(SUM(rt.mennyiseg), 0) db FROM rendeles_tetel rt
       JOIN rendeles r ON r.id = rt.rendeles_id
       WHERE r.ceg_id = ? AND r.allapot <> 'lezarva'`,
      [req.session.ceg.id]
    );
    const szabad = Math.max(0, Number(keszlet[0].db) - Number(foglalt[0].db));
    res.status(200).json({
      success: true,
      data: {
        lathato: ceg[0].webshop_lathato,
        egyeztetes: ceg[0].webshop_egyeztetes,
        szabad,
        foglalt: Number(foglalt[0].db),
        rendelesek
      }
    });
  } catch (err) {
    hiba(res, err);
  }
});

app.post('/api/webshop/:id/prioritas', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [sorok] = await pool.query(
      'SELECT id FROM rendeles WHERE id = ? AND ceg_id = ?',
      [req.params.id, req.session.ceg.id]
    );
    if (!sorok.length) return res.status(404).json({ success: false, error: 'Nincs ilyen rendelés' });
    await pool.query('UPDATE rendeles SET prioritas = prioritas + 1 WHERE id = ?', [sorok[0].id]);
    res.status(200).json({ success: true, message: 'Prioritás növelve' });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/cimke', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const [polcok] = await pool.query(
      'SELECT kod FROM tarhely WHERE ceg_id = ? AND ideiglenes = 0 ORDER BY kod',
      [req.session.ceg.id]
    );
    const [cikkek] = await pool.query(
      'SELECT nev, kod, vonalkod FROM cikk WHERE ceg_id = ? ORDER BY nev',
      [req.session.ceg.id]
    );
    const [dolgozok] = await pool.query(
      'SELECT nev, kod FROM felhasznalo WHERE ceg_id = ? AND aktiv = 1 ORDER BY nev',
      [req.session.ceg.id]
    );
    res.status(200).json({ success: true, data: { polcok, cikkek, dolgozok } });
  } catch (err) {
    hiba(res, err);
  }
});

app.get('/api/qr', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const kod = String(req.query.kod || '').trim();
    if (!kod) {
      return res.status(400).json({ success: false, error: 'A kód kitöltése kötelező' });
    }
    const qrBuffer = await QRCode.toBuffer(kod, {
      type: 'png',
      width: 300,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF'
      }
    });
    app.get('/api/vonalkod', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const kod = String(req.query.kod || '').trim();
    if (!kod) {
      return res.status(400).json({ success: false, error: 'A kód kitöltése kötelező' });
    }
    const png = await bwipjs.toBuffer({
      bcid: 'code128',
      text: kod,
      scale: 3,
      height: 10,
      includetext: true,
      textxalign: 'center',
      backgroundcolor: 'FFFFFF',
      barcolor: '000000'
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(png);
  } catch (err) {
    hiba(res, err);
  }
});
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(qrBuffer);
  } catch (err) {
    hiba(res, err);
  }
});
app.get('/api/vonalkod', requireJog('jog_adminisztracio'), async (req, res) => {
  try {
    const kod = String(req.query.kod || '').trim();
    if (!kod) {
      return res.status(400).json({ success: false, error: 'A kód kitöltése kötelező' });
    }
    const png = await bwipjs.toBuffer({
      bcid: 'code128',       
      text: kod,           
      scale: 3,              
      height: 10,           
      includetext: true,     
      textxalign: 'center',  
      backgroundcolor: 'FFFFFF',
      barcolor: '000000'
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(png);
  } catch (err) {
    hiba(res, err);
  }
});

const NYILT = ['/', '/index.html', '/regisztracio.html'];
const CEG_OLDAL = ['/profil.html', '/kod.html'];

app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path.startsWith('/api')) return next();
  if (req.path.startsWith('/css') || req.path.startsWith('/vendor') || req.path === '/script.js' || req.path === '/favicon.svg') {
    return next();
  }
  const oldal = req.path === '/' ? '/index.html' : req.path;
  if (NYILT.includes(oldal)) return next();
  if (CEG_OLDAL.includes(oldal)) {
    if (!req.session.ceg) return res.redirect('/index.html');
    return next();
  }
  if (!oldal.endsWith('.html')) return next();
  if (!req.session.user) return res.redirect('/profil.html');
  const jog = OLDAL_JOG[oldal];
  if (jog && !req.session.user[jog]) return res.redirect('/private/menu.html');
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, error: 'Végpont nem található' });
  }
  res.status(404).send('Az oldal nem található');
});

initDb().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log('Szerver fut: http://localhost:' + PORT);
    log(200, 'SERVER', 'START', 'Port: ' + PORT);
  });
});