async function apiCall(url, options = {}) {
  try {
    const res = await fetch(url, { credentials: 'same-origin', ...options });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, json };
  } catch (e) {
    return { status: 0, ok: false, json: { error: e.message } };
  }
}

function jsonKuld(url, method, body) {
  return apiCall(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

function esc(szoveg) {
  return String(szoveg ?? '').replace(/[&<>"]/g, function (c) {
    if (c === '&') return '&amp;';
    if (c === '<') return '&lt;';
    if (c === '>') return '&gt;';
    return '&quot;';
  });
}

const SZEREP = { fofiok: 'Főfiók', raktaros: 'Raktáros', kiszedo: 'Kiszedő' };
const TEMAK = ['', 'Ipari kék', 'Grafit', 'Raktári zöld', 'Acél', 'Éjszakai'];
const TIPUS = {
  bevetel: 'Bevételezés',
  kiszedes: 'Kiszedés',
  leltar: 'Leltár',
  uj_cikk: 'Új cikk',
  atpakolas: 'Átpakolás'
};
const JOG_CIM = {
  bevetel: 'jog_bevetel',
  kiszedes: 'jog_kiszedes',
  cikk: 'jog_cikk',
  leltar: 'jog_leltar',
  tarhely: 'jog_adminisztracio',
  cimke: 'jog_adminisztracio',
  kimutatas: 'jog_kimutatas',
  figyelmezes: 'jog_keszletfigyeles',
  webshop: 'jog_adminisztracio',
  felhasznalo: 'jog_adminisztracio',
  naplo: 'jog_adminisztracio',
  szinkron: 'jog_adminisztracio'
};
const JOG_NEV = {
  'Adminisztráció': 'jog_adminisztracio',
  'Bevételezés': 'jog_bevetel',
  'Kiszedés': 'jog_kiszedes',
  'Új cikk': 'jog_cikk',
  'Kimutatások': 'jog_kimutatas',
  'Készletfigyelés': 'jog_keszletfigyeles',
  'Leltár': 'jog_leltar'
};

function gombSzoveg(szoveg) {
  const mind = document.querySelectorAll('a.btn, button.btn');
  for (const el of mind) {
    const t = el.textContent.replace(/\s+/g, ' ').trim();
    if (t === szoveg) return el;
  }
  return null;
}

function billentyu(gyoker) {
  (gyoker || document).querySelectorAll('.lepteto').forEach(box => {
    if (box.dataset.kesz) return;
    box.dataset.kesz = '1';
    const kijelzo = box.querySelector('.mennyiseg');
    const gombok = box.querySelectorAll('button');
    gombok[0].addEventListener('click', () => {
      kijelzo.textContent = Math.max(0, Number(kijelzo.textContent) - 1);
      kijelzo.dispatchEvent(new Event('valtozas'));
    });
    gombok[1].addEventListener('click', () => {
      kijelzo.textContent = Number(kijelzo.textContent) + 1;
      kijelzo.dispatchEvent(new Event('valtozas'));
    });
  });
}

function egyPanel(valasz) {
  if (!valasz) return null;
  valasz.classList.remove('valasz');
  const lista = valasz.querySelectorAll('.lap');
  lista.forEach((panel, i) => {
    panel.style.display = i === 0 ? 'block' : 'none';
  });
  return lista[0] || null;
}

function jogolvas(gyoker) {
  const ki = {};
  gyoker.querySelectorAll('.jog').forEach(lab => {
    const nev = lab.querySelector('span').textContent.trim();
    if (JOG_NEV[nev]) ki[JOG_NEV[nev]] = lab.querySelector('input').checked ? 1 : 0;
  });
  return ki;
}

function jogbeallit(gyoker, user) {
  gyoker.querySelectorAll('.jog').forEach(lab => {
    const nev = lab.querySelector('span').textContent.trim();
    const mezo = JOG_NEV[nev];
    if (mezo) lab.querySelector('input').checked = !!user[mezo];
  });
}

function temaSorszam(nev) {
  const lista = [...document.querySelectorAll('input[name="' + nev + '"]')];
  const i = lista.findIndex(x => x.checked);
  return i < 0 ? 1 : i + 1;
}

function temaJelol(nev, ertek) {
  const lista = [...document.querySelectorAll('input[name="' + nev + '"]')];
  if (lista[ertek - 1]) lista[ertek - 1].checked = true;
}

function idoRovid(ertek) {
  if (!ertek) return '–';
  return String(ertek).slice(11, 16);
}

function maTol() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T00:00';
}

function maIg() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T23:59';
}

