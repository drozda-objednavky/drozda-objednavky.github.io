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
  const ZVONEK = 'M6 9a6 6 0 1 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0';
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
  const S = { ja: null, prehled: null, vybrana: null, detail: null, hledani: '', vysledky: null, cisloHledani: 0,
    archiv: '', zive: false, nacitam: false, znovu: false, odlozeno: false, rychle: null, konecZive: null, interval: null };

  async function akce(f, hotovo) {
    try {
      const r = await f();
      if (hotovo) hlaska(hotovo);
      await nacti();
      return r === undefined ? true : r;
    } catch (e) {
      hlaska(e.message || 'Něco se nepovedlo.', true);
      if (!SB.prihlaseny()) obrazPrihlaseni('Přihlášení vypršelo – přihlas se znovu.');
      return null;
    }
  }

  /* ---------- přihlášení ---------- */
  function hlavicka() {
    return el('div', { class: 'znacka' }, el('span', { class: 'd' }, 'O'), el('div', null, el('b', null, 'Objednávky V2'), el('small', null, 'Milwaukee · Drozda Nářadí')));
  }
  function uklid() {
    if (S.konecZive) { S.konecZive(); S.konecZive = null; }
    clearInterval(S.interval);
    S.prehled = S.detail = S.ja = S.vybrana = S.vysledky = null;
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
      S.chybaSpojeni = null;
    } catch (e) {
      if (!SB.prihlaseny()) return obrazPrihlaseni('Přihlášení vypršelo – přihlas se znovu.');
      S.chybaSpojeni = e.message;
    }
    if (!S.prehled) return;
    // překresluje se, jen když se něco změnilo (a jednou za minutu kvůli údajům „před chvílí“) – obrazovka pod rukou neposkakuje
    const otisk = JSON.stringify([Object.assign({}, S.prehled, { ted: null }), S.detail, S.chybaSpojeni, Math.floor(Date.now() / 60000)]);
    if (otisk !== S.otisk || S.odlozeno) { S.otisk = otisk; vykresli(); }
  }

  /* ---------- kostra obrazovky ---------- */
  let $ucet, $upo, $ramec, $levy, $stredHlava, $rychle, $rychleZprava, $hledat, $vysledky, $pravy;
  function kostra() {
    $ucet = el('div', { class: 'ucet' });
    $upo = el('div', { class: 'upozorneni' });
    $levy = el('aside', { class: 'levy' });
    $stredHlava = el('div', { class: 'blok' });
    $rychle = el('input', { type: 'text', class: 'velke', placeholder: 'kód nebo EAN, mezera, počet kusů – a Enter', autocomplete: 'off', spellcheck: 'false',
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); rychleZadani(); } } });
    $rychleZprava = el('div');
    $hledat = el('input', { type: 'search', class: 'velke', placeholder: 'název, kód nebo EAN', autocomplete: 'off', spellcheck: 'false',
      oninput: () => priHledani($hledat.value) });
    $vysledky = el('div');
    $pravy = el('section', { class: 'pravy', onfocusout: () => setTimeout(() => { if (S.odlozeno && !pise()) vykresli(); }, 0) });
    $ramec = el('main', { class: 'ramec' }, $levy,
      el('section', { class: 'stred', onfocusout: () => setTimeout(() => { if (S.odlozeno && !pise()) vykresli(); }, 0) },
        $stredHlava,
        el('div', { class: 'blok' }, el('h2', null, 'Rychlé zadání'), $rychle,
          el('p', { class: 'vysvetlivka' }, 'Napiš nebo pípni kód, případně mezeru a počet kusů (bez počtu = 1 kus) a stiskni Enter. Funguje i se čtečkou čárových kódů.'),
          $rychleZprava),
        el('div', { class: 'blok' }, el('h2', null, 'Hledání'), $hledat,
          el('p', { class: 'vysvetlivka' }, 'Hledá v katalogu Milwaukee z Pohody. Na háčcích, velikosti písmen, mezerách a pomlčkách nezáleží; víc slov = musí sedět všechna.'),
          $vysledky)),
      $pravy);
    napln($appka, el('header', { class: 'lista' }, hlavicka(), $ucet), $upo, $ramec);
  }
  // píše zrovna někdo do políčka s počtem? Pak nepřekreslovat pod rukama.
  function pise() {
    const a = document.activeElement;
    return ukladaSe > 0 || (!!a && a.tagName === 'INPUT' && (a.type === 'number' || a.classList.contains('pro-koho-pole')) && ($pravy.contains(a) || $vysledky.contains(a)));
  }

  function vykresli() {
    if (!S.prehled) return;
    if (pise() || !$okno.hidden) S.odlozeno = true; else S.odlozeno = false;
    kresliUcet(); kresliUpozorneni();
    if (!(document.activeElement && $levy.contains(document.activeElement) && document.activeElement.type === 'search')) kresliLevy();   // do hledání v archivu se právě píše
    kresliStredHlavu();
    if (!S.odlozeno) { kresliVysledky(); kresliPravy(); }
  }

  const vybranaObj = () => (S.prehled && S.prehled.objednavky.find((o) => o.id === S.vybrana)) || null;
  const jeUpravitelna = (o) => !!o && (o.stav === 'otevrena' || o.stav === 'odeslano');   // i v archivu (majitel 5. 12.)
  const upravitelnaVybrana = () => { const o = vybranaObj(); return jeUpravitelna(o) ? o : null; };

  function kresliUcet() {
    napln($ucet, 
      el('span', null, S.ja.jmeno),
      S.ja.overeny ? null : btn(S.ja.heslo2 && !S.ja.odemceno ? 'Odemknout ceny' : 'Druhé heslo', oknoHeslo2, 'maly'),
      S.ja.admin ? btn('Nastavení', oknoNastaveni, 'maly') : null,
      btn('Odhlásit', async () => { await SB.odhlas(); obrazPrihlaseni(); }, 'maly'));
  }

  function kresliUpozorneni() {
    const u = [];
    if (S.chybaSpojeni) u.push(el('div', { class: 'poznamka chyba' }, 'Nejde načíst data: ' + S.chybaSpojeni + ' Zkouším to znovu každou půlminutu.'));
    if (!S.ja.overeny) {
      const ja = S.ja;
      u.push(el('div', { class: 'poznamka pozor' },
        !ja.heslo2 ? ['Nákupní ceny a údaje zákazníků jsou schované za druhým heslem. ', btn('Nastavit druhé heslo', oknoHeslo2, 'maly')]
          : !ja.odemceno ? ['Nákupní ceny a údaje zákazníků jsou zamčené. ', btn('Odemknout druhým heslem', oknoHeslo2, 'maly')]
            : 'Druhé heslo máš. Nákupní ceny a údaje zákazníků se ti ukážou, až tě správce potvrdí (Nastavení → Uživatelé).'));
    }
    napln($upo, u);
    $ramec.classList.toggle('s-upozornenim', u.length > 0);
  }

  /* ---------- levý sloupec ---------- */
  function stavPomocnika() {
    const m = S.prehled.pomocnik || {}, ted = new Date(S.prehled.ted);
    const radky = [];
    radky.push(el('div', null, m.posledni_nacteni
      ? 'Sklad z Pohody načten: ' + J.kdy(m.posledni_nacteni, ted) + (m.nacteni_zdroj === 'export z Pohody' ? ' (z exportu)' : '')
      : 'Sklad z Pohody zatím nebyl načten.'));
    if (m.tep) {
      const min = (ted - new Date(m.tep)) / 60000, hm = ted.getHours() * 60 + ted.getMinutes();
      if (min > 10 && hm >= 7 * 60 && hm <= 23 * 60 + 55) radky.push(el('div', null, stitek('Pomocník Pohoda neběží od ' + J.kdy(m.tep, ted), 'cer')));
      if (m.posledni_chyba) radky.push(el('div', { class: 'male' }, 'Poslední chyba pomocníka (' + J.kdy(m.chyba_at, ted) + '): ' + m.posledni_chyba));
    }
    const n = Number(S.prehled.naskladneno) || 0;
    radky.push(el('div', { class: 'radek' },
      m.tep ? (m.zadost_nacist && ted - new Date(m.zadost_nacist) < 600000 ? el('span', { class: 'slabe' }, 'Čeká se na načtení…')
        : btn('Načíst teď', () => akce(() => SB.rpc('nakup_nacist_ted'), 'Pomocník Pohoda si žádosti všimne do pár minut.'), 'maly')) : null,
      el('button', { class: 'zvonek' + (n ? '' : ' nic'), type: 'button', title: 'Naskladněno pro zákazníky', onclick: oknoNaskladneno },
        svg(ZVONEK), 'Naskladněno', el('b', null, n))));
    return el('div', { class: 'sklad' }, radky);
  }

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
      if (o.stav === 'otevrena') pod = (s.pocet ? polozek(s.pocet) + (s.kdo ? ' · naposledy ' + s.kdo : '') : 'zatím prázdná');
      else if (o.stav === 'ceka') pod = o.chyba ? 'chyba odeslání – otevři' : (o.odesila_od ? 'odesílá se do Pohody…' : polozek(s.pocet) + ' · čeká');
      else pod = (o.cislo_pohoda ? 'č. ' + o.cislo_pohoda : (o.rucne ? 'uzavřeno' : 'odesláno')) + ' · ' + J.den(o.odeslano || o.uzavreno);
      return el('button', { class: 'obj' + (o.id === S.vybrana ? ' vybrano' : ''), type: 'button', onclick: () => vyber(o.id) },
        el('span', { class: 'n' }, el('span', null, o.nazev), o.stav === 'otevrena' ? el('span', { class: 'slabe male' }, J.den(o.zalozeno).replace(/ \d{4}$/, '')) : null),
        el('small', { class: o.stav === 'ceka' && o.chyba ? 'cer' : '' }, pod));
    };
    const otevrene = p.objednavky.filter((o) => o.stav === 'otevrena').reverse();
    const cekaji = p.objednavky.filter((o) => o.stav === 'ceka');
    let archiv = p.objednavky.filter((o) => o.stav === 'odeslano');
    const q = J.norm(S.archiv);
    if (q) archiv = archiv.filter((o) => J.norm(o.nazev + ' ' + (o.cislo_pohoda || '') + ' ' + J.den(o.odeslano || o.uzavreno)).indexOf(q) >= 0);
    const hledatArchiv = el('input', { type: 'search', placeholder: 'hledat v archivu', value: S.archiv,
      oninput: (e) => { S.archiv = e.target.value; kresliLevy(); const i = $levy.querySelector('input[type=search]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } });
    napln($levy, 
      stavPomocnika(),
      btn('Nová objednávka', oknoNova, 'hlavni nova'),
      el('div', { class: 'oddil' }, 'Otevřené', el('span', { class: 'pocet-o' }, otevrene.length)),
      otevrene.length ? otevrene.map(radek) : el('div', { class: 'prazdno' }, 'Žádná – založ novou.'),
      cekaji.length ? [el('div', { class: 'oddil' }, 'Čeká na Pohodu', el('span', { class: 'pocet-o' }, cekaji.length)), cekaji.map(radek)] : null,
      el('div', { class: 'oddil' }, 'Archiv', el('span', { class: 'pocet-o' }, p.objednavky.filter((o) => o.stav === 'odeslano').length)),
      p.objednavky.some((o) => o.stav === 'odeslano') ? hledatArchiv : null,
      archiv.length ? archiv.slice(0, 40).map(radek) : el('div', { class: 'prazdno' }, q ? 'Nic nenalezeno.' : 'Zatím nic uzavřeného.'),
      archiv.length > 40 ? el('div', { class: 'prazdno' }, 'a dalších ' + (archiv.length - 40) + ' – zpřesni hledání') : null);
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
      el('p', { class: 'male' }, 'Vyber název, nebo napiš vlastní. Stejný název může mít víc objednávek – rozliší je datum založení.'),
      el('div', { class: 'volby' }, (S.prehled.nazvy || []).map((n) => btn(n, () => zaloz(n)))),
      el('form', { class: 'radek', onsubmit: (e) => { e.preventDefault(); zaloz(vlastni.value); } }, vlastni, el('button', { class: 'btn hlavni', type: 'submit' }, 'Založit'))]);
  }

  /* ---------- prostřední sloupec: přidávání ---------- */
  function kresliStredHlavu() {
    const o = vybranaObj();
    napln($stredHlava, upravitelnaVybrana()
      ? el('div', { class: 'pridat-do' }, el('span', { class: 'male' }, o.stav === 'odeslano' ? 'Přidáváš do objednávky v archivu' : 'Přidáváš do'),
          el('h1', null, o.nazev))
      : el('div', { class: 'poznamka' }, o ? 'Objednávka čeká na Pohodu – teď do ní přidávat nejde. Až bude v archivu, zase to půjde.'
        : 'Vyber vlevo objednávku, nebo založ novou – pak můžeš přidávat.'));
    $rychle.disabled = !upravitelnaVybrana();
  }

  // „Už objednáno 3 kusy – ACC (Petr)“ napříč otevřenými objednávkami
  function uzObjednano(kod) {
    const nazvy = {};
    S.prehled.objednavky.forEach((o) => { if (o.stav === 'otevrena') nazvy[o.id] = o.nazev; });
    return S.prehled.polozky.filter((x) => x.kod === kod && nazvy[x.objednavka_id])
      .map((x) => J.ks(x.mnozstvi) + ' – ' + nazvy[x.objednavka_id] + (x.pridal_jmeno ? ' (' + x.pridal_jmeno + ')' : ''));
  }

  async function pridej1(kod, mnozstvi, volnyNazev) {
    const o = upravitelnaVybrana();
    if (!o) { hlaska('Nejdřív vyber vlevo objednávku.', true); return null; }
    try {
      const r = await SB.rpc('nakup_pridat', { p_objednavka: o.id, p_kod: kod, p_mnozstvi: mnozstvi, p_volny_nazev: volnyNazev || null });
      if (r && !r.nenalezeno) nacti();
      return r;
    } catch (e) { hlaska(e.message, true); return null; }
  }

  // Čtečka pípá rychle za sebou: pole se hned vyprázdní pro další kód a požadavky jdou na server popořadě.
  let frontaRychle = Promise.resolve();
  function rychleZadani() {
    const text = $rychle.value, z = J.rozeberRychle(text);
    if (!z) return;
    if (!(z.mnozstvi >= 1 && z.mnozstvi <= 100000)) { rychlaZprava('chyba', 'Počet kusů musí být 1 až 100 000.'); return; }
    $rychle.value = '';
    frontaRychle = frontaRychle.then(() => rychle1(z, text));
  }
  async function rychle1(z, text) {
    const vrat = () => { if (!$rychle.value) { $rychle.value = text; $rychle.select(); } };   // vrátí napsané, jen když mezitím nepíšeš další
    const r = await pridej1(z.kod, z.mnozstvi);
    if (!r) { vrat(); return; }
    if (r.nenalezeno) {
      rychlaZprava('pozor', 'Kód „' + z.kod + '“ v katalogu Milwaukee z Pohody není. Zkontroluj ho, nebo ho přidej jako volnou položku.',
        btn('Přidat jako volnou položku', () => oknoVolna(z.kod, z.mnozstvi), 'maly'));
      vrat();
      return;
    }
    rychlaZprava('ok', 'Přidáno ' + J.ks(r.pridano) + ': ' + r.kod + ' ' + r.nazev + (r.celkem > r.pridano ? ' – v objednávce teď ' + J.ks(r.celkem) : '') + '.');
  }
  function rychlaZprava(typ, text, tlacitko) {
    napln($rychleZprava, el('div', { class: 'poznamka ' + typ }, text, tlacitko ? [' ', tlacitko] : null));
  }

  function oknoVolna(kod, mnozstvi) {
    const k = el('input', { type: 'text', maxlength: '64', value: kod || '', required: true });
    const n = el('input', { type: 'text', maxlength: '200', required: true });
    const m = el('input', { type: 'number', class: 'pocet', min: '1', max: '100000', value: mnozstvi || 1, required: true });
    okno('Volná položka', el('form', { onsubmit: async (e) => {
      e.preventDefault();
      const r = await pridej1(k.value.trim(), parseInt(m.value, 10) || 1, n.value.trim());
      if (r && !r.nenalezeno) { zavri(); $rychle.value = ''; rychlaZprava('ok', 'Přidáno ' + J.ks(r.pridano) + ': ' + r.kod + ' ' + r.nazev + (r.volna ? ' (není v Pohodě).' : '.')); }
    } },
      el('p', { class: 'male' }, 'Artikl, který v Pohodě nemá kartu. V objednávce bude označený „není v Pohodě“ a do Pohody půjde jako textový řádek s kódem.'),
      el('label', { class: 'pole' }, 'Kód', k),
      el('label', { class: 'pole' }, 'Název', n),
      el('label', { class: 'pole' }, 'Počet kusů', m),
      el('div', { class: 'okno-pata' }, btn('Zpět', zavri), el('button', { class: 'btn hlavni', type: 'submit' }, 'Přidat'))));
    if (kod) n.focus();
  }

  let casHledani = null;
  function priHledani(q) {
    S.hledani = q;
    clearTimeout(casHledani);
    if (J.norm(q).length < 2) { S.cisloHledani++; S.vysledky = null; kresliVysledky(); return; }
    casHledani = setTimeout(hledej, 110);
  }
  async function hledej() {
    const c = ++S.cisloHledani;
    try {
      const v = await SB.rpc('nakup_hledej', { p_q: S.hledani });
      if (c !== S.cisloHledani) return;
      S.vysledky = v || [];
    } catch (e) {
      if (c !== S.cisloHledani) return;
      S.vysledky = []; hlaska(e.message, true);
    }
    kresliVysledky();
  }

  function obrazek(kod, zKatalogu) {
    const u = J.fotka(kod, zKatalogu);
    if (!u) return el('div', { class: 'fotka-neni' });
    return el('img', { class: 'fotka', src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer',
      onerror: (e) => e.target.replaceWith(el('div', { class: 'fotka-neni' })) });
  }
  const ramek = (text, trida, title) => el('span', { class: 'ramek' + (trida ? ' ' + trida : ''), title: title || null }, text);
  function skladem(stav, objednano) {
    return [Number(stav) > 0 ? ramek('Skladem ' + J.mnoz(stav), 'zel') : ramek('Není skladem', 'sede'),
      Number(objednano) > 0 ? ramek('Objednáno ' + J.mnoz(objednano), null, 'V Pohodě už objednáno u dodavatele ' + J.mnoz(objednano) + ' ks') : null];
  }
  const cenaRamek = (popis, castka, pod) => el('span', { class: 'ramek cena-r' }, el('small', null, popis), el('b', null, J.kc(castka)), pod ? el('small', null, pod) : null);
  // „Naposled koupeno“ jen ze skutečných příjemek (pohyby); „Ceník“ = nákupní cena z karty v Pohodě
  function cenyRamky(c) {
    if (!S.ja.ceny) return null;
    if (!c || (c.cenikova == null && !(c.zdroj === 'pohyby' && c.posledni_cena != null) && c.vazena == null)) return el('span', { class: 'slabe male' }, 'Nákupní cena není v Pohodě.');
    return [c.zdroj === 'pohyby' && c.posledni_cena != null ? cenaRamek('Naposled zakoupeno', c.posledni_cena, c.posledni_datum ? J.den(c.posledni_datum) : null) : null,
      c.cenikova != null ? cenaRamek('Ceníková cena', c.cenikova) : c.vazena != null ? cenaRamek('Vážená cena', c.vazena) : null];
  }

  function kresliVysledky() {
    if (S.vysledky == null) { napln($vysledky); return; }
    if (!S.vysledky.length) { napln($vysledky, el('div', { class: 'poznamka' }, 'Nic nenalezeno. Zkus jiné slovo, nebo artikl přidej přes Rychlé zadání jako volnou položku.')); return; }
    const muze = !!upravitelnaVybrana();
    napln($vysledky, S.vysledky.map((v) => {
      const pocet = el('input', { type: 'number', class: 'pocet', min: '1', max: '100000', value: '1', 'aria-label': 'Počet kusů' });
      const pridat = async () => {
        const n = parseInt(pocet.value, 10);
        if (!(n >= 1)) { pocet.focus(); return; }
        const r = await pridej1(v.kod, n);
        if (r && !r.nenalezeno) { pocet.value = '1'; pocet.blur(); hlaska('Přidáno ' + J.ks(r.pridano) + ': ' + r.nazev + (r.celkem > r.pridano ? ' (v objednávce ' + J.ks(r.celkem) + ')' : '')); }
      };
      pocet.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pridat(); } });
      const uz = uzObjednano(v.kod);
      return el('div', { class: 'vysledek' },
        obrazek(v.kod, v.fotka),
        el('div', null,
          el('div', { class: 'kod' }, v.kod, v.ean ? ' · EAN ' + v.ean : ''),
          el('div', { class: 'nazev' }, v.nazev),
          el('div', { class: 'ramky' }, skladem(v.stav, v.objednano), cenyRamky(v)),
          uz.length ? el('div', { class: 'uz' }, 'Už objednáno ' + uz.join('; ')) : null,
          el('div', { class: 'pridani' }, pocet, el('button', { class: 'btn hlavni', type: 'button', disabled: !muze, onclick: pridat }, 'Přidat'))));
    }));
  }

  /* ---------- pravý sloupec: vybraná objednávka ---------- */
  function kresliPravy() {
    const o = vybranaObj(), d = S.detail;
    if (!o) { napln($pravy, el('div', { class: 'poznamka' }, 'Tady uvidíš vybranou objednávku: položky, množství, kdo co přidal a pro koho.')); return; }
    if (!d) { napln($pravy, el('p', { class: 'cekani' }, 'Načítám objednávku…')); return; }
    const otevrena = o.stav === 'otevrena', admin = S.ja.admin;
    const ceny = {}, kat = {}, proKoho = {}, pridali = {};
    d.ceny.forEach((c) => { ceny[c.kod] = c; });
    d.katalog.forEach((k) => { kat[k.kod] = k; });
    d.pro_koho.forEach((k) => { (proKoho[k.polozka_id] = proKoho[k.polozka_id] || []).push(k); });
    d.historie.forEach((h) => {
      if (h.akce !== 'pridal' || !h.polozka_id) return;
      const p = pridali[h.polozka_id] || (pridali[h.polozka_id] = {});
      p[h.kdo_jmeno || h.kdo] = (p[h.kdo_jmeno || h.kdo] || 0) + (h.kusu || 0);
    });
    let soucet = 0, bezCeny = 0, kusu = 0;
    const upravit = jeUpravitelna(o);
    // naposledy přidané nahoře (podle posledního „přidal“ v historii – změna počtu tlačítky +/− položkou nehýbe)
    const naposled = {};
    d.historie.forEach((h) => { if (h.akce === 'pridal' && h.polozka_id && !(naposled[h.polozka_id] > h.kdy)) naposled[h.polozka_id] = h.kdy; });
    const poradi = d.polozky.slice().sort((a, b) => String(naposled[b.id] || b.pridano).localeCompare(String(naposled[a.id] || a.pridano)));
    const radky = poradi.map((p) => {
      const c = ceny[p.kod], k = kat[p.kod], pk = proKoho[p.id] || [];
      const cena = J.cenaNakupu(c);
      kusu += p.mnozstvi;
      if (cena != null) soucet += cena * p.mnozstvi; else bezCeny++;
      const kdo = Object.keys(pridali[p.id] || {});
      const kdoText = kdo.length > 1 ? kdo.map((j) => j + ' ' + pridali[p.id][j] + ' ks').join(', ') : (p.pridal_jmeno || p.pridal);
      const pocet = el('input', { type: 'number', min: '1', max: '100000', value: p.mnozstvi, 'aria-label': 'Počet kusů',
        onchange: (e) => { const n = parseInt(e.target.value, 10); if (n >= 1 && n !== p.mnozstvi) akce(() => SB.rpc('nakup_mnozstvi', { p_polozka: p.id, p_nove: n })); else e.target.value = p.mnozstvi; },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
      const o1 = (n) => akce(() => SB.rpc('nakup_mnozstvi', { p_polozka: p.id, p_o_kolik: n }));
      return el('div', { class: 'polozka' },
        el('div', { class: 'p-foto' }, obrazek(p.kod, k && k.fotka),
          p.volna ? ramek('Není v Pohodě', 'zlu') : (k ? skladem(k.stav, k.objednano) : ramek('Už není v katalogu', 'sede'))),
        el('div', { class: 'p-telo' },
          el('div', { class: 'kod' }, p.kod, el('span', { class: 'kdo' }, ' · Přidal ' + kdoText + ' · ' + J.kdy(p.pridano, S.prehled.ted))),
          el('div', { class: 'nazev' }, p.nazev),
          el('div', { class: 'ramky' }, cenyRamky(c)),
          proKohoPole(p, pk, upravit)),
        el('div', { class: 'p-vpravo' },
          upravit
            ? el('div', { class: 'radek' },
                el('span', { class: 'kroky' }, el('button', { type: 'button', disabled: p.mnozstvi <= 1, 'aria-label': 'Ubrat', onclick: () => o1(-1) }, '−'), pocet,
                  el('button', { type: 'button', 'aria-label': 'Přidat', onclick: () => o1(1) }, '+')),
                el('button', { class: 'krizek', type: 'button', title: 'Smazat položku', 'aria-label': 'Smazat položku', onclick: async () => {
                  if (await potvrd('Smazat položku?', el('p', null, p.kod + ' ' + p.nazev + ' (' + J.ks(p.mnozstvi) + '). V historii objednávky zůstane zapsáno, kdo ji smazal.'), 'Smazat')) akce(() => SB.rpc('nakup_smazat', { p_polozka: p.id }), 'Položka smazána.');
                } }, '×'))
            : el('b', { class: 'ks' }, J.ks(p.mnozstvi)),
          S.ja.ceny ? (cena != null ? el('div', { class: 'celkem' }, el('small', null, J.ks(p.mnozstvi) + ' × ' + J.kc(cena)), el('span', { class: 'ramek velky' }, J.kc(cena * p.mnozstvi)))
            : el('div', { class: 'celkem slabe male' }, 'bez nákupní ceny')) : null));
    });

    const stavText = otevrena ? 'Otevřená · založil ' + (o.zalozil_jmeno || o.zalozil) + ' ' + J.kdy(o.zalozeno, S.prehled.ted)
      : o.stav === 'ceka' ? 'Čeká na Pohodu · uzavřel ' + (o.uzavrel_jmeno || o.uzavrel) + ' ' + J.kdy(o.uzavreno, S.prehled.ted)
        : 'V archivu · ' + (o.cislo_pohoda ? 'číslo z Pohody ' + o.cislo_pohoda : (o.rucne ? 'uzavřeno' : 'odesláno')) + ' · ' + J.den(o.odeslano || o.uzavreno);
    // otevřenou objednávku správce uzavírá tlačítky dole (stažením jde rovnou do archivu); jinak jen stáhnout znovu
    const dole = otevrena && admin;
    const tl = [btn('Historie', () => oknoHistorie(o, d), 'maly'),
      d.polozky.length && !dole ? btn('Excel pro dodavatele', () => excel(o, d), 'maly') : null,
      d.polozky.length && !dole ? btn('Stáhnout XML', async () => {
        if (o.stav !== 'odeslano' || await potvrd('Stáhnout XML znovu?', el('p', null, 'Objednávka už je v archivu. Když XML znovu naimportuješ do Pohody, vznikne tam druhá celá objednávka. Na doplněné kusy raději založ novou objednávku.'), 'Stáhnout')) stahniXml(o, d);
      }, 'maly') : null];
    const info = [];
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
    if (o.stav !== 'otevrena' && admin) tl.push(btn('Zkopírovat do nové', async () => {
      const r = await akce(() => SB.rpc('nakup_kopirovat', { p_objednavka: o.id }), 'Kopie založena mezi otevřenými.');
      if (r && r.id) vyber(r.id);
    }, 'maly'));

    napln($pravy, 
      el('div', { class: 'hlava-obj' }, el('h1', null, o.nazev), el('div', { class: 'tl' }, tl)),
      el('div', { class: 'pod' }, stavText),
      info,
      radky.length ? radky : el('div', { class: 'poznamka' }, 'Objednávka je zatím prázdná. Přidej první položku přes Rychlé zadání nebo Hledání.'),
      radky.length ? el('div', { class: 'soucet' },
        el('span', null, polozek(d.polozky.length) + ' · ' + J.ks(kusu)),
        S.ja.ceny ? el('span', null, 'Součet v nákupních cenách ', el('b', null, J.kc(soucet)), bezCeny ? el('span', { class: 'slabe male' }, ' (' + bezCeny + '× bez ceny)') : null) : null) : null,
      dole ? el('div', { class: 'pata-obj' },
        btn('Zrušit objednávku', async () => {
          if (await potvrd('Zrušit objednávku „' + o.nazev + '“?', el('p', null, 'Objednávka zmizí ze seznamu. Nic se nemaže – v databázi zůstane i s historií.'), 'Zrušit objednávku')) akce(() => SB.rpc('nakup_zrusit', { p_objednavka: o.id }), 'Objednávka zrušena.');
        }),
        el('span', { class: 'vpravo' }),
        el('button', { class: 'btn', type: 'button', disabled: !d.polozky.length, title: 'Stáhne Excel a objednávku přesune do archivu', onclick: () => uzavriStazenim(o, d, 'excel') }, 'Excel pro dodavatele'),
        el('button', { class: 'btn', type: 'button', disabled: !d.polozky.length, title: 'Stáhne XML pro Pohodu a objednávku přesune do archivu', onclick: () => uzavriStazenim(o, d, 'xml') }, 'Stáhnout XML'),
        el('button', { class: 'btn hlavni', type: 'button', disabled: !d.polozky.length, onclick: () => oknoUzavrit(o, d, soucet, bezCeny, kusu) }, 'Uzavřít a odeslat do Pohody')) : null,
      dole && d.polozky.length ? el('p', { class: 'vysvetlivka vpravo-t' }, 'Excel nebo XML se stáhne a objednávka se tím uzavře a přesune do archivu, kde ji jde dál upravovat.') : null,
      otevrena && !admin && radky.length ? el('p', { class: 'vysvetlivka' }, 'Uzavřít a odeslat objednávku do Pohody smí jen správce.') : null);
  }

  function oknoUzavrit(o, d, soucet, bezCeny, kusu) {
    const volne = d.polozky.filter((p) => p.volna);
    const odesilani = S.prehled.pomocnik && S.prehled.pomocnik.odesilat;
    okno('Uzavřít objednávku „' + o.nazev + '“', [
      el('p', null, polozek(d.polozky.length) + ', ' + J.ks(kusu) + (S.ja.ceny ? ', součet v nákupních cenách ' + J.kc(soucet) + (bezCeny ? ' (' + polozek(bezCeny) + ' bez ceny)' : '') : '') + '.'),
      volne.length ? el('div', { class: 'poznamka pozor' }, 'Není v Pohodě (půjde jako textový řádek): ', volne.map((p) => p.kod + ' ' + p.nazev).join('; ')) : null,
      el('div', { class: 'poznamka' }, odesilani
        ? 'Po uzavření už objednávku nejde měnit. Pomocník Pohoda ji založí jako vydanou objednávku u dodavatele ' + C.dodavatel.nazev + ' a zapíše sem její číslo.'
        : 'Po uzavření už objednávku nejde měnit. Automatické odesílání do Pohody zatím není zapnuté – objednávka počká v „Čeká na Pohodu“, kde stáhneš XML pro ruční import.'),
      el('div', { class: 'okno-pata' }, btn('Zpět', zavri),
        btn('Uzavřít a odeslat do Pohody', () => { zavri(); akce(() => SB.rpc('nakup_uzavrit', { p_objednavka: o.id }), 'Objednávka uzavřena.'); }, 'hlavni'))]);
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
      return p ? p.kod + ' ' + k.kusu + ' ks: ' + [k.jmeno, k.telefon, k.email, k.poznamka].filter(Boolean).join(', ') : '';
    }).filter(Boolean);
    const text = J.xmlObjednavky({ id: o.id, nazev: o.nazev, datum: J.iso(new Date()),
      poznamka: 'Objednávky V2 – ' + o.nazev + (radky.length ? '\nPro koho:\n' + radky.join('\n') : ''),
      polozky: d.polozky.map((p) => ({ kod: p.kod, nazev: p.nazev, mnozstvi: p.mnozstvi, volna: p.volna, cena: ceny[p.kod] })) });
    stahni(new Blob([text], { type: 'application/xml' }), 'objednavka_' + J.doSouboru(o.nazev) + '_' + J.iso(new Date()) + '.xml');
    if (!S.ja.ceny) hlaska('XML je bez nákupních cen – nemáš je zapnuté.');
  }

  /* ---------- pro koho: rovnou v řádku, ukládá se samo (bez potvrzování) ---------- */
  // „Novák 777 123 456 novak@x.cz“ → e-mail a telefon se poznají samy, zbytek je jméno
  function rozeberZakaznika(text) {
    let t = ' ' + String(text || '').replace(/[·•]/g, ' ') + ' ';
    const mail = (t.match(/[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/) || [''])[0];
    if (mail) t = t.replace(mail, ' ');
    const tel = (t.match(/(\+?\d[\d ]{7,}\d)/) || [''])[0].trim();
    if (tel) t = t.replace(tel, ' ');
    return { jmeno: t.replace(/\s+/g, ' ').replace(/^[\s,;–-]+|[\s,;–-]+$/g, ''), telefon: tel, email: mail };
  }
  const textZakaznika = (x) => [x.jmeno, x.telefon, x.email, x.poznamka].filter(Boolean).join(' · ');
  const textPole = (x) => [x.jmeno, x.telefon, x.email].filter(Boolean).join(' · ');   // poznámka zůstává zvlášť
  let ukladaSe = 0;   // běžící automatická uložení „pro koho“ – mezitím se nepřekresluje
  const stavZakaznika = (x) => x.stav === 'naskladneno' ? ramek('naskladněno', 'zel') : x.stav === 'vyrizeno' ? ramek('vyřízeno', 'sede') : null;

  function proKohoPole(p, pk, upravit) {
    if (!S.ja.overeny) return pk.length || upravit ? el('div', { class: 'pro-koho slabe male' }, 'Pro koho uvidíš po odemknutí druhým heslem.') : null;
    const prvni = pk[0] || null, dalsi = pk.slice(1);
    let id = prvni ? prvni.id : null, kusu = prvni ? prvni.kusu : null, ulozeny = prvni ? textPole(prvni) : '', fronta = Promise.resolve(), cas = null;
    const poznamka = prvni ? prvni.poznamka : null;
    const znacka = el('span', { class: 'ulozeno' });
    const uloz = () => {
      clearTimeout(cas);
      ukladaSe++;
      fronta = fronta.then(async () => {
        const text = pole.value.trim();
        if (text === ulozeny) return;
        const z = rozeberZakaznika(text);
        if (z.jmeno.length > 120 || z.telefon.length > 40 || z.email.length > 120) {
          znacka.textContent = 'Neuloženo – jméno je moc dlouhé (nejvýš 120 znaků).'; znacka.className = 'ulozeno chyba'; return;
        }
        znacka.textContent = 'Ukládám…'; znacka.className = 'ulozeno';
        try {
          if (!text) {
            if (id && !poznamka) { await SB.rpc('nakup_pro_koho_smaz', { p_id: id }); id = null; kusu = null; }
            else if (id) await SB.rpc('nakup_pro_koho_uloz', { p_polozka: p.id, p_id: id, p_kusu: kusu, p_jmeno: null, p_telefon: null, p_email: null, p_poznamka: poznamka });
          } else {
            // nový zákazník = celé množství položky; u existujícího se počet kusů nemění
            if (!id) kusu = Math.max(1, Math.min(p.mnozstvi, 100000));
            const r = await SB.rpc('nakup_pro_koho_uloz', { p_polozka: p.id, p_id: id, p_kusu: kusu,
              p_jmeno: z.jmeno, p_telefon: z.telefon, p_email: z.email, p_poznamka: poznamka });
            if (r && r.id) id = r.id;
          }
          ulozeny = text; znacka.textContent = 'Uloženo ✓'; znacka.className = 'ulozeno ok';
        } catch (e) { znacka.textContent = 'Neuloženo – ' + e.message; znacka.className = 'ulozeno chyba'; }
      }).finally(() => { ukladaSe--; if (!ukladaSe) zmenaOdJinud(); });
    };
    const pole = el('input', { type: 'text', class: 'pro-koho-pole', maxlength: '260', value: ulozeny, disabled: !upravit,
      placeholder: upravit ? 'Pro koho – jméno, telefon, e-mail (ukládá se samo)' : '', 'aria-label': 'Pro koho',
      oninput: () => { clearTimeout(cas); znacka.textContent = ''; cas = setTimeout(uloz, 900); },
      onchange: uloz, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } });
    if (!upravit && !pk.length) return null;
    return el('div', { class: 'pro-koho' },
      el('div', { class: 'radek' }, pole, prvni ? stavZakaznika(prvni) : null, znacka),
      poznamka ? el('div', { class: 'dalsi male' }, 'Poznámka: ' + poznamka) : null,
      dalsi.map((x) => el('div', { class: 'radek dalsi' }, el('span', null, J.ks(x.kusu) + ': ' + textZakaznika(x)), stavZakaznika(x),
        upravit ? el('button', { class: 'krizek', type: 'button', title: 'Smazat', 'aria-label': 'Smazat zákazníka',
          onclick: () => akce(() => SB.rpc('nakup_pro_koho_smaz', { p_id: x.id })) }, '×') : null)));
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
          el('td', null, k.telefon || '', k.telefon && k.email ? el('br') : null, k.email || ''),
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
