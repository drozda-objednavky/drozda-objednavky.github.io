/* Objednávky V2 – obrazovka. Všechen text z databáze se vkládá jako text (nikdy jako HTML).
   Ceny a údaje zákazníků drží jen paměť stránky – nejdou do adresy, úložiště prohlížeče ani do konzole. */
(function () {
  'use strict';
  if (window.top !== window.self) { document.documentElement.textContent = ''; return; }   // nesmí běžet v rámu cizí stránky
  const J = window.JADRO, SB = window.SB, X = window.XLSX_MALY, C = window.NAKUP_CONFIG;
  const $appka = document.getElementById('appka'), $okno = document.getElementById('okno'), $hlaska = document.getElementById('hlaska');

  /* ---------- stavebnice ---------- */
  function el(tag, attrs) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'hidden') e[k] = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (let i = 2; i < arguments.length; i++) pridej(e, arguments[i]);
    return e;
  }
  function pridej(e, d) {
    if (d == null || d === false) return;
    if (Array.isArray(d)) d.forEach((x) => pridej(e, x));
    else e.appendChild(d.nodeType ? d : document.createTextNode(String(d)));
  }
  function napln(e) {   // vymění obsah prvku; prázdné hodnoty přeskočí, seznamy rozbalí
    e.textContent = '';
    for (let i = 1; i < arguments.length; i++) pridej(e, arguments[i]);
  }
  function svg(cesta) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('d', cesta); s.appendChild(p);
    return s;
  }
  const polozek = (n) => n + ' ' + (n === 1 ? 'položka' : n >= 2 && n <= 4 ? 'položky' : 'položek');
  const stitek = (text, barva) => el('span', { class: 'stitek' + (barva ? ' ' + barva : '') }, text);
  const btn = (text, akce, trida) => el('button', { class: 'btn' + (trida ? ' ' + trida : ''), type: 'button', onclick: akce }, text);

  let casHlasky = null;
  function hlaska(text, chyba) {
    $hlaska.textContent = text;
    $hlaska.className = chyba ? 'chyba' : '';
    $hlaska.hidden = false;
    clearTimeout(casHlasky);
    casHlasky = setTimeout(() => { $hlaska.hidden = true; }, chyba ? 7000 : 3500);
  }

  function okno(nadpis, telo, siroke) {
    napln($okno, el('div', { class: 'okno-pozadi', onmousedown: (e) => { if (e.target === e.currentTarget) zavri(); } },
      el('div', { class: 'okno' + (siroke ? ' siroke' : ''), role: 'dialog', 'aria-label': nadpis },
        el('div', { class: 'okno-hlava' }, el('b', null, nadpis), el('button', { class: 'krizek', type: 'button', 'aria-label': 'Zavřít', onclick: zavri }, '×')),
        el('div', { class: 'okno-telo' }, telo))));
    $okno.hidden = false;
    const prvni = $okno.querySelector('input:not([type=checkbox]):not([type=file])');
    if (prvni) prvni.focus();
  }
  function zavri() { $okno.hidden = true; napln($okno); if (S.odlozeno) vykresli(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$okno.hidden) zavri(); });

  function potvrd(nadpis, telo, tlacitko) {
    return new Promise((hotovo) => {
      let ano = false;
      okno(nadpis, [telo, el('div', { class: 'okno-pata' },
        btn('Zpět', zavri), btn(tlacitko, () => { ano = true; zavri(); }, 'hlavni'))]);
      const hlidac = new MutationObserver(() => { if ($okno.hidden) { hlidac.disconnect(); hotovo(ano); } });
      hlidac.observe($okno, { attributes: true, attributeFilter: ['hidden'] });
    });
  }

  function stahni(blob, jmeno) {
    const a = el('a', { href: URL.createObjectURL(blob), download: jmeno });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  /* ---------- stav ---------- */
  const S = { ja: null, prehled: null, vybrana: null, detail: null, hledani: '', vysledky: null, vysledkyPro: null, cisloHledani: 0,
    archiv: '', zive: false, nacitam: false, znovu: false, odlozeno: false, rychle: null, konecZive: null, interval: null };

  let bezi = 0, chybUlozeni = 0;   // běžící zápisy a chyby od posledního „Uložit“ (aby tlačítko nehlásilo uloženo, když nebylo)
  async function akce(f, hotovo) {
    bezi++;
    try {
      const r = await f();
      if (hotovo) hlaska(hotovo);
      await nacti();
      return r === undefined ? true : r;
    } catch (e) {
      chybUlozeni++;
      hlaska(e.message || 'Něco se nepovedlo.', true);
      if (!SB.prihlaseny()) obrazPrihlaseni('Přihlášení vypršelo – přihlas se znovu.');
      return null;
    } finally { bezi--; }
  }

  /* ---------- přihlášení ---------- */
  function hlavicka() {
    return el('div', { class: 'znacka' }, el('span', { class: 'd' }, 'O'), el('div', null, el('b', null, 'Objednávky V2'), el('small', null, 'Milwaukee · Drozda Nářadí')));
  }
  function uklid() {
    if (S.konecZive) { S.konecZive(); S.konecZive = null; }
    clearInterval(S.interval);
    S.prehled = S.detail = S.ja = S.vybrana = S.vysledky = S.naskladneno = null;
    zavriTise();
  }
  function zavriTise() { $okno.hidden = true; napln($okno); }

  function obrazPrihlaseni(zprava, dobra) {
    uklid();
    const email = el('input', { type: 'email', autocomplete: 'username', required: true });
    const heslo = el('input', { type: 'password', autocomplete: 'current-password', required: true });
    const chyba = el('div', { class: 'poznamka ' + (dobra ? 'ok' : 'chyba'), hidden: !zprava }, zprava || '');
    const tl = el('button', { class: 'btn hlavni', type: 'submit' }, 'Přihlásit');
    const f = el('form', { class: 'karta', onsubmit: async (e) => {
      e.preventDefault();
      tl.disabled = true; chyba.hidden = true;
      try { await SB.prihlas(email.value.trim().toLowerCase(), heslo.value); await poPrihlaseni(); }
      catch (x) { chyba.className = 'poznamka chyba'; chyba.textContent = x.message; chyba.hidden = false; tl.disabled = false; heslo.value = ''; heslo.focus(); }
    } },
      el('h1', null, 'Přihlášení'),
      el('p', { class: 'male' }, 'Svůj e-mail a heslo do Objednávek V2 (účet ti založí správce v Nastavení).'),
      chyba,
      el('label', { class: 'pole' }, 'E-mail', email),
      el('label', { class: 'pole' }, 'Heslo', heslo),
      tl,
      el('p', { class: 'male' }, el('button', { class: 'odkaz', type: 'button', onclick: obrazPrvni }, 'První spuštění / zapomenuté heslo správce')));
    napln($appka, el('div', { class: 'prihlaseni' }, hlavicka(), f));
    email.focus();
  }

  // první správce (nebo obnova): jednorázový kód z SQL editoru Supabase – select public.nakup__zalozeni_kod();
  function obrazPrvni() {
    uklid();
    const pole = (typ, ac, extra) => el('input', Object.assign({ type: typ, autocomplete: ac, required: true }, extra || {}));
    const kod = pole('text', 'off', { maxlength: '20' }), jmeno = pole('text', 'name', { maxlength: '60' }), email = pole('email', 'username');
    const h1 = pole('password', 'new-password', { minlength: '8', maxlength: '60' }), h2 = pole('password', 'new-password', { minlength: '8', maxlength: '60' });
    const d1 = pole('password', 'off', { minlength: '12', maxlength: '200' }), d2 = pole('password', 'off', { minlength: '12', maxlength: '200' });
    const chyba = el('div', { class: 'poznamka chyba', hidden: true });
    const tl = el('button', { class: 'btn hlavni', type: 'submit' }, 'Založit správce');
    const ukaz = (t) => { chyba.textContent = t; chyba.hidden = false; };
    const f = el('form', { class: 'karta', onsubmit: async (e) => {
      e.preventDefault();
      chyba.hidden = true;
      if (h1.value !== h2.value) return ukaz('Hesla k přihlášení se neshodují.');
      if (d1.value !== d2.value) return ukaz('Druhá hesla se neshodují.');
      if (d1.value === h1.value) return ukaz('Druhé heslo musí být jiné než heslo k přihlášení.');
      tl.disabled = true;
      try {
        const em = email.value.trim().toLowerCase();
        await SB.prvni({ kod: kod.value, email: em, jmeno: jmeno.value, heslo: h1.value, heslo2: d1.value });
        await SB.prihlas(em, h1.value);
        const v = await SB.rpc('nakup_odemknout', { p_heslo: d1.value });
        [h1, h2, d1, d2, kod].forEach((x) => { x.value = ''; });
        if (!v || !v.ok) throw new Error((v && v.chyba) || 'Odemknout se nepovedlo.');
        await poPrihlaseni();
        hlaska('Hotovo – jsi správce. Další lidi založíš v Nastavení → Uživatelé.');
      } catch (x) { ukaz(x.message); tl.disabled = false; }
    } },
      el('h1', null, 'První spuštění'),
      el('p', { class: 'male' }, 'Jen pro majitele. V Supabase → SQL Editor spusť řádek ze souboru prvni_spravce.sql a opiš sem kód, který ukáže (platí 30 minut). Funguje i jako obnova, když správce zapomene hesla.'),
      chyba,
      el('label', { class: 'pole' }, 'Kód ze Supabase', kod),
      el('label', { class: 'pole' }, 'Tvoje jméno', jmeno),
      el('label', { class: 'pole' }, 'E-mail (k přihlášení)', email),
      el('label', { class: 'pole' }, 'Heslo k přihlášení (aspoň 8 znaků)', h1), el('label', { class: 'pole' }, 'Heslo k přihlášení ještě jednou', h2),
      el('label', { class: 'pole' }, 'Druhé heslo k cenám a zákazníkům (aspoň 12 znaků, jiné)', d1), el('label', { class: 'pole' }, 'Druhé heslo ještě jednou', d2),
      tl,
      el('p', { class: 'male' }, el('button', { class: 'odkaz', type: 'button', onclick: () => obrazPrihlaseni() }, 'Zpět na přihlášení')));
    napln($appka, el('div', { class: 'prihlaseni' }, hlavicka(), f));
    kod.focus();
  }

  async function poPrihlaseni() {
    let ja;
    try { ja = await SB.rpc('nakup_ja'); }
    catch (e) { await SB.odhlas(); return obrazPrihlaseni(e.message); }
    if (!ja || !ja.clen) { await SB.odhlas(); return obrazPrihlaseni('Tenhle účet nemá do appky přístup. Účet zakládá správce.'); }
    S.ja = ja;
    kostra();
    await nacti();
    S.konecZive = SB.zive(['nakup_objednavky', 'nakup_polozky', 'nakup_pro_koho'], zmenaOdJinud, (ok) => {
      const bylo = S.zive; S.zive = ok;
      if (ok && !bylo) nacti();   // po (znovu)připojení dotáhnout, co mezitím uteklo
    });
    S.interval = setInterval(() => { if (document.visibilityState === 'visible') nacti(); }, 30000);
    if (S.ja.heslo2 && !S.ja.odemceno) oknoHeslo2();   // ceny a zákazníci: rovnou nabídnout odemknutí
  }
  let casZmeny = null;
  function zmenaOdJinud() { clearTimeout(casZmeny); casZmeny = setTimeout(nacti, 200); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.prehled) nacti(); });

  /* ---------- načtení dat ---------- */
  // Běží vždy jen jedno načtení. Kdo zavolá během něj, dostane totéž „čekání“ a po něm se načte ještě jednou –
  // await nacti() tak vždy skončí až s čerstvými daty (okna „Pro koho“ a „Naskladněno“ neukážou starý stav).
  let beziNacteni = null;
  function nacti() {
    if (!SB.prihlaseny()) return Promise.resolve();
    if (beziNacteni) { S.znovu = true; return beziNacteni; }
    beziNacteni = (async () => { do { S.znovu = false; await nacti1(); } while (S.znovu && SB.prihlaseny()); })()
      .finally(() => { beziNacteni = null; });
    return beziNacteni;
  }
  async function nacti1() {
    try {
      const p = await SB.rpc('nakup_prehled');
      if (!p || !p.ja || !p.ja.clen) { await SB.odhlas(); return obrazPrihlaseni('Tenhle účet už nemá do appky přístup.'); }
      S.prehled = p; S.ja = p.ja;
      if (S.vybrana && !p.objednavky.some((o) => o.id === S.vybrana)) S.vybrana = null;
      if (!S.vybrana) { const prvni = p.objednavky.filter((o) => o.stav === 'otevrena').pop(); S.vybrana = prvni ? prvni.id : null; }
      const id = S.vybrana;
      const d = id ? await SB.rpc('nakup_detail', { p_objednavka: id }) : null;
      if (id === S.vybrana) S.detail = d;
      S.naskladneno = p.ja.overeny && Number(p.naskladneno) > 0 ? await SB.rpc('nakup_naskladneno') : [];
      S.chybaSpojeni = null;
    } catch (e) {
      if (!SB.prihlaseny()) return obrazPrihlaseni('Přihlášení vypršelo – přihlas se znovu.');
      S.chybaSpojeni = e.message;
    }
    if (!S.prehled) return;
    // překresluje se, jen když se něco změnilo (a jednou za minutu kvůli údajům „před chvílí“) – obrazovka pod rukou neposkakuje
    const otisk = JSON.stringify([Object.assign({}, S.prehled, { ted: null }), S.detail, S.naskladneno, S.chybaSpojeni, Math.floor(Date.now() / 60000)]);
    if (otisk !== S.otisk || S.odlozeno) { S.otisk = otisk; vykresli(); }
  }

  /* ---------- kostra obrazovky ---------- */
  // Rozložení podle návrhu 1 (majitel 5. 12.): vlevo objednávky a dole modré Naskladněno; vpravo jedna plocha –
  // nahoře jedno pole na přidávání (čtečka i hledání), pod ním položky na jedné mřížce, dole součet a dvě tlačítka.
  let $ucet, $upo, $ramec, $levySeznam, $naskl, $pruh, $hlava, $pridat, $pole, $poleZprava, $vysledky, $seznam, $pata;
  const odlozene = () => setTimeout(() => { if (S.odlozeno && !pise()) vykresli(); }, 0);
  function kostra() {
    $ucet = el('div', { class: 'ucet' });
    $upo = el('div', { class: 'upozorneni' });
    $levySeznam = el('div', { class: 'levy-seznam' });
    $naskl = el('div', { class: 'naskl-misto' });
    $hlava = el('div', { class: 'hlava-obj' });
    $pole = el('input', { type: 'text', class: 'pridat-pole', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Přidat výrobek',
      placeholder: 'Přidat výrobek – pípni čtečkou, nebo napiš kód, EAN či název',
      oninput: () => { S.skryteVysledky = false; priHledani($pole.value); },
      onfocus: () => { if (S.vysledky != null && S.skryteVysledky) { S.skryteVysledky = false; kresliVysledky(); } },
      onkeydown: (e) => {
        if (e.key === 'Enter') { e.preventDefault(); rychleZadani(); }
        else if (e.key === 'Escape') { S.skryteVysledky = true; kresliVysledky(); }
      } });
    $vysledky = el('div', { class: 'vysledky', hidden: true, onfocusout: odlozene });
    $poleZprava = el('div', { class: 'pridat-zprava' });
    $pridat = el('div', { class: 'pridat' },
      el('label', { class: 'pridat-ram' }, ikona('hledat'), $pole, el('span', { class: 'napoveda' }, 'Enter = 1 ks · „kód 5“ = 5 ks')),
      $vysledky);
    $seznam = el('div', { class: 'seznam-in' });
    $pata = el('div', { class: 'pata-in' });
    $ramec = el('main', { class: 'ramec' },
      el('aside', { class: 'levy' }, $levySeznam, $naskl),
      el('section', { class: 'plocha' },
        el('div', { class: 'hlavni-hlava' },
          $pruh = el('div', { class: 'pruh' }, el('div', { class: 'sirka' }, $hlava)),   // pruh přes celou šířku v barvě druhu objednávky
          el('div', { class: 'sirka' }, $pridat, $poleZprava)),
        el('div', { class: 'seznam', onfocusout: odlozene }, el('div', { class: 'sirka' }, $seznam)),
        el('div', { class: 'pata' }, el('div', { class: 'sirka' }, $pata))));
    napln($appka, el('div', { class: 'obrazovka' }, el('header', { class: 'lista' }, hlavicka(), $ucet), $upo, $ramec));
  }
  // klik mimo pole a výsledky hledání → výsledky schovat (text v poli zůstane)
  document.addEventListener('mousedown', (e) => {
    if ($pridat && S.vysledky != null && !S.skryteVysledky && !$pridat.contains(e.target)) { S.skryteVysledky = true; kresliVysledky(); }
  });
  // píše zrovna někdo do políčka s počtem nebo „pro koho“? Pak nepřekreslovat pod rukama.
  function pise() {
    const a = document.activeElement;
    return ukladaSe > 0 || (!!a && a.tagName === 'INPUT' && (a.type === 'number' || a.classList.contains('zak')) && ($seznam.contains(a) || $vysledky.contains(a)));
  }

  function vykresli() {
    if (!S.prehled) return;
    S.odlozeno = pise() || !$okno.hidden;
    kresliUcet(); kresliUpozorneni();
    if (!(document.activeElement && $levySeznam.contains(document.activeElement) && document.activeElement.type === 'search')) kresliLevy();   // do hledání v archivu se právě píše
    kresliNaskladneno(); kresliHlavu(); kresliPatu();
    if (!S.odlozeno) { kresliVysledky(); kresliSeznam(); }
  }

  const vybranaObj = () => (S.prehled && S.prehled.objednavky.find((o) => o.id === S.vybrana)) || null;
  const jeUpravitelna = (o) => !!o && (o.stav === 'otevrena' || o.stav === 'odeslano');   // i v archivu (majitel 5. 12.)
  const upravitelnaVybrana = () => { const o = vybranaObj(); return jeUpravitelna(o) ? o : null; };

  /* ---------- ikony (jednoduché, černobílé) ---------- */
  const kruh = (x, y, r) => 'M' + (x - r) + ' ' + y + 'a' + r + ' ' + r + ' 0 1 0 ' + 2 * r + ' 0a' + r + ' ' + r + ' 0 1 0 ' + -2 * r + ' 0';
  const IKONY = {
    stroje: 'M3 6.5h11a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H3zM16 8.2h2.5M18.5 7.4v3.2M18.5 9h3M6.5 11.5 5.5 19a1 1 0 0 0 1 1h3.2a1 1 0 0 0 1-.9l.8-7.6M5.6 15.5h5.2',
    vrtaky: 'M3 21l3.5-3.5M6.5 17.5l2-2 9-9L21 3l-3.5 4.5-9 9zM10 14l2.5-1M12.5 11.5l2.5-1M15 9l2-1',
    acc: kruh(12, 12, 8.5) + kruh(12, 12, 2.2) + 'M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6',
    rucni: 'M4 20l8.5-8.5M10.5 8.5l4-4 5 5-4 4zM12.5 6.5l5 5',
    packout: 'M3 8h18v12H3zM9 8V5.5h6V8M3 12.5h18M10.5 12.5v2h3v-2',
    obleceni: 'M8 4 3.5 6.5 5 11l2-.8V20h10v-9.8l2 .8 1.5-4.5L16 4a4 4 0 0 1-8 0z',
    ochranky: 'M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z',
    obecna: 'M9 3.5h6v3H9zM7.5 5H5.5v15.5h13V5h-2M8.5 11h7M8.5 15h7',
    pohoda: 'M4 12h12M12 7l5 5-5 5M20 4v16',
    excel: 'M5.5 3h13A1.5 1.5 0 0 1 20 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3zM4 9h16M4 15h16M10 3v18',
    xml: 'M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8zM14 3v5h5M10 12.5 8 15l2 2.5M14 12.5l2 2.5-2 2.5',
    hledat: kruh(10.5, 10.5, 6.5) + 'M15.5 15.5l5 5',
    krabice: 'M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9',
    x: 'M7 7l10 10M17 7 7 17',
  };
  const ikona = (jmeno) => { const s = svg(IKONY[jmeno] || IKONY.obecna); s.setAttribute('class', 'ik'); s.setAttribute('aria-hidden', 'true'); return s; };
  // druh objednávky (a tím ikona) podle názvu – ACC, Stroje, Fashion, Ochranky…
  function druh(nazev) {
    const t = J.norm(nazev);
    if (/stroj/.test(t)) return 'stroje';
    if (/acc|prislus/.test(t)) return 'acc';
    if (/vrtak|bity/.test(t)) return 'vrtaky';
    if (/packout|kufr|box/.test(t)) return 'packout';
    if (/fashion|obleceni|tric|mikin|bund|kalhot|cepic/.test(t)) return 'obleceni';
    if (/ochran|oop|rukavic|bryl|helm/.test(t)) return 'ochranky';
    if (/rucni/.test(t)) return 'rucni';
    return 'obecna';
  }

  /* ---------- horní lišta a upozornění ---------- */
  function kresliUcet() {
    const m = S.prehled.pomocnik || {}, ted = new Date(S.prehled.ted);
    napln($ucet,
      el('span', { class: 'sklad-info' }, m.posledni_nacteni
        ? 'Sklad z Pohody načten ' + J.kdy(m.posledni_nacteni, ted) + (m.nacteni_zdroj === 'export z Pohody' ? ' (z exportu)' : '')
        : 'Sklad z Pohody zatím nebyl načten'),
      m.tep ? (m.zadost_nacist && ted - new Date(m.zadost_nacist) < 600000 ? el('span', { class: 'slabe' }, 'čeká se na načtení…')
        : btn('Načíst teď', () => akce(() => SB.rpc('nakup_nacist_ted'), 'Pomocník Pohoda si žádosti všimne do pár minut.'), 'maly')) : null,
      el('span', { class: 'ja' }, el('span', { class: 'avatar' }, String(S.ja.jmeno || '?').trim().charAt(0).toUpperCase()),
        el('b', null, S.ja.jmeno), S.ja.admin ? ' · správce' : null),
      S.ja.overeny ? null : btn(S.ja.heslo2 && !S.ja.odemceno ? 'Odemknout ceny' : 'Druhé heslo', oknoHeslo2, 'maly'),
      S.ja.admin ? btn('Nastavení', oknoNastaveni, 'tichy') : null,
      btn('Odhlásit', async () => { await SB.odhlas(); obrazPrihlaseni(); }, 'tichy'));
  }

  function kresliUpozorneni() {
    const u = [], m = S.prehled.pomocnik || {}, ted = new Date(S.prehled.ted);
    if (S.chybaSpojeni) u.push(el('div', { class: 'poznamka chyba' }, 'Nejde načíst data: ' + S.chybaSpojeni + ' Zkouším to znovu každou půlminutu.'));
    if (m.tep) {
      const min = (ted - new Date(m.tep)) / 60000, hm = ted.getHours() * 60 + ted.getMinutes();
      if (min > 10 && hm >= 7 * 60 && hm <= 23 * 60 + 55) u.push(el('div', { class: 'poznamka chyba' }, 'Pomocník Pohoda neběží od ' + J.kdy(m.tep, ted) + ' – sklad se nenačítá a objednávky se samy do Pohody neposílají.'));
      if (m.posledni_chyba && S.ja.admin && ted - new Date(m.chyba_at) < 86400000) u.push(el('div', { class: 'poznamka' }, 'Poslední chyba pomocníka (' + J.kdy(m.chyba_at, ted) + '): ' + m.posledni_chyba));
    }
    if (!S.ja.overeny) {
      const ja = S.ja;
      u.push(el('div', { class: 'poznamka pozor' },
        !ja.heslo2 ? ['Nákupní ceny a údaje zákazníků jsou schované za druhým heslem. ', btn('Nastavit druhé heslo', oknoHeslo2, 'maly')]
          : !ja.odemceno ? ['Nákupní ceny a údaje zákazníků jsou zamčené. ', btn('Odemknout druhým heslem', oknoHeslo2, 'maly')]
            : 'Druhé heslo máš. Nákupní ceny a údaje zákazníků se ti ukážou, až tě správce potvrdí (Nastavení → Uživatelé).'));
    }
    napln($upo, u);
  }

  /* ---------- levé menu ---------- */
  function kresliLevy() {
    const p = S.prehled, podle = {};
    for (const x of p.polozky) {
      const s = podle[x.objednavka_id] || (podle[x.objednavka_id] = { pocet: 0, kdy: '', kdo: '' });
      s.pocet++;
      if (x.kdy > s.kdy) { s.kdy = x.kdy; s.kdo = x.kdo || ''; }
    }
    const radek = (o) => {
      const s = podle[o.id] || { pocet: 0, kdo: '' };
      let pod;
      if (o.stav === 'otevrena') pod = [s.pocet ? s.kdo : 'zatím prázdná', J.den(o.zalozeno).replace(/ \d{4}$/, '')].filter(Boolean).join(' · ');
      else if (o.stav === 'ceka') pod = o.chyba ? 'chyba odeslání – otevři' : (o.odesila_od ? 'odesílá se do Pohody…' : 'čeká na Pohodu');
      else pod = (o.cislo_pohoda ? 'č. ' + o.cislo_pohoda : (o.rucne ? 'uzavřeno' : 'odesláno')) + ' · ' + J.den(o.odeslano || o.uzavreno);
      return el('button', { class: 'obj' + (o.id === S.vybrana ? ' vybrano' : ''), type: 'button', onclick: () => vyber(o.id), title: o.nazev },
        el('span', { class: 'ikona d-' + druh(o.nazev) }, ikona(druh(o.nazev))),
        el('b', null, o.nazev),
        el('small', { class: o.stav === 'ceka' ? (o.chyba ? 'cer' : 'zlu') : '' }, pod),
        el('span', { class: 'pocet' }, s.pocet || ''));
    };
    const otevrene = p.objednavky.filter((o) => o.stav === 'otevrena').reverse();
    const cekaji = p.objednavky.filter((o) => o.stav === 'ceka');
    let archiv = p.objednavky.filter((o) => o.stav === 'odeslano');
    const q = J.norm(S.archiv);
    if (q) archiv = archiv.filter((o) => J.norm(o.nazev + ' ' + (o.cislo_pohoda || '') + ' ' + J.den(o.odeslano || o.uzavreno)).indexOf(q) >= 0);
    const hledatArchiv = el('input', { type: 'search', class: 'hledat-archiv', placeholder: 'Hledat v archivu', value: S.archiv,
      oninput: (e) => { S.archiv = e.target.value; kresliLevy(); const i = $levySeznam.querySelector('input[type=search]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } });
    napln($levySeznam,
      el('button', { class: 'btn nova', type: 'button', onclick: oknoNova }, '+ Nová objednávka'),
      el('div', { class: 'oddil' }, 'Otevřené'),
      otevrene.length ? otevrene.map(radek) : el('div', { class: 'prazdno' }, 'Žádná – založ novou.'),
      cekaji.length ? [el('div', { class: 'oddil' }, 'Čeká na Pohodu'), cekaji.map(radek)] : null,
      // archiv odsunutý dolů nad Naskladněno, oddělený čarou (majitel 5. 12.: „aktuální a archiv tak blízko je matoucí“)
      el('div', { class: 'archiv-blok' },
        el('div', { class: 'oddil' }, 'Archiv'),
        p.objednavky.some((o) => o.stav === 'odeslano') ? hledatArchiv : null,
        archiv.length ? archiv.slice(0, 40).map(radek) : el('div', { class: 'prazdno' }, q ? 'Nic nenalezeno.' : 'Zatím nic uzavřeného.'),
        archiv.length > 40 ? el('div', { class: 'prazdno' }, 'a dalších ' + (archiv.length - 40) + ' – zpřesni hledání') : null));
  }

  // Naskladněno: modře vlevo dole, posledních 6 (zákazníci jen pro odemčeného člena)
  const kdoZakaznik = (k) => k.jmeno || (k.eshop ? 'e-shop ' + k.eshop : '') || k.telefon || k.email || '–';
  function kresliNaskladneno() {
    const n = Number(S.prehled.naskladneno) || 0;
    const sez = S.ja.overeny ? (S.naskladneno || []).slice(0, 6) : [];
    napln($naskl, el('button', { class: 'naskl' + (n ? '' : ' nic'), type: 'button', onclick: oknoNaskladneno },
      el('span', { class: 'naskl-hlava' }, ikona('krabice'), 'Naskladněno', el('b', null, n)),
      !n ? el('span', { class: 'naskl-pod' }, 'Teď nic nečeká.')
        : !S.ja.overeny ? el('span', { class: 'naskl-pod' }, 'Pro koho uvidíš po odemknutí druhým heslem.')
          : [el('span', { class: 'naskl-seznam' }, sez.map((k) => el('span', { class: 'naskl-r' },
              el('span', { class: 'kdo' }, kdoZakaznik(k)), el('span', { class: 'co' }, J.ks(k.kusu) + ' · ' + String(k.nazev || k.kod).replace(/^Milwaukee\s+/i, ''))))),
            el('span', { class: 'naskl-pod' }, n > sez.length ? 'Zobrazit všech ' + n + ' →' : 'Otevřít a vyřídit →')]));
  }

  async function vyber(id) {
    S.vybrana = id; S.detail = null; S.odlozeno = false; S.otisk = null;
    vykresli();
    await nacti();
  }

  function oknoNova() {
    const vlastni = el('input', { type: 'text', maxlength: '60', placeholder: 'vlastní název' });
    const zaloz = async (nazev) => {
      nazev = String(nazev || '').trim();
      if (!nazev) { vlastni.focus(); return; }
      zavri();
      const r = await akce(() => SB.rpc('nakup_nova', { p_nazev: nazev }), 'Objednávka „' + nazev + '“ založena.');
      if (r && r.id) vyber(r.id);
    };
    okno('Nová objednávka', [
      el('p', { class: 'male' }, 'Vyber druh, nebo napiš vlastní název. Ikona se pozná podle názvu. Stejný název může mít víc objednávek – rozliší je datum založení.'),
      el('div', { class: 'druhy' }, (S.prehled.nazvy || []).map((n) => el('button', { class: 'druh', type: 'button', onclick: () => zaloz(n) }, el('span', { class: 'druh-ik d-' + druh(n) }, ikona(druh(n))), el('span', null, n)))),
      el('form', { class: 'radek', onsubmit: (e) => { e.preventDefault(); zaloz(vlastni.value); } }, vlastni, el('button', { class: 'btn hlavni', type: 'submit' }, 'Založit'))]);
  }

  /* ---------- přidávání: jedno pole pro čtečku i hledání ---------- */
  // „Už objednáno 3 kusy – ACC (Petr)“ napříč otevřenými objednávkami
  function uzObjednano(kod) {
    const nazvy = {};
    S.prehled.objednavky.forEach((o) => { if (o.stav === 'otevrena') nazvy[o.id] = o.nazev; });
    return S.prehled.polozky.filter((x) => x.kod === kod && nazvy[x.objednavka_id])
      .map((x) => J.ks(x.mnozstvi) + ' – ' + nazvy[x.objednavka_id] + (x.pridal_jmeno ? ' (' + x.pridal_jmeno + ')' : ''));
  }

  async function pridej1(kod, mnozstvi, volnyNazev) {
    const o = upravitelnaVybrana();
    if (!o) { hlaska('Nejdřív vlevo vyber objednávku.', true); return null; }
    try {
      const r = await SB.rpc('nakup_pridat', { p_objednavka: o.id, p_kod: kod, p_mnozstvi: mnozstvi, p_volny_nazev: volnyNazev || null });
      if (r && !r.nenalezeno) nacti();
      return r;
    } catch (e) { hlaska(e.message, true); return null; }
  }

  // Enter: kód / EAN (+ mezera a počet) jako dřív – čtečka pípá rychle za sebou, pole se hned vyprázdní a požadavky jdou popořadě.
  // Když hledání napsaného textu našlo právě jeden výrobek, přidá se ten.
  let frontaRychle = Promise.resolve();
  function rychleZadani() {
    const text = $pole.value, z = J.rozeberRychle(text);
    if (!z) return;
    if (!(z.mnozstvi >= 1 && z.mnozstvi <= 100000)) { pridatZprava('chyba', 'Počet kusů musí být 1 až 100 000.'); return; }
    const jediny = S.vysledky && S.vysledky.length === 1 && S.vysledkyPro === text ? S.vysledky[0] : null;   // jen výsledky přesně k napsanému textu
    $pole.value = '';
    zrusHledani();
    frontaRychle = frontaRychle.then(() => rychle1(jediny ? { kod: jediny.kod, mnozstvi: z.mnozstvi } : z, text));
  }
  async function rychle1(z, text) {
    const vrat = () => { if (!$pole.value) { $pole.value = text; $pole.select(); priHledani(text); } };   // vrátí napsané, jen když mezitím nepíšeš další
    const r = await pridej1(z.kod, z.mnozstvi);
    if (!r) { vrat(); return; }
    if (r.nenalezeno) {
      pridatZprava('pozor', 'Kód „' + z.kod + '“ v katalogu Milwaukee z Pohody není. Vyber výrobek z nabídky pod polem, nebo ho přidej jako volnou položku.',
        btn('Přidat jako volnou položku', () => oknoVolna(z.kod, z.mnozstvi), 'maly'));
      vrat();
      return;
    }
    pridatZprava('ok', 'Přidáno ' + J.ks(r.pridano) + ': ' + r.kod + ' ' + r.nazev + (r.celkem > r.pridano ? ' – v objednávce teď ' + J.ks(r.celkem) : '') + '.');
  }
  let casZpravy = null;
  function pridatZprava(typ, text, tlacitko) {
    napln($poleZprava, el('div', { class: 'poznamka ' + typ }, text, tlacitko ? [' ', tlacitko] : null));
    clearTimeout(casZpravy);
    if (typ === 'ok') casZpravy = setTimeout(() => napln($poleZprava), 6000);
  }

  function oknoVolna(kod, mnozstvi) {
    const k = el('input', { type: 'text', maxlength: '64', value: kod || '', required: true });
    const n = el('input', { type: 'text', maxlength: '200', required: true });
    const m = el('input', { type: 'number', class: 'pocet', min: '1', max: '100000', value: mnozstvi || 1, required: true });
    okno('Volná položka', el('form', { onsubmit: async (e) => {
      e.preventDefault();
      const r = await pridej1(k.value.trim(), parseInt(m.value, 10) || 1, n.value.trim());
      if (r && !r.nenalezeno) { zavri(); $pole.value = ''; zrusHledani(); pridatZprava('ok', 'Přidáno ' + J.ks(r.pridano) + ': ' + r.kod + ' ' + r.nazev + (r.volna ? ' (není v Pohodě).' : '.')); }
    } },
      el('p', { class: 'male' }, 'Artikl, který v Pohodě nemá kartu. V objednávce bude označený „není v Pohodě“ a do Pohody půjde jako textový řádek s kódem.'),
      el('label', { class: 'pole' }, 'Kód', k),
      el('label', { class: 'pole' }, 'Název', n),
      el('label', { class: 'pole' }, 'Počet kusů', m),
      el('div', { class: 'okno-pata' }, btn('Zpět', zavri), el('button', { class: 'btn hlavni', type: 'submit' }, 'Přidat'))));
    if (kod) n.focus();
  }

  let casHledani = null;
  function zrusHledani() { clearTimeout(casHledani); S.cisloHledani++; S.hledani = ''; S.vysledky = S.vysledkyPro = null; kresliVysledky(); }
  function priHledani(q) {
    S.hledani = q; S.vysledkyPro = null;   // staré výsledky už k textu nepatří
    clearTimeout(casHledani);
    if (J.norm(q).length < 2) { S.cisloHledani++; S.vysledky = null; kresliVysledky(); return; }
    casHledani = setTimeout(hledej, 110);
  }
  async function hledej() {
    const c = ++S.cisloHledani, q = S.hledani;
    try {
      const v = await SB.rpc('nakup_hledej', { p_q: q });
      if (c !== S.cisloHledani) return;
      S.vysledky = v || []; S.vysledkyPro = q;
    } catch (e) {
      if (c !== S.cisloHledani) return;
      S.vysledky = []; S.vysledkyPro = null; hlaska(e.message, true);
    }
    kresliVysledky();
  }

  function obrazek(kod, zKatalogu) {
    const u = J.fotka(kod, zKatalogu);
    if (!u) return el('div', { class: 'fotka-neni' });
    // fotky Milwaukee občas napoprvé nenaběhnou – jednou to zkusit znovu, teprve pak prázdný rámeček
    let znovu = false;
    return el('img', { class: 'fotka', src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer',
      onload: (e) => e.target.classList.remove('znovu'),
      onerror: (e) => {
        const img = e.target;
        if (!znovu) { znovu = true; img.classList.add('znovu'); setTimeout(() => { img.src = u + (u.indexOf('?') < 0 ? '?' : '&') + 'z=1'; }, 1500); return; }
        img.replaceWith(el('div', { class: 'fotka-neni' }));
      } });
  }
  // rámeček stejné výšky: popisek vlevo, číslo vpravo
  const ramek = (popis, hodnota, trida, title) => el('span', { class: 'ramek' + (trida ? ' ' + trida : ''), title: title || null }, el('span', null, popis), hodnota != null ? el('b', null, hodnota) : null);
  const ramkySkladu = (stav, objednano) => [
    ramek('Skladem', J.mnoz(stav || 0), Number(stav) > 0 ? 'zel' : 'ne'),
    ramek('Objednáno', Number(objednano) > 0 ? J.mnoz(objednano) : '–', null, Number(objednano) > 0 ? 'V Pohodě už objednáno u dodavatele ' + J.mnoz(objednano) + ' ks' : null)];
  // „Naposled zakoupeno“ jen ze skutečných příjemek (pohyby); „Ceníková“ = Prodejní z karty (ceník Milwaukee bez DPH)
  function naposledCena(c) {
    if (!S.ja.ceny) return null;
    return c && c.zdroj === 'pohyby' && c.posledni_cena != null
      ? [el('b', null, J.kc(c.posledni_cena)), c.posledni_datum ? el('small', null, J.den(c.posledni_datum)) : null]
      : el('span', { class: 'slabe' }, '–');
  }
  function cenikCena(c) {
    if (!S.ja.ceny) return null;
    // „Ceníková cena“ = Prodejní z karty v Pohodě bez DPH (ceník Milwaukee, majitel 5. 12.) – jen k zobrazení; součet a XML jsou v nákupních
    return c && c.prodejni != null ? [el('b', null, J.kc(c.prodejni)), el('small', null, 'bez DPH')]
      : el('span', { class: 'slabe' }, c ? '–' : 'není v Pohodě');
  }

  function kresliVysledky() {
    $vysledky.hidden = S.vysledky == null || !!S.skryteVysledky;
    if (S.vysledky == null) { napln($vysledky); return; }
    if (!S.vysledky.length) { napln($vysledky, el('div', { class: 'vysl-prazdno' }, 'Nic nenalezeno. Zkus jiné slovo. Kód, který v Pohodě není, přidáš Enterem jako volnou položku.')); return; }
    const muze = !!upravitelnaVybrana();
    napln($vysledky, S.vysledky.map((v) => {
      const pocet = el('input', { type: 'number', class: 'pocet', min: '1', max: '100000', value: '1', 'aria-label': 'Počet kusů' });
      const pridat = async () => {
        const n = parseInt(pocet.value, 10);
        if (!(n >= 1)) { pocet.focus(); return; }
        const r = await pridej1(v.kod, n);
        if (r && !r.nenalezeno) { pocet.value = '1'; pocet.blur(); pridatZprava('ok', 'Přidáno ' + J.ks(r.pridano) + ': ' + r.kod + ' ' + r.nazev + (r.celkem > r.pridano ? ' – v objednávce teď ' + J.ks(r.celkem) : '') + '.'); }
      };
      pocet.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pridat(); } });
      const uz = uzObjednano(v.kod);
      return el('div', { class: 'vysledek' },
        obrazek(v.kod, v.fotka),
        el('div', { class: 'vyr' },
          el('div', { class: 'r1' }, el('span', { class: 'kod' }, v.kod), v.ean ? ' · EAN ' + v.ean : ''),
          el('div', { class: 'nazev', title: v.nazev }, v.nazev),
          uz.length ? el('div', { class: 'uz' }, 'Už objednáno ' + uz.join('; ')) : null),
        ramkySkladu(v.stav, v.objednano)[0],
        el('div', { class: 'cena p' }, cenikCena(v)),
        pocet,
        el('button', { class: 'btn hlavni', type: 'button', disabled: !muze, onclick: pridat }, 'Přidat'));
    }));
  }

  /* ---------- vybraná objednávka ---------- */
  function soucty(d) {
    const ceny = {};
    d.ceny.forEach((c) => { ceny[c.kod] = c; });
    let soucet = 0, bezCeny = 0, kusu = 0;
    d.polozky.forEach((p) => {
      const cena = J.cenaNakupu(ceny[p.kod]);
      kusu += p.mnozstvi;
      if (cena != null) soucet += cena * p.mnozstvi; else bezCeny++;
    });
    return { soucet, bezCeny, kusu };
  }

  function kresliHlavu() {
    const o = vybranaObj(), d = S.detail, ted = S.prehled.ted;
    const muze = !!upravitelnaVybrana();
    $pole.disabled = !muze;
    $pole.placeholder = muze ? 'Přidat výrobek – pípni čtečkou, nebo napiš kód, EAN či název'
      : o ? 'Objednávka čeká na Pohodu – teď do ní přidávat nejde' : 'Nejdřív vlevo vyber objednávku, nebo založ novou';
    $pruh.className = o ? 'pruh barevny d-' + druh(o.nazev) : 'pruh';
    if (!o) { napln($hlava, el('div', { class: 'titul' }, el('h1', null, 'Vyber objednávku'), el('div', { class: 'meta' }, 'Vlevo vyber objednávku, nebo založ novou.'))); return; }
    const admin = S.ja.admin;
    const meta = o.stav === 'otevrena' ? 'Založil ' + (o.zalozil_jmeno || o.zalozil) + ' ' + J.kdy(o.zalozeno, ted)
      : o.stav === 'ceka' ? 'Uzavřel ' + (o.uzavrel_jmeno || o.uzavrel) + ' ' + J.kdy(o.uzavreno, ted)
        : (o.cislo_pohoda ? 'Číslo z Pohody ' + o.cislo_pohoda : (o.rucne ? 'Uzavřeno' : 'Odesláno')) + ' · ' + J.den(o.odeslano || o.uzavreno);
    const stav = o.stav === 'otevrena' ? el('span', { class: 'stav-obj zel' }, 'Otevřená')
      : o.stav === 'ceka' ? el('span', { class: 'stav-obj zlu' }, 'Čeká na Pohodu') : el('span', { class: 'stav-obj' }, 'V archivu');
    const s = o.stav !== 'otevrena' && d && d.polozky.length;
    napln($hlava,
      el('span', { class: 'velka-ikona' }, ikona(druh(o.nazev))),
      el('div', { class: 'titul' }, el('h1', null, o.nazev), el('div', { class: 'meta' }, meta)),
      stav,
      el('span', { class: 'mezera' }),
      s ? btn('Excel pro dodavatele', () => excel(o, d)) : null,
      s ? btn('Stáhnout XML', async () => {
        if (o.stav !== 'odeslano' || await potvrd('Stáhnout XML znovu?', el('p', null, 'Objednávka už je v archivu. Když XML znovu naimportuješ do Pohody, vznikne tam druhá celá objednávka. Na doplněné kusy raději založ novou objednávku.'), 'Stáhnout')) stahniXml(o, d);
      }) : null,
      o.stav !== 'otevrena' && admin ? btn('Zkopírovat do nové', async () => {
        const r = await akce(() => SB.rpc('nakup_kopirovat', { p_objednavka: o.id }), 'Kopie založena mezi otevřenými.');
        if (r && r.id) vyber(r.id);
      }) : null,
      o.stav === 'odeslano' && admin ? btn('Smazat objednávku', async () => {
        if (await potvrd('Smazat objednávku „' + o.nazev + '“?', el('p', null, 'Zmizí z archivu i z Naskladněno. V Pohodě zůstane, jak je. Nic se nemaže natrvalo – v databázi zůstane i s historií.'), 'Smazat objednávku'))
          akce(() => SB.rpc('nakup_zrusit', { p_objednavka: o.id }), 'Objednávka smazána z archivu.');
      }, 'smazat-obj') : null,
      btn('Historie', () => { if (S.detail) oknoHistorie(o, S.detail); }, null));
  }

  // poznámky nad seznamem: archiv, čekání na Pohodu (stav pomocníka, ruční založení, vrácení)
  function infoObjednavky(o) {
    const info = [], admin = S.ja.admin;
    if (o.stav === 'odeslano') info.push(el('div', { class: 'poznamka' }, 'Objednávka je v archivu. Artikly, počty i pro koho jde dál upravovat – do Pohody se ale změny samy nepropíšou.'));
    if (o.stav === 'ceka') {
      const odesilani = S.prehled.pomocnik && S.prehled.pomocnik.odesilat;
      // pomocník se 20 minut neozval s výsledkem → odesílání se bere jako zaseklé (stejná hranice je v databázi)
      const zaseklo = !!o.odesila_od && !o.chyba && new Date(S.prehled.ted) - new Date(o.odesila_od) > 20 * 60000;
      const bezi = !!o.odesila_od && !o.chyba && !zaseklo;
      if (o.chyba) info.push(el('div', { class: 'poznamka chyba' }, 'Pohoda objednávku nezaložila: ' + o.chyba, el('br'),
        admin ? btn('Zkusit znovu', () => akce(() => SB.rpc('nakup_znovu', { p_objednavka: o.id }), 'Pomocník to zkusí znovu do pár minut.'), 'maly') : null));
      else if (o.odesila_od) info.push(el('div', { class: 'poznamka pozor' }, 'Pomocník Pohoda objednávku odesílá od ' + J.kdy(o.odesila_od, S.prehled.ted) + '. ' + (zaseklo
        ? 'Trvá to moc dlouho. Podívej se v Pohodě do agendy Vydané objednávky: když tam objednávka je, označ ji jako založenou; když není, dej Zkusit znovu.'
        : 'Chvíli počkej, výsledek se tu ukáže sám. Dokud odesílání běží, nejde objednávku poslat znovu ani vrátit – v Pohodě by mohla vzniknout dvakrát.'),
        el('br'), admin && zaseklo ? btn('Zkusit znovu', () => akce(() => SB.rpc('nakup_znovu', { p_objednavka: o.id }), 'Pomocník to zkusí znovu do pár minut.'), 'maly') : null));
      else info.push(el('div', { class: 'poznamka' }, odesilani
        ? 'Objednávka čeká – Pomocník Pohoda ji do pár minut založí v Pohodě a zapíše sem její číslo. Když Mac s pomocníkem nebo VPN neběží, nic se neztratí; jde i stáhnout XML a naimportovat ručně.'
        : 'Automatické odesílání do Pohody zatím není zapnuté. Stáhni XML, v Pohodě dej Soubor → Datová komunikace → XML import, a pak objednávku označ jako založenou.'));
      if (admin && !bezi) info.push(el('div', { class: 'radek' },
        btn('Označit jako založenou v Pohodě', () => oknoRucne(o), 'maly'),
        o.odesila_od && !o.chyba ? null : btn('Vrátit mezi otevřené', () => akce(() => SB.rpc('nakup_vratit', { p_objednavka: o.id }), 'Objednávka je zpět mezi otevřenými.'), 'maly')));
    }
    return info;
  }

  function kresliSeznam() {
    const o = vybranaObj(), d = S.detail;
    if (!o) { napln($seznam, el('div', { class: 'poznamka' }, 'Tady uvidíš vybranou objednávku: položky, počty, kdo co přidal a pro koho.')); return; }
    if (!d) { napln($seznam, el('p', { class: 'cekani' }, 'Načítám objednávku…')); return; }
    const upravit = jeUpravitelna(o), ted = S.prehled.ted;
    const ceny = {}, kat = {}, proKoho = {}, pridali = {}, naposled = {};
    d.ceny.forEach((c) => { ceny[c.kod] = c; });
    d.katalog.forEach((k) => { kat[k.kod] = k; });
    d.pro_koho.forEach((k) => { (proKoho[k.polozka_id] = proKoho[k.polozka_id] || []).push(k); });
    d.historie.forEach((h) => {
      if (h.akce !== 'pridal' || !h.polozka_id) return;
      const p = pridali[h.polozka_id] || (pridali[h.polozka_id] = {});
      p[h.kdo_jmeno || h.kdo] = (p[h.kdo_jmeno || h.kdo] || 0) + (h.kusu || 0);
      if (!(naposled[h.polozka_id] > h.kdy)) naposled[h.polozka_id] = h.kdy;
    });
    // naposledy přidané nahoře (podle posledního „přidal“ v historii – změna počtu tlačítky +/− položkou nehýbe)
    const poradi = d.polozky.slice().sort((a, b) => String(naposled[b.id] || b.pridano).localeCompare(String(naposled[a.id] || a.pridano)));
    const radky = poradi.map((p) => {
      const c = ceny[p.kod], k = kat[p.kod], zak = proKohoPole(p, proKoho[p.id] || [], upravit);
      const cena = J.cenaNakupu(c);
      const kdo = Object.keys(pridali[p.id] || {});
      const kdoText = kdo.length > 1 ? kdo.map((j) => j + ' ' + pridali[p.id][j] + ' ks').join(', ') : (p.pridal_jmeno || p.pridal);
      const o1 = (n) => akce(() => SB.rpc('nakup_mnozstvi', { p_polozka: p.id, p_o_kolik: n }));
      const pocet = el('input', { type: 'number', min: '1', max: '100000', value: p.mnozstvi, 'aria-label': 'Počet kusů',
        onchange: (e) => { const n = parseInt(e.target.value, 10); if (n >= 1 && n !== p.mnozstvi) akce(() => SB.rpc('nakup_mnozstvi', { p_polozka: p.id, p_nove: n })); else e.target.value = p.mnozstvi; },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
      return el('div', { class: 'mrizka polozka' },
        el('div', { class: 'p-foto' }, obrazek(p.kod, k && k.fotka)),
        el('div', { class: 'vyr' },
          el('div', { class: 'r1' }, el('span', { class: 'kod' }, p.kod), ' · Přidal ' + kdoText + ' · ' + J.kdy(p.pridano, ted)),
          el('div', { class: 'nazev', title: p.nazev }, p.nazev)),
        el('div', { class: 'cena p' }, naposledCena(c)),
        el('div', { class: 'cena p' }, cenikCena(c)),
        upravit
          ? el('span', { class: 'kroky' }, el('button', { type: 'button', disabled: p.mnozstvi <= 1, 'aria-label': 'Ubrat', onclick: () => o1(-1) }, '−'), pocet,
              el('button', { type: 'button', 'aria-label': 'Přidat', onclick: () => o1(1) }, '+'))
          : el('b', { class: 'ks-pevne' }, J.ks(p.mnozstvi)),
        el('div', { class: 'celkem-r p' }, S.ja.ceny ? (cena != null ? [el('b', null, J.kc(cena * p.mnozstvi)), el('small', null, p.mnozstvi + ' × ' + J.kc(cena))]
          : el('small', null, 'bez nákupní ceny')) : null),
        upravit ? el('button', { class: 'smazat', type: 'button', title: 'Smazat položku', 'aria-label': 'Smazat položku', onclick: async () => {
          if (await potvrd('Smazat položku?', el('p', null, p.kod + ' ' + p.nazev + ' (' + J.ks(p.mnozstvi) + '). V historii objednávky zůstane zapsáno, kdo ji smazal.'), 'Smazat')) akce(() => SB.rpc('nakup_smazat', { p_polozka: p.id }), 'Položka smazána.');
        } }, ikona('x')) : el('span'),
        el('div', { class: 'radek2' },
          p.volna ? [ramek('Není v Pohodě', null, 'zlu'), el('span')] : k ? ramkySkladu(k.stav, k.objednano) : [ramek('Už není v katalogu', null, 'sede'), el('span')],
          zak.pole),
        zak.navic ? el('div', { class: 'radek3' }, zak.navic) : null);
    });
    const hlavicka = el('div', { class: 'mrizka hlavicka-sez' }, el('span'), el('span', null, 'Výrobek · nejnovější nahoře'),
      el('span', { class: 'p' }, S.ja.ceny ? 'Naposled zakoupeno' : ''), el('span', { class: 'p' }, S.ja.ceny ? 'Ceníková cena' : ''), el('span', { class: 's' }, 'Počet'), el('span', { class: 'p' }, S.ja.ceny ? 'Celkem' : ''), el('span'));
    napln($seznam, infoObjednavky(o),
      radky.length ? [hlavicka, radky] : el('div', { class: 'poznamka' }, 'Objednávka je zatím prázdná. Přidej první výrobek polem nahoře – pípni čtečkou, nebo napiš kód či název.'));
  }

  function kresliPatu() {
    const o = vybranaObj(), d = S.detail;
    if (!o || !d) { napln($pata); return; }
    const t = soucty(d), otevrena = o.stav === 'otevrena', admin = S.ja.admin, upravit = jeUpravitelna(o);
    napln($pata,
      el('div', { class: 'soucet' },
        el('span', null, polozek(d.polozky.length) + ' · ' + J.ks(t.kusu) + (S.ja.ceny ? ' · v nákupních cenách' : '')),
        S.ja.ceny ? el('b', null, J.kc(t.soucet), t.bezCeny ? el('small', null, ' (' + t.bezCeny + '× bez ceny)') : null) : null),
      el('span', { class: 'mezera' }),
      upravit ? el('span', { class: 'samo' }, 'Všechno se ukládá samo.') : null,
      upravit ? el('button', { class: 'btn velke modre', type: 'button', onclick: () => ulozitNeuzavirat(o) }, otevrena ? 'Uložit a neuzavírat' : 'Uložit') : null,
      otevrena && admin ? el('button', { class: 'btn velke hlavni', type: 'button', onclick: () => oknoUkoncit(o, d) }, 'Ukončit objednávku…') : null,
      otevrena && !admin ? el('span', { class: 'samo' }, 'Ukončit ji smí jen správce.') : null);
  }

  // „Uložit a neuzavírat“: všechno se ukládá samo – tlačítko jen dopíše rozepsané políčko, počká na uložení a potvrdí to.
  async function ulozitNeuzavirat(o) {
    const a = document.activeElement;
    if (a && $seznam.contains(a)) a.blur();
    $seznam.querySelectorAll('.zak-pole').forEach((r) => { const i = r.querySelector('input.zak:not([disabled])'); if (i) i.dispatchEvent(new Event('change')); });   // rozepsané „pro koho“ uložit hned (nečekat 0,9 s); beze změny se nic neposílá
    await new Promise((r) => setTimeout(r, 0));   // ať se rozběhne uložení spuštěné opuštěním políčka
    for (let i = 0; i < 100 && (ukladaSe > 0 || bezi > 0); i++) await new Promise((r) => setTimeout(r, 100));
    const chyba = ukladaSe > 0 || bezi > 0 || chybUlozeni > 0 || $seznam.querySelector('.ulozeno.chyba');
    chybUlozeni = 0;
    if (chyba) { hlaska('Něco se neuložilo – zkontroluj počty a „Pro koho“ u položek a zadej je znovu.', true); return; }
    hlaska('Uloženo. Objednávka „' + o.nazev + '“ zůstává ' + (o.stav === 'otevrena' ? 'otevřená.' : 'v archivu.'));
  }

  function oknoUkoncit(o, d) {
    const t = soucty(d), prazdna = !d.polozky.length, volne = d.polozky.filter((p) => p.volna);
    const odesilani = S.prehled.pomocnik && S.prehled.pomocnik.odesilat;
    const volba = (ik, nadpis, popis, f, hl) => el('button', { class: 'volba' + (hl ? ' hlavni' : ''), type: 'button', disabled: prazdna, onclick: () => { zavri(); f(); } },
      el('span', { class: 'ikona' }, ikona(ik)), el('span', null, el('b', null, nadpis), el('small', null, popis)));
    okno('Ukončit objednávku „' + o.nazev + '“', [
      el('p', { class: 'male' }, prazdna ? 'Objednávka je prázdná – můžeš ji jen zrušit.'
        : polozek(d.polozky.length) + ', ' + J.ks(t.kusu) + (S.ja.ceny ? ', v nákupních cenách ' + J.kc(t.soucet) + (t.bezCeny ? ' (' + polozek(t.bezCeny) + ' bez ceny)' : '') : '') + '. Vyber, jak ji ukončit:'),
      volne.length ? el('div', { class: 'poznamka pozor' }, 'Není v Pohodě (půjde jako textový řádek): ', volne.map((p) => p.kod + ' ' + p.nazev).join('; ')) : null,
      volba('pohoda', 'Odeslat do Pohody', odesilani
        ? 'Pomocník Pohoda ji založí jako vydanou objednávku u ' + C.dodavatel.nazev + ' a zapíše sem číslo. Pak už nejde měnit, dokud nebude v archivu.'
        : 'Automatické odesílání zatím není zapnuté – objednávka počká v „Čeká na Pohodu“, kde stáhneš XML pro ruční import.',
        () => akce(() => SB.rpc('nakup_uzavrit', { p_objednavka: o.id }), 'Objednávka uzavřena.'), true),
      volba('excel', 'Stáhnout Excel pro dodavatele', 'Objednávka se uzavře a přesune do archivu, kde ji jde dál upravovat.', () => uzavriStazenim(o, d, 'excel')),
      volba('xml', 'Stáhnout XML pro Pohodu', 'Na ruční import do Pohody. Objednávka se uzavře a přesune do archivu.', () => uzavriStazenim(o, d, 'xml')),
      el('div', { class: 'okno-pata' },
        el('button', { class: 'odkaz cerveny', type: 'button', onclick: async () => {
          if (await potvrd('Zrušit objednávku „' + o.nazev + '“?', el('p', null, 'Objednávka zmizí ze seznamu. Nic se nemaže – v databázi zůstane i s historií.'), 'Zrušit objednávku')) akce(() => SB.rpc('nakup_zrusit', { p_objednavka: o.id }), 'Objednávka zrušena.');
        } }, 'Zrušit objednávku'),
        el('span', { class: 'mezera' }),
        btn('Zpět, neuzavírat', zavri))]);
  }

  function oknoRucne(o) {
    const c = el('input', { type: 'text', maxlength: '40', placeholder: 'např. 26OV00123 (nepovinné)' });
    okno('Založeno v Pohodě', el('form', { onsubmit: (e) => { e.preventDefault(); zavri(); akce(() => SB.rpc('nakup_rucne', { p_objednavka: o.id, p_cislo: c.value }), 'Objednávka je v archivu.'); } },
      el('p', { class: 'male' }, 'Použij, když jsi XML naimportoval do Pohody ručně. Objednávka se přesune do archivu.'),
      el('label', { class: 'pole' }, 'Číslo objednávky z Pohody', c),
      el('div', { class: 'okno-pata' }, btn('Zpět', zavri), el('button', { class: 'btn hlavni', type: 'submit' }, 'Přesunout do archivu'))));
  }

  function oknoHistorie(o, d) {
    okno('Historie – ' + o.nazev, el('div', { class: 'tabulka' }, el('table', null,
      el('thead', null, el('tr', null, el('th', null, 'Kdy'), el('th', null, 'Kdo'), el('th', null, 'Artikl'), el('th', null, 'Co'))),
      el('tbody', null, d.historie.slice().reverse().map((h) => el('tr', null,
        el('td', { class: 'kdy' }, J.kdy(h.kdy, S.prehled.ted)), el('td', null, h.kdo_jmeno || h.kdo), el('td', { class: 'kod' }, h.kod || ''), el('td', null, h.popis || h.akce)))))), true);
  }

  // Nejdřív uzavřít (zamkne obsah), teprve pak vyrobit soubor – a to z obsahu v okamžiku uzavření.
  // Když uzavření neprojde (jiný správce ji mezitím poslal do Pohody…), nic se nestáhne – v Pohodě nevznikne dvakrát.
  async function uzavriStazenim(o, d, jak) {
    const r = await akce(() => SB.rpc('nakup_archivovat', { p_objednavka: o.id, p_jak: jak }));
    if (!r || !r.polozky) return;
    let d2 = { polozky: r.polozky, ceny: [], pro_koho: [] };
    if (jak === 'xml') {
      try {
        const x = await SB.rpc('nakup_detail', { p_objednavka: o.id });
        const ids = {}; r.polozky.forEach((p) => { ids[p.id] = true; });
        d2 = { polozky: r.polozky, ceny: x.ceny || [], pro_koho: (x.pro_koho || []).filter((k) => ids[k.polozka_id]) };
      } catch (e) { hlaska('Objednávka je v archivu, ale XML se nepodařilo připravit – stáhni ho tam znovu. (' + e.message + ')', true); return; }
    }
    if (jak === 'excel') excel(o, d2); else stahniXml(o, d2);
    hlaska((jak === 'excel' ? 'Excel stažený' : 'XML stažené') + ' – objednávka je v archivu.');
  }

  function excel(o, d) {
    // jen artikl, název a počet – nikdy ceny ani údaje zákazníků (zadání 6 a 16.6)
    const radky = [['Artikl', 'Název', 'Počet kusů']].concat(d.polozky.map((p) => [p.kod, p.nazev, p.mnozstvi]));
    stahni(X.vyrob('Objednávka', radky, [18, 60, 12]), 'objednavka_' + J.doSouboru(o.nazev) + '_' + J.iso(new Date()) + '.xlsx');
  }

  function stahniXml(o, d) {
    const ceny = {};
    d.ceny.forEach((c) => { ceny[c.kod] = J.cenaNakupu(c); });
    const radky = d.pro_koho.map((k) => {
      const p = d.polozky.find((x) => x.id === k.polozka_id);
      return p ? p.kod + ' ' + k.kusu + ' ks: ' + [k.jmeno, k.telefon, k.email, k.eshop ? 'e-shop ' + k.eshop : null, k.poznamka].filter(Boolean).join(', ') : '';
    }).filter(Boolean);
    const text = J.xmlObjednavky({ id: o.id, nazev: o.nazev, datum: J.iso(new Date()),
      poznamka: 'Objednávky V2 – ' + o.nazev + (radky.length ? '\nPro koho:\n' + radky.join('\n') : ''),
      polozky: d.polozky.map((p) => ({ kod: p.kod, nazev: p.nazev, mnozstvi: p.mnozstvi, volna: p.volna, cena: ceny[p.kod] })) });
    stahni(new Blob([text], { type: 'application/xml' }), 'objednavka_' + J.doSouboru(o.nazev) + '_' + J.iso(new Date()) + '.xml');
    if (!S.ja.ceny) hlaska('XML je bez nákupních cen – nemáš je zapnuté.');
  }

  /* ---------- pro koho: 4 políčka přímo v řádku, ukládá se samo (bez potvrzování) ---------- */
  // jméno / firma, e-mail, telefon, objednávka z e-shopu – stačí kterékoli (majitel 5. 12.)
  const POLE_ZAK = [['jmeno', 'Pro koho – jméno / firma', 120, 'text'], ['email', 'E-mail', 120, 'email'], ['telefon', 'Telefon', 40, 'tel'], ['eshop', 'Objednávka z e-shopu', 40, 'text']];
  const textZakaznika = (x) => [x.jmeno, x.telefon, x.email, x.eshop ? 'e-shop ' + x.eshop : null, x.poznamka].filter(Boolean).join(' · ');
  let ukladaSe = 0;   // běžící automatická uložení „pro koho“ – mezitím se nepřekresluje
  const stavZakaznika = (x) => x.stav === 'naskladneno' ? el('span', { class: 'stav-zak zel' }, 'naskladněno') : x.stav === 'vyrizeno' ? el('span', { class: 'stav-zak' }, 'vyřízeno') : null;

  // vrací { pole: políčka do řádku, navic: poznámka a další zákazníci pod řádkem }
  function proKohoPole(p, pk, upravit) {
    if (!S.ja.overeny) return { pole: el('div', { class: 'zak-zamceno' }, pk.length || upravit ? 'Pro koho uvidíš po odemknutí druhým heslem.' : ''), navic: null };
    const prvni = pk[0] || null, dalsi = pk.slice(1);
    let id = prvni ? prvni.id : null, kusu = prvni ? prvni.kusu : null, fronta = Promise.resolve(), cas = null;
    const poznamka = prvni ? prvni.poznamka : null;
    const otiskZ = (x) => JSON.stringify(POLE_ZAK.map(([k]) => String((x && x[k]) || '').trim()));
    let ulozeny = otiskZ(prvni);
    const znacka = el('span', { class: 'ulozeno' });
    const pole = POLE_ZAK.map(([k, popis, max, typ]) => el('input', { type: typ, class: 'zak', maxlength: String(max), value: prvni ? prvni[k] || '' : '',
      placeholder: upravit ? popis : '', title: popis, 'aria-label': popis, disabled: !upravit, autocomplete: 'off', spellcheck: 'false',
      oninput: () => { clearTimeout(cas); znacka.textContent = ''; cas = setTimeout(uloz, 900); },
      onchange: () => uloz(), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } }));
    const hodnoty = () => { const v = {}; POLE_ZAK.forEach(([k], i) => { v[k] = pole[i].value.trim(); }); return v; };
    function uloz() {
      clearTimeout(cas);
      ukladaSe++;
      fronta = fronta.then(async () => {
        const v = hodnoty(), otisk = otiskZ(v);
        if (otisk === ulozeny) return;
        znacka.textContent = 'Ukládám…'; znacka.className = 'ulozeno';
        try {
          if (!v.jmeno && !v.email && !v.telefon && !v.eshop) {
            if (id && !poznamka) { await SB.rpc('nakup_pro_koho_smaz', { p_id: id }); id = null; kusu = null; }
            else if (id) await SB.rpc('nakup_pro_koho_uloz', { p_polozka: p.id, p_id: id, p_kusu: kusu, p_jmeno: null, p_telefon: null, p_email: null, p_poznamka: poznamka, p_eshop: null });
          } else {
            // nový zákazník = celé množství položky; u existujícího se počet kusů nemění
            if (!id) kusu = Math.max(1, Math.min(p.mnozstvi, 100000));
            const r = await SB.rpc('nakup_pro_koho_uloz', { p_polozka: p.id, p_id: id, p_kusu: kusu,
              p_jmeno: v.jmeno, p_telefon: v.telefon, p_email: v.email, p_poznamka: poznamka, p_eshop: v.eshop });
            if (r && r.id) id = r.id;
          }
          ulozeny = otisk; znacka.textContent = 'Uloženo ✓'; znacka.className = 'ulozeno ok';
        } catch (e) { chybUlozeni++; znacka.textContent = 'Neuloženo'; znacka.title = e.message; znacka.className = 'ulozeno chyba'; hlaska('Pro koho se neuložilo: ' + e.message, true); }
      }).finally(() => { ukladaSe--; if (!ukladaSe) zmenaOdJinud(); });
    }
    if (!upravit && !pk.length) return { pole: el('div', { class: 'zak-zamceno' }), navic: null };
    return {
      pole: el('div', { class: 'zak-pole' }, pole, el('span', { class: 'zak-stav' }, prvni ? stavZakaznika(prvni) : null, znacka)),
      navic: poznamka || dalsi.length ? [
        poznamka ? el('div', { class: 'male' }, 'Poznámka: ' + poznamka) : null,
        dalsi.map((x) => el('div', { class: 'radek male' }, el('span', null, 'Další zákazník – ' + J.ks(x.kusu) + ': ' + textZakaznika(x)), stavZakaznika(x),
          upravit ? el('button', { class: 'krizek', type: 'button', title: 'Smazat', 'aria-label': 'Smazat zákazníka',
            onclick: () => akce(() => SB.rpc('nakup_pro_koho_smaz', { p_id: x.id })) }, '×') : null))] : null,
    };
  }

  async function oknoNaskladneno() {
    if (!S.ja.overeny) {
      okno('Naskladněno pro zákazníky', el('div', { class: 'poznamka pozor' }, 'Údaje zákazníků uvidíš po odemknutí druhým heslem (a potvrzení správcem).'));
      return;
    }
    let seznam;
    try { seznam = await SB.rpc('nakup_naskladneno'); } catch (e) { hlaska(e.message, true); return; }
    okno('Naskladněno pro zákazníky', seznam.length ? [
      el('p', { class: 'male' }, 'Zboží objednané pro zákazníka, u kterého při posledním načtení skladu vzrostl stav v Pohodě. Až zákazníkovi dáš vědět, klikni na Vyřízeno.'),
      el('div', { class: 'tabulka' }, el('table', null,
        el('thead', null, el('tr', null, el('th', null, 'Artikl'), el('th', null, 'Pro koho'), el('th', null, 'Kontakt'), el('th', null, 'Přišlo'), el('th', null, 'Objednával'), el('th', null, ''))),
        el('tbody', null, seznam.map((k) => el('tr', null,
          el('td', null, el('div', { class: 'kod' }, k.kod), k.nazev),
          el('td', null, (k.jmeno || '–') + ' · ' + J.ks(k.kusu), k.poznamka ? el('div', { class: 'male' }, k.poznamka) : null),
          el('td', null, [k.telefon, k.email, k.eshop ? 'e-shop ' + k.eshop : null].filter(Boolean).map((x, i) => [i ? el('br') : null, x])),
          el('td', null, J.mnoz(k.prislo) + ' z ' + J.mnoz(k.objednano_ks) + ' objednaných', el('div', { class: 'male' }, J.kdy(k.naskladneno_at, S.prehled.ted))),
          el('td', null, k.objednaval || '', el('div', { class: 'male' }, k.objednavka + (k.cislo_pohoda ? ' · č. ' + k.cislo_pohoda : ''))),
          el('td', { class: 'c' }, btn('Vyřízeno', async () => { try { await SB.rpc('nakup_vyrizeno', { p_id: k.id }); await nacti(); oknoNaskladneno(); } catch (e) { hlaska(e.message, true); } }, 'maly')))))))]
      : el('div', { class: 'poznamka' }, 'Teď nic nečeká. Když do skladu přijde zboží objednané pro zákazníka, objeví se tady a přijde e-mail.'), true);
  }

  /* ---------- druhé heslo (k cenám a zákazníkům) ---------- */
  async function oknoHeslo2() {
    try { S.ja = await SB.rpc('nakup_ja'); } catch (e) { hlaska(e.message, true); return; }
    const ja = S.ja;
    const co = el('p', { class: 'male' }, 'Nákupní ceny a údaje zákazníků jsou za druhým heslem – každý má svoje. Odemyká se jednou po přihlášení a platí do odhlášení (nejvýš 12 hodin). Na cizím počítači se vždy odhlas.');
    if (ja.heslo2_jine) {
      okno('Druhé heslo', [co, el('div', { class: 'poznamka pozor' }, 'Druhé heslo u tvého e-mailu patří dřívějšímu účtu. Ať ti ho správce zruší v Nastavení → Uživatelé (zapomněl heslo) a pak si nastav nové.'),
        el('div', { class: 'okno-pata' }, btn('Zavřít', zavri))]);
      return;
    }
    if (!ja.heslo2) {
      const h1 = el('input', { type: 'password', autocomplete: 'new-password', minlength: '12', maxlength: '200', required: true });
      const h2 = el('input', { type: 'password', autocomplete: 'new-password', minlength: '12', maxlength: '200', required: true });
      okno('Druhé heslo', el('form', { onsubmit: async (e) => {
        e.preventDefault();
        if (h1.value !== h2.value) { hlaska('Hesla se neshodují.', true); return; }
        if (h1.value.length < 12) { hlaska('Druhé heslo musí mít aspoň 12 znaků.', true); return; }
        try { await SB.rpc('nakup_heslo2_nastav', { p_heslo: h1.value }); h1.value = h2.value = ''; hlaska('Druhé heslo je nastavené.'); await nacti(); oknoHeslo2(); }
        catch (x) { hlaska(x.message, true); }
      } },
        co, el('h2', null, 'Nastav si druhé heslo'),
        el('p', { class: 'male' }, 'Aspoň 12 znaků – nejlíp několik slov za sebou. Jiné než heslo k přihlášení. Nikam ho nepiš; když ho zapomeneš, správce ti ho v Nastavení zruší a nastavíš si nové.'),
        el('label', { class: 'pole' }, 'Druhé heslo', h1), el('label', { class: 'pole' }, 'Druhé heslo ještě jednou', h2),
        el('div', { class: 'okno-pata' }, btn('Teď ne', zavri), el('button', { class: 'btn hlavni', type: 'submit' }, 'Nastavit'))));
      h1.focus();
      return;
    }
    if (!ja.odemceno) {
      const h = el('input', { type: 'password', autocomplete: 'off', maxlength: '200', required: true });
      const chyba = el('div', { class: 'poznamka chyba', hidden: true });
      const tl = el('button', { class: 'btn hlavni', type: 'submit' }, 'Odemknout');
      okno('Odemknout ceny a zákazníky', el('form', { onsubmit: async (e) => {
        e.preventDefault();
        tl.disabled = true; chyba.hidden = true;
        try {
          const v = await SB.rpc('nakup_odemknout', { p_heslo: h.value });
          h.value = '';
          if (v && v.ok) { zavri(); hlaska('Odemčeno.'); await nacti(); if (!S.ja.overeny) oknoHeslo2(); return; }
          chyba.textContent = (v && v.chyba) || 'Nepovedlo se.'; chyba.hidden = false;
        } catch (x) { chyba.textContent = x.message; chyba.hidden = false; }
        tl.disabled = false; h.focus();
      } },
        co, ja.zamceno_do ? el('div', { class: 'poznamka chyba' }, 'Moc špatných pokusů – odemykání je zamčené do ' + new Date(ja.zamceno_do).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) + '.') : null,
        chyba,
        el('label', { class: 'pole' }, 'Druhé heslo', h),
        el('p', { class: 'male' }, 'Zapomněl jsi ho? Správce ti ho zruší v Nastavení → Uživatelé a nastavíš si nové.'),
        el('div', { class: 'okno-pata' }, btn('Teď ne', zavri), tl)));
      h.focus();
      return;
    }
    okno('Druhé heslo', [co, ja.overeny
      ? el('div', { class: 'poznamka ok' }, 'Odemčeno – ceny a zákazníky vidíš.' + (ja.ceny ? '' : ' Nákupní ceny máš vypnuté správcem.'))
      : el('div', { class: 'poznamka pozor' }, 'Druhé heslo máš. Teď tě musí potvrdit správce v Nastavení → Uživatelé – řekni mu.'),
      el('div', { class: 'okno-pata' }, btn('Zavřít', zavri))]);
  }

  /* ---------- nastavení (správce) ---------- */
  async function oknoNastaveni() {
    let lide = [], pom = null;
    try { lide = await SB.rpc('nakup_uzivatele'); pom = await SB.funkce('pomocnik_stav'); }
    catch (e) { if (!lide.length) { hlaska(e.message, true); return; } }
    const m = S.prehled.pomocnik || {};
    const znovu = async () => { await nacti(); oknoNastaveni(); };
    const zkus = async (f, hotovo) => { try { await f(); if (hotovo) hlaska(hotovo); await znovu(); } catch (e) { hlaska(e.message, true); } };
    const anoNe = (ok, ano, ne) => stitek(ok ? ano : ne, ok ? 'zel' : '');

    const uzivatele = el('div', { class: 'tabulka' }, el('table', null,
      el('thead', null, el('tr', null, el('th', null, 'Člověk'), el('th', null, 'Druhé heslo'), el('th', null, 'Zákazníci a ceny'), el('th', null, 'Vidí nákupní ceny'), el('th', null, ''))),
      el('tbody', null, lide.map((u) => el('tr', null,
        el('td', null, u.jmeno || u.email, u.admin ? [' ', stitek('správce')] : null, el('div', { class: 'male' }, u.email),
          el('div', { class: 'male' },
            el('button', { class: 'odkaz', type: 'button', onclick: () => oknoClovek(u) }, 'upravit'), ' · ',
            el('button', { class: 'odkaz', type: 'button', onclick: async () => {
              const h = el('input', { type: 'password', autocomplete: 'new-password', minlength: '8', maxlength: '60', required: true });
              okno('Nové heslo – ' + (u.jmeno || u.email), el('form', { onsubmit: async (e) => {
                e.preventDefault();
                if (u.ucet !== S.ja.ucet) return zkus(() => SB.funkce('ucet_heslo', { ucet: u.ucet, heslo: h.value }), 'Heslo změněno – řekni ho ' + (u.jmeno || 'kolegovi') + '.');
                try { await SB.funkce('ucet_heslo', { ucet: u.ucet, heslo: h.value }); await SB.odhlas(); obrazPrihlaseni('Heslo změněno. Přihlas se jím znovu.', true); }
                catch (x) { hlaska(x.message, true); }
              } },
                el('p', { class: 'male' }, 'Heslo k přihlášení (aspoň 8 znaků). Druhé heslo se tím nemění. Dosavadní přihlášení toho člověka (i na jiných počítačích) skončí.'), el('label', { class: 'pole' }, 'Nové heslo', h),
                el('div', { class: 'okno-pata' }, btn('Zpět', oknoNastaveni), el('button', { class: 'btn hlavni', type: 'submit' }, 'Změnit heslo'))));
              h.focus();
            } }, 'nové heslo'),
            u.ucet === S.ja.ucet ? null : [' · ', el('button', { class: 'odkaz', type: 'button', onclick: async () => {
              if (await potvrd('Odebrat ' + (u.jmeno || u.email) + '?', el('p', null, 'Do appky se už nepřihlásí. Co dřív zadal (objednávky, historie), zůstane.'), 'Odebrat')) zkus(() => SB.funkce('ucet_odebrat', { ucet: u.ucet }), 'Odebráno.');
              else oknoNastaveni();
            } }, 'odebrat')])),
        el('td', null, anoNe(u.heslo2, 'nastavené', 'nemá'), u.zamceno ? [' ', stitek('zamčeno 15 min', 'zlu')] : null,
          u.heslo2 && u.heslo2_at ? el('div', { class: 'male' }, new Date(u.heslo2_at).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })) : null),
        el('td', null, u.potvrzeno
          ? [stitek('potvrzeno', 'zel'), ' ', u.ucet === S.ja.ucet ? null : el('button', { class: 'odkaz', type: 'button', onclick: () => zkus(() => SB.rpc('nakup_uzivatel_nastav', { p_email: u.ucet, p_potvrzeno: false })) }, 'zrušit')]
          : u.heslo2 ? btn('Potvrdit', async () => {
            if (await potvrd('Potvrdit ' + (u.jmeno || u.email) + '?', el('p', null, 'Ověř si s ním, že si druhé heslo nastavil opravdu sám' + (u.heslo2_at ? ' (nastaveno ' + new Date(u.heslo2_at).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) + ')' : '') + '. Pak uvidí zákazníky' + (u.vidi_ceny ? ' a nákupní ceny.' : '.')), 'Potvrdit')) zkus(() => SB.rpc('nakup_uzivatel_nastav', { p_email: u.ucet, p_potvrzeno: true }), 'Potvrzeno.');
            else oknoNastaveni();
          }, 'maly')
            : el('div', { class: 'male' }, 'ještě si nenastavil druhé heslo')),
        el('td', null, el('label', { class: 'prepinac' }, el('input', { type: 'checkbox', checked: u.vidi_ceny,
          onchange: (e) => zkus(() => SB.rpc('nakup_uzivatel_nastav', { p_email: u.ucet, p_vidi_ceny: e.target.checked })) }), u.vidi_ceny ? 'ano' : 'ne')),
        el('td', { class: 'c' }, u.heslo2 && u.ucet !== S.ja.ucet ? el('button', { class: 'odkaz', type: 'button', onclick: async () => {
          if (await potvrd('Zrušit druhé heslo?', el('p', null, (u.jmeno || u.email) + ' přijde hned o ceny a zákazníky, nastaví si nové druhé heslo a ty ho znovu potvrdíš. Použij, když ho zapomněl nebo ho mohl někdo vidět.'), 'Zrušit druhé heslo')) zkus(() => SB.rpc('nakup_heslo2_zrus', { p_email: u.ucet }), 'Druhé heslo zrušeno.');
          else oknoNastaveni();
        } }, 'zapomněl heslo') : null))))));

    const casy = el('input', { type: 'text', value: (m.casy || []).join(', ') });
    const prijemci = el('input', { type: 'text', value: (m.prijemci || []).join(', '), placeholder: 'e-maily oddělené čárkou' });
    const seznam = (t) => t.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    const kodPom = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: '12', placeholder: '1234 5678', required: true });
    const pomocnik = [
      el('p', { class: 'male' }, 'Malý program na Macu s VPN. Sám se ptá databáze, 2× denně nahraje sklad a nákupní ceny Milwaukee z Pohody a (až to zapneš) zakládá v Pohodě uzavřené objednávky.'),
      el('div', { class: 'radek' },
        m.tep ? stitek('naposledy se ozval ' + J.kdy(m.tep, S.prehled.ted), 'zel') : stitek('ještě se neozval'),
        pom && pom.povoleno ? stitek('přístup povolen', 'zel') : stitek('přístup nepovolen'),
        pom && pom.povoleno ? el('button', { class: 'odkaz', type: 'button', onclick: () => zkus(() => SB.funkce('pomocnik_zrusit'), 'Přístup pomocníka zrušen.') }, 'zrušit přístup') : null),
      pom && pom.cekajici ? el('form', { class: 'poznamka pozor', onsubmit: (e) => { e.preventDefault(); zkus(() => SB.funkce('pomocnik_povolit', { kod: kodPom.value }), 'Pomocník povolen.'); } },
        'O přístup žádá pomocník „' + pom.cekajici.nazev + '“ (' + J.kdy(pom.cekajici.kdy, S.prehled.ted) + '). Povol ho jen tehdy, když jsi ho právě sám nainstaloval: opiš sem 8 číslic, které ukázal instalátor na Macu. Bez nich povolit nejde.',
        el('div', { class: 'radek' }, el('label', { class: 'pole' }, 'Kód z instalátoru', kodPom), el('button', { class: 'btn maly', type: 'submit' }, 'Povolit'))) : null,
      el('div', { class: 'radek' }, el('label', { class: 'pole' }, 'Časy načítání skladu (HH:MM, oddělené čárkou)', casy),
        btn('Uložit časy', () => zkus(() => SB.rpc('nakup_nastaveni', { p_casy: seznam(casy.value) }), 'Časy uloženy.'), 'maly')),
      el('p', null, el('label', { class: 'prepinac' }, el('input', { type: 'checkbox', checked: !!m.odesilat, onchange: async (e) => {
        const chci = e.target.checked;
        if (chci && !(await potvrd('Zapnout odesílání do Pohody?', el('p', null, 'Pomocník pak každou uzavřenou objednávku sám založí v Pohodě jako vydanou objednávku. Zapni až po zkoušce na testovací jednotce a až má pomocník v Pohodě právo zápisu.'), 'Zapnout'))) { oknoNastaveni(); return; }
        zkus(() => SB.rpc('nakup_nastaveni', { p_odesilat: chci }), chci ? 'Odesílání do Pohody zapnuto.' : 'Odesílání do Pohody vypnuto.');
      } }), 'Pomocník smí zakládat objednávky v Pohodě'))];

    const novyNazev = el('input', { type: 'text', maxlength: '60', placeholder: 'nový název' });
    const nazvy = [el('div', { class: 'volby' }, (S.prehled.nazvy || []).map((n) => el('span', { class: 'stitek' }, n, ' ',
      el('button', { class: 'odkaz', type: 'button', 'aria-label': 'Odebrat ' + n, onclick: () => zkus(() => SB.rpc('nakup_nazev', { p_nazev: n, p_smazat: true })) }, '×')))),
      el('form', { class: 'radek', onsubmit: (e) => { e.preventDefault(); if (novyNazev.value.trim()) zkus(() => SB.rpc('nakup_nazev', { p_nazev: novyNazev.value })); } }, novyNazev, el('button', { class: 'btn maly', type: 'submit' }, 'Přidat název'))];

    okno('Nastavení', [
      el('h2', null, 'Uživatelé'),
      el('p', { class: 'male' }, 'Lidé, kteří se smí přihlásit do Objednávek V2 (vlastní hesla, nezávislé na jiných appkách). Nový člověk si po přihlášení nastaví druhé heslo a ty ho tady potvrdíš – teprve pak vidí zákazníky a ceny.'),
      uzivatele,
      el('div', { class: 'okno-pata' }, btn('Přidat člověka', () => oknoClovek(null), 'maly')),
      el('h2', null, 'Pomocník Pohoda'), pomocnik,
      el('h2', null, 'E-mail o naskladnění'),
      el('div', { class: 'radek' }, el('label', { class: 'pole' }, 'Komu přijde souhrn po načtení skladu (jen když něco přišlo)', prijemci),
        btn('Uložit příjemce', () => zkus(() => SB.rpc('nakup_nastaveni', { p_prijemci: seznam(prijemci.value) }), 'Příjemci uloženi.'), 'maly')),
      el('h2', null, 'Přednastavené názvy objednávek'), nazvy,
      el('h2', null, 'Sklad a ceny z exportu Pohody (záloha)'),
      el('p', { class: 'male' }, 'Když pomocník neběží: v Pohodě vyexportuj Zásoby a Pohyby do Excelu a nahraj je sem. Do appky se z nich vezmou jen artikly Milwaukee – kód, EAN, název, stav, objednáno a nákupní ceny.'),
      btn('Nahrát exporty…', oknoExporty, 'maly')], true);
  }

  // přidat / upravit člověka (jméno, správce; nový i heslo)
  function oknoClovek(u) {
    const jmeno = el('input', { type: 'text', maxlength: '60', required: true, value: u ? u.jmeno : '' });
    const email = el('input', { type: 'email', required: true, value: u ? u.email : '', disabled: !!u });
    const heslo = el('input', { type: 'password', autocomplete: 'new-password', minlength: '8', maxlength: '60', required: !u });
    const admin = el('input', { type: 'checkbox', checked: !!(u && u.admin) });
    okno(u ? 'Upravit – ' + (u.jmeno || u.email) : 'Přidat člověka', el('form', { onsubmit: async (e) => {
      e.preventDefault();
      try {
        await SB.funkce('ucet_pridat', { email: u ? u.email : email.value.trim().toLowerCase(), jmeno: jmeno.value, heslo: u ? '' : heslo.value, admin: admin.checked });
        hlaska(u ? 'Uloženo.' : 'Přidáno. Řekni mu e-mail a heslo – po přihlášení si nastaví druhé heslo a ty ho pak potvrdíš.');
        await nacti(); oknoNastaveni();
      } catch (x) { hlaska(x.message, true); }
    } },
      el('label', { class: 'pole' }, 'Jméno', jmeno),
      el('label', { class: 'pole' }, 'E-mail (k přihlášení)', email),
      u ? null : el('label', { class: 'pole' }, 'Heslo k přihlášení (aspoň 8 znaků)', heslo),
      el('p', null, el('label', { class: 'prepinac' }, admin, 'Správce (uzavírá objednávky, spravuje lidi a nastavení)')),
      el('div', { class: 'okno-pata' }, btn('Zpět', oknoNastaveni), el('button', { class: 'btn hlavni', type: 'submit' }, u ? 'Uložit' : 'Přidat'))));
    (u ? jmeno : email).focus();
  }

  function oknoExporty() {
    if (!S.ja.ceny) { okno('Nahrát exporty z Pohody', el('div', { class: 'poznamka pozor' }, 'Nahrávat ceny smí jen správce s odemčenými cenami (druhé heslo) a zapnutými nákupními cenami.')); return; }
    const fz = el('input', { type: 'file', accept: '.xlsx' }), fp = el('input', { type: 'file', accept: '.xlsx' });
    const stav = el('div');
    const tl = btn('Zkontrolovat soubory', async () => {
      if (!fz.files[0]) { hlaska('Vyber soubor Zásoby.', true); return; }
      tl.disabled = true;
      napln(stav, el('div', { class: 'poznamka' }, 'Čtu soubory – u velkého exportu to trvá i půl minuty…'));
      try {
        const z = await X.cti(fz.files[0], J.SLOUPCE_ZASOBY);
        const chybi = J.POVINNE_ZASOBY.filter((s) => z.chybi.indexOf(s) >= 0);
        if (chybi.length) throw new Error('V souboru Zásoby chybí sloupce: ' + chybi.join(', ') + '. Je to export agendy Zásoby?');
        let p = null;
        if (fp.files[0]) {
          p = await X.cti(fp.files[0], J.SLOUPCE_POHYBY);
          if (p.chybi.length) throw new Error('V souboru Pohyby chybí sloupce: ' + p.chybi.join(', ') + '. Je to export agendy Pohyby?');
        }
        const v = J.kartyZExportu(z.radky, p ? p.radky : [], new Date());
        const bylo = await SB.rpc('nakup_katalog_pocet');
        const malo = !v.karty.length || (bylo && v.karty.length < bylo * 0.8);
        napln(stav, 
          el('div', { class: 'poznamka' + (malo ? ' chyba' : '') },
            'V souboru je ' + v.vsech.toLocaleString('cs-CZ') + ' karet, z toho Milwaukee ' + v.karty.length.toLocaleString('cs-CZ') + '. ',
            'Poslední nákup z pohybů: ' + v.zPohybu + ', z karty: ' + v.zKarty + ', bez nákupní ceny: ' + v.bezCeny + '. ',
            p ? '' : 'Pohyby jsi nenahrál – poslední nákup bude jen „z karty“. ',
            malo ? 'To je podezřele málo (v appce je teď ' + bylo + ' karet). Nic nenahrávám – zkontroluj, že je to celý export Zásob.' : 'Jiné karty ani jiné sloupce se nikam neposílají.'),
          malo ? null : btn('Nahrát do appky ' + v.karty.length.toLocaleString('cs-CZ') + ' karet', () => nahraj(v.karty, stav), 'hlavni'));
      } catch (e) { napln(stav, el('div', { class: 'poznamka chyba' }, e.message || 'Soubor nejde přečíst.')); }
      tl.disabled = false;
    }, 'maly');
    okno('Nahrát exporty z Pohody', [
      el('p', { class: 'male' }, 'Soubory se čtou jen v tomhle prohlížeči. Do databáze odejdou jen artikly Milwaukee a jen: kód, EAN, název, stav, objednáno, vážená cena a poslední nákup.'),
      el('label', { class: 'pole' }, 'Zásoby (.xlsx) – povinné', fz),
      el('label', { class: 'pole' }, 'Pohyby (.xlsx) – kvůli ceně a datu posledního nákupu', fp),
      el('div', { class: 'okno-pata' }, btn('Zavřít', zavri), tl), stav], true);
  }

  async function nahraj(karty, stav) {
    const beh = 'export-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    try {
      let vyjimky = {};
      try { const r = await fetch('fotky-vyjimky.json', { cache: 'no-store' }); if (r.ok) vyjimky = await r.json(); } catch (e) { /* fotky podle vzorce */ }
      for (let i = 0; i < karty.length; i += 500) {
        napln(stav, el('div', { class: 'poznamka' }, 'Nahrávám ' + Math.min(i + 500, karty.length) + ' z ' + karty.length + '… Nezavírej okno.'));
        await SB.rpc('nakup_nahraj', { p_beh: beh, p_karty: karty.slice(i, i + 500).map((k) => Object.assign({ fotka: vyjimky[k.kod] || '' }, k)) });
      }
      const v = await SB.rpc('nakup_nahraj_dokonci', { p_beh: beh, p_pocet: karty.length, p_zdroj: 'export z Pohody' });
      let mail = '';
      if (v.naskladneno) { try { const m = await SB.funkce('email_naskladneno'); mail = m.poslano ? ' E-mail odeslán.' : ' E-mail neodešel: ' + m.duvod + '.'; } catch (e) { mail = ' E-mail se nepovedlo odeslat.'; } }
      napln(stav, el('div', { class: 'poznamka ok' }, 'Hotovo – nahráno ' + v.karet + ' karet. Naskladněno pro zákazníky: ' + v.naskladneno + '.' + mail));
      await nacti();
    } catch (e) { napln(stav, el('div', { class: 'poznamka chyba' }, 'Nahrání se nepovedlo: ' + e.message + ' Zkus to znovu – nic se tím nerozbije.')); }
  }

  /* ---------- start ---------- */
  (async function () {
    try {
      if (await SB.start()) await poPrihlaseni(); else obrazPrihlaseni();
    } catch (e) { obrazPrihlaseni('Nejde se spojit se serverem – zkontroluj internet a obnov stránku.'); }
  })();
})();