async function kapcsolat() {
  const pill = document.querySelector('.allapot');
  if (!pill) return;

  async function ellenoriz() {
    const { ok } = await apiCall('/api/status');
    if (ok) {
      pill.className = 'allapot allapot-jel allapot-ok';
      pill.innerHTML = '<i class="bi bi-wifi" aria-hidden="true"></i> Online';
      // Automatikus szinkronizálás, ha van várakozó offline művelet
      const offlineQueue = JSON.parse(localStorage.getItem('offlineQueue') || '[]');
      if (offlineQueue.length > 0) {
        const eredmeny = await offlineSzinkron();
        if (eredmeny.sikeres > 0) {
          console.log('Automatikus szinkron: ' + eredmeny.message);
        }
      }
    } else {
      pill.className = 'allapot allapot-jel allapot-off';
      pill.innerHTML = '<i class="bi bi-wifi-off" aria-hidden="true"></i> Offline';
    }
  }

  window.addEventListener('online', ellenoriz);
  window.addEventListener('offline', ellenoriz);
  setInterval(ellenoriz, 2000);
  await ellenoriz();
}

async function belepett() {
  const { ok, json } = await apiCall('/api/auth/me');
  if (!ok) return null;
  if (json.data.user && json.data.user.tema) {
    document.documentElement.setAttribute('data-tema', json.data.user.tema);
  }
  return json.data;
}

function mezoCimke(el) {
  if (!el || !el.id) return 'Mező';
  const cimke = document.querySelector('label[for="' + el.id + '"]');
  if (cimke) return cimke.textContent.replace(/\s+/g, ' ').trim();
  return el.getAttribute('aria-label') || 'Mező';
}

function kotelezo(el) {
  if (!el) return false;
  if (String(el.value || '').trim() !== '') return true;
  alert(mezoCimke(el) + ' kitöltése kötelező');
  el.focus();
  return false;
}

function egeszMezo(el) {
  if (!kotelezo(el)) return null;
  const szam = Number(String(el.value).trim());
  if (!Number.isInteger(szam) || szam < 0) {
    alert(mezoCimke(el) + ' csak egész szám lehet');
    el.focus();
    return null;
  }
  return szam;
}

function mennyisegKotelezo(el) {
  const szam = Number(el ? el.textContent : '');
  if (szam >= 1) return true;
  alert(((el && el.getAttribute('aria-label')) || 'Mennyiség') + ' kitöltése kötelező');
  return false;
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

function cegKijelentkeztetes() {
  const nyit = document.getElementById('ceg-ki-nyit');
  const doboz = document.getElementById('ceg-ki');
  const gomb = document.getElementById('ceg-ki-gomb');
  if (!nyit || !doboz || !gomb) return;
  nyit.addEventListener('click', () => {
    doboz.hidden = false;
    document.getElementById('fofiok').focus();
  });
  gomb.addEventListener('click', async () => {
    const jelszo = document.getElementById('fofiok');
    if (!kotelezo(jelszo)) return;
    const { ok, json } = await jsonKuld('/api/ceg-kilepes', 'POST', {
      jelszo: jelszo.value
    });
    if (!ok) return alert(json.error || 'Sikertelen kijelentkeztetés');
    location.href = '/index.html';
  });
}

async function offlineKuld(url, method, body) {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin'
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, json };
  } catch (e) {
    const offlineQueue = JSON.parse(localStorage.getItem('offlineQueue') || '[]');
    offlineQueue.push({ url, method, body, ido: new Date().toISOString() });
    localStorage.setItem('offlineQueue', JSON.stringify(offlineQueue));
    return { status: 0, ok: false, json: { error: 'Offline mód: a művelet elmentve.' } };
  }
}

async function offlineSzinkron() {
  const offlineQueue = JSON.parse(localStorage.getItem('offlineQueue') || '[]');
  if (offlineQueue.length === 0) {
    return { success: true, message: 'Nincs szinkronizálandó művelet.', sikeres: 0, sikertelen: 0 };
  }
  const sikeres = [];
  const sikertelen = [];
  for (const item of offlineQueue) {
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.body),
        credentials: 'same-origin'
      });
      if (res.ok) sikeres.push(item);
      else sikertelen.push(item);
    } catch (e) {
      sikertelen.push(item);
    }
  }
  localStorage.setItem('offlineQueue', JSON.stringify(sikertelen));
  return {
    success: true,
    message: `${sikeres.length} művelet szinkronizálva, ${sikertelen.length} sikertelen.`,
    sikeres: sikeres.length,
    sikertelen: sikertelen.length
  };
}