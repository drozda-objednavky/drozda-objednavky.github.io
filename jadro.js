/* Jádro bez obrazovky: text pro hledání, rychlé zadání, co je Milwaukee, pravidla nákupních cen,
   XML vydané objednávky pro Pohodu, formáty. Stejná pravidla má Pomocník Pohoda (pomocnik/pomocnik.py). */
window.JADRO = (function () {
  'use strict';
  const C = window.NAKUP_CONFIG || {};

  // malá písmena, bez háčků a čárek, bez mezer a pomlček („M18 FPD3-502X“ → „m18fpd3502x“)
  const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

  // rychlé zadání: „kód“ nebo „kód množství“ → { kod, mnozstvi } (bez množství = 1); špatné množství → mnozstvi 0
  function rozeberRychle(text) {
    const t = String(text || '').trim().replace(/\s+/g, ' ');
    if (!t) return null;
    const m = /^(.+?) (\d{1,6})$/.exec(t);
    if (m) return { kod: m[1], mnozstvi: parseInt(m[2], 10) };
    return { kod: t, mnozstvi: 1 };
  }

  // Co je „Milwaukee“ (pravidlo z Objednávkovače v01): výrobce / dodavatel Milwaukee, nebo kód 48…/49… (aspoň 8 číslic);
  // karta s cizí značkou v názvu nebo výrobci se nebere.
  const JINE_ZNACKY = /husqvarna|stihl|rawlplug|xtline|bosch|dewalt|makita|mareld|toughbuilt|einhell|narex|bessey|hikoki|metabo|festool/i;
  function jeMilwaukee(k) {
    const t = (k.nazev || '') + ' ' + (k.vyrobce || '');
    if (JINE_ZNACKY.test(t)) return false;
    if (/milw\w{2}kee/i.test(t + ' ' + (k.dodavatel || ''))) return true;
    return /^(48|49)\d{6,}$/.test(k.kod || '');
  }

  const cislo = (x) => {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    const n = parseFloat(String(x == null ? '' : x).replace(/[\s ]/g, '').replace(',', '.'));
    return isFinite(n) ? n : null;
  };
  const na2 = (n) => Math.round(n * 100) / 100;
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  // datum z exportu Pohody: pořadové číslo Excelu, „2026-03-15“, „15.03.2026“ → „RRRR-MM-DD“ nebo ''
  function datumZExportu(x) {
    if (typeof x === 'number' && x > 20000 && x < 80000) {
      const d = new Date(Math.round((Math.floor(x) - 25569) * 86400000));
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    }
    const s = String(x == null ? '' : x).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(s);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return '';
  }

  /* Poslední nákup podle pravidel appky Slevy (nakupni.py):
     promo = nákup pod 10 % prodejní ceny (bez ceny: do 2 Kč); pak z ostatních medián a pryč vše pod 50 % a nad 200 % (aspoň 3 nákupy).
     prijmy: [{ datum, cena, ks }] → nejnovější platný nákup nebo null */
  const jePromo = (cena, cenik) => (cenik ? cena < cenik * 0.10 : cena <= 2);
  /* Cena pro součet a XML objednávky: ceníková (nákupní z karty v Pohodě), když chybí, vážená. Stejně v pomocnik.py. */
  const cenaNakupu = (c) => (c && c.cenikova != null ? c.cenikova : c && c.vazena != null ? c.vazena : null);

  function posledniNakup(prijmy, cenik) {
    let platne = (prijmy || []).filter((p) => !jePromo(p.cena, cenik));
    if (platne.length >= 3) {
      const s = platne.map((p) => p.cena).sort((a, b) => a - b);
      const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      platne = platne.filter((p) => p.cena >= med * 0.5 && p.cena <= med * 2);
    }
    platne.sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0));
    return platne[0] || null;
  }

  const SLOUPCE_ZASOBY = ['Kód', 'Čárkód', 'Název', 'Stav zásoby', 'Obj V', 'Nákupní', 'Vážená', 'Prodejní', 'Výrobce', 'Dodavatel'];
  const POVINNE_ZASOBY = ['Kód', 'Název', 'Stav zásoby', 'Vážená', 'Výrobce'];
  const SLOUPCE_POHYBY = ['Kód', 'Datum', 'Číslo', 'Pohyb', 'Agenda', 'Množství', 'Částka'];
  const AGENDY_PRIJMU = ['Příjemky', 'Přijaté faktury'];

  /* Z exportů Pohody (Zásoby + volitelně Pohyby) udělá karty k nahrání – JEN Milwaukee, jen dohodnutá pole.
     → { karty, vsech, zPohybu, zKarty, bezCeny } */
  function kartyZExportu(zasoby, pohyby, dnes) {
    const dnesIso = iso(dnes || new Date());
    const od = new Date(dnes || new Date()); od.setDate(od.getDate() - 365);
    const odIso = iso(od);
    const prijmy = {};
    for (const r of pohyby || []) {
      const kod = String(r['Kód'] == null ? '' : r['Kód']).trim();
      if (!kod || String(r['Pohyb'] || '').trim() !== 'Příjem' || AGENDY_PRIJMU.indexOf(String(r['Agenda'] || '').trim()) < 0) continue;
      const d = datumZExportu(r['Datum']);
      if (!d || d < odIso || d > dnesIso) continue;
      if (d.slice(5) === '01-01' && String(r['Číslo'] || '').indexOf('SP00000-') >= 0) continue;   // počáteční stav k 1. 1. není nákup
      const ks = cislo(r['Množství']), cena = cislo(r['Částka']);
      if (ks == null || cena == null || ks <= 0 || cena <= 0) continue;                            // opravy, vratky, nulové ceny
      (prijmy[kod] = prijmy[kod] || []).push({ datum: d, cena: cena, ks: ks });
    }
    const podle = {};
    let vsech = 0;
    for (const r of zasoby || []) {
      const kod = String(r['Kód'] == null ? '' : r['Kód']).trim();
      if (!kod || kod.length > 64) continue;
      vsech++;
      const nazev = String(r['Název'] == null ? '' : r['Název']).replace(/\s+/g, ' ').trim();
      if (!nazev || !jeMilwaukee({ kod: kod, nazev: nazev, vyrobce: String(r['Výrobce'] || ''), dodavatel: String(r['Dodavatel'] || '') })) continue;
      const stav = cislo(r['Stav zásoby']) || 0, obj = cislo(r['Obj V']) || 0;
      if (podle[kod]) { podle[kod].stav += stav; podle[kod].objednano += obj; continue; }   // stejný kód víckrát = sečíst sklad
      let ean = String(r['Čárkód'] == null ? '' : r['Čárkód']).trim().replace(/\.0$/, '');
      if (ean.length > 20) ean = '';
      const cenik = cislo(r['Prodejní']) || 0, vazena = cislo(r['Vážená']), nakupni = cislo(r['Nákupní']);
      const k = { kod: kod, ean: ean, nazev: nazev.slice(0, 200), stav: stav, objednano: obj,
        vazena: vazena && vazena > 0 ? na2(vazena) : null, cenikova: nakupni && nakupni > 0 && !jePromo(nakupni, cenik) ? na2(nakupni) : null,
        prodejni: cenik > 0 ? na2(cenik) : null,   // ceník Milwaukee bez DPH – jen k zobrazení
        posledni_cena: null, posledni_datum: null, posledni_ks: null, zdroj: null };
      const p = posledniNakup(prijmy[kod], cenik);
      if (p) { k.posledni_cena = na2(p.cena); k.posledni_datum = p.datum; k.posledni_ks = p.ks; k.zdroj = 'pohyby'; }
      else if (nakupni && nakupni > 0 && !jePromo(nakupni, cenik)) { k.posledni_cena = na2(nakupni); k.zdroj = 'z karty'; }
      podle[kod] = k;
    }
    const karty = Object.keys(podle).map((k) => podle[k]);
    return { karty: karty, vsech: vsech,
      zPohybu: karty.filter((k) => k.zdroj === 'pohyby').length,
      zKarty: karty.filter((k) => k.zdroj === 'z karty').length,
      bezCeny: karty.filter((k) => k.vazena == null && k.posledni_cena == null).length };
  }

  /* ---------- fotka podle kódu (Objednávkovač v01) ---------- */
  const FOTKY = 'https://milwaukee-media-images.s3.amazonaws.com/';
  function fotka(kod, zKatalogu) {
    if (zKatalogu && String(zKatalogu).indexOf(FOTKY) === 0) return String(zKatalogu);
    return /^\d{6,}$/.test(kod || '') ? FOTKY + 'hi/' + kod + '--Hero_1.jpg' : '';
  }

  /* ---------- XML vydané objednávky pro Pohodu ----------
     Soubor je čisté ASCII (háčky jako číselné znaky) s hlavičkou Windows-1250 – Pohoda není Unicode.
     o = { id, nazev, datum, poznamka, polozky: [{ kod, nazev, mnozstvi, volna, cena }] }
     poznamka jde do interní poznámky (ord:intNote) – jen tam smí být údaje zákazníků, nikdy do ord:text. */
  const xml = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/\r?\n/g, '&#13;&#10;')
    .replace(/[^\u0000-\u007F]/gu, (z) => '&#' + z.codePointAt(0) + ';');
  function xmlObjednavky(o) {
    const radky = o.polozky.map((p) => {
      const text = p.volna ? p.kod + ' - ' + p.nazev : p.nazev;
      return '      <ord:orderItem>\n' +
        '        <ord:text>' + xml(Array.from(text).slice(0, 90).join('')) + '</ord:text>\n' +
        '        <ord:quantity>' + Number(p.mnozstvi) + '</ord:quantity>\n' +
        (p.cena != null && isFinite(p.cena) ? '        <ord:homeCurrency><typ:unitPrice>' + na2(p.cena) + '</typ:unitPrice></ord:homeCurrency>\n' : '') +
        (p.volna ? '' : '        <ord:stockItem><typ:stockItem><typ:ids>' + xml(p.kod) + '</typ:ids></typ:stockItem></ord:stockItem>\n') +
        '      </ord:orderItem>';
    }).join('\n');
    return '<?xml version="1.0" encoding="Windows-1250"?>\n' +
      '<dat:dataPack version="2.0" id="' + xml(o.id) + '" ico="' + xml(C.firma.ico) + '" application="Objednavky V2" note="' + xml('Objednávky V2 – ' + o.nazev) + '"\n' +
      '  xmlns:dat="http://www.stormware.cz/schema/version_2/data.xsd"\n' +
      '  xmlns:ord="http://www.stormware.cz/schema/version_2/order.xsd"\n' +
      '  xmlns:typ="http://www.stormware.cz/schema/version_2/type.xsd">\n' +
      '  <dat:dataPackItem version="2.0" id="' + xml(o.id) + '">\n' +
      '    <ord:order version="2.0">\n' +
      '      <ord:orderHeader>\n' +
      '        <ord:orderType>issuedOrder</ord:orderType>\n' +
      '        <ord:date>' + xml(o.datum) + '</ord:date>\n' +
      '        <ord:text>' + xml(('Objednávka Milwaukee – ' + o.nazev).slice(0, 240)) + '</ord:text>\n' +
      '        <ord:partnerIdentity><typ:address>\n' +
      '          <typ:company>' + xml(C.dodavatel.nazev) + '</typ:company>\n' +
      '          <typ:ico>' + xml(C.dodavatel.ico) + '</typ:ico>\n' +
      '        </typ:address></ord:partnerIdentity>\n' +
      (o.poznamka ? '        <ord:intNote>' + xml(o.poznamka) + '</ord:intNote>\n' : '') +
      '      </ord:orderHeader>\n' +
      '      <ord:orderDetail>\n' + radky + '\n      </ord:orderDetail>\n' +
      '    </ord:order>\n' +
      '  </dat:dataPackItem>\n' +
      '</dat:dataPack>\n';
  }

  /* ---------- formáty ---------- */
  const kc = (n) => (n == null || !isFinite(n) ? '–' : Number(n).toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kč');
  const ks = (n) => { const a = Math.abs(Math.round(n)); return n + ' ' + (a === 1 ? 'kus' : a >= 2 && a <= 4 ? 'kusy' : 'kusů'); };
  const mnoz = (n) => (n == null ? '–' : Number(n).toLocaleString('cs-CZ', { maximumFractionDigits: 2 }));
  function den(x) { const d = new Date(x); return isNaN(d) ? '' : d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear(); }
  function kdy(x, ted) {   // „dnes 13:00“, „včera 7:30“, „3. 12. 13:00“
    const d = new Date(x);
    if (isNaN(d)) return '';
    const t = ted ? new Date(ted) : new Date();
    const cas = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
    const pulnoc = (y) => new Date(y.getFullYear(), y.getMonth(), y.getDate()).getTime();
    const rozdil = Math.round((pulnoc(t) - pulnoc(d)) / 86400000);
    if (rozdil === 0) return 'dnes ' + cas;
    if (rozdil === 1) return 'včera ' + cas;
    return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + (d.getFullYear() !== t.getFullYear() ? d.getFullYear() + ' ' : '') + cas;
  }
  const doSouboru = (s) => norm(s).slice(0, 40) || 'objednavka';

  return { norm: norm, rozeberRychle: rozeberRychle, jeMilwaukee: jeMilwaukee, posledniNakup: posledniNakup, cenaNakupu: cenaNakupu, kartyZExportu: kartyZExportu,
    datumZExportu: datumZExportu, fotka: fotka, xmlObjednavky: xmlObjednavky, kc: kc, ks: ks, mnoz: mnoz, den: den, kdy: kdy, iso: iso,
    doSouboru: doSouboru, SLOUPCE_ZASOBY: SLOUPCE_ZASOBY, POVINNE_ZASOBY: POVINNE_ZASOBY, SLOUPCE_POHYBY: SLOUPCE_POHYBY };
})();
