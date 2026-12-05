/* Čtení a zápis .xlsx bez cizí knihovny.
   Čtení: export z Pohody má i 70 MB po rozbalení → čte se proudem a berou se jen potřebné sloupce.
   Zápis: malý sešit s jedním listem; text jde vždy jako text (nikdy jako vzorec). */
(function () {
  'use strict';
  const MAX_SOUBOR = 80 * 1024 * 1024;     // zabalený soubor
  const MAX_ROZBALENO = 600 * 1024 * 1024; // jeden list po rozbalení (ochrana proti „zip bombě“)
  const dek = new TextDecoder();
  const enk = new TextEncoder();

  function obsahZipu(buf) {
    const v = new DataView(buf), n = buf.byteLength;
    let i = n - 22;
    const min = Math.max(0, n - 22 - 65535);
    while (i >= min && v.getUint32(i, true) !== 0x06054b50) i--;
    if (i < min) throw new Error('Tohle není soubor .xlsx (Excel).');
    const pocet = v.getUint16(i + 10, true);
    let o = v.getUint32(i + 16, true);
    const s = {};
    for (let k = 0; k < pocet; k++) {
      if (o + 46 > n || v.getUint32(o, true) !== 0x02014b50) throw new Error('Soubor .xlsx je poškozený.');
      const dn = v.getUint16(o + 28, true), de = v.getUint16(o + 30, true), dk = v.getUint16(o + 32, true);
      s[dek.decode(new Uint8Array(buf, o + 46, dn))] = { metoda: v.getUint16(o + 10, true), komp: v.getUint32(o + 20, true),
        velikost: v.getUint32(o + 24, true), misto: v.getUint32(o + 42, true) };
      o += 46 + dn + de + dk;
    }
    return s;
  }

  function proudTextu(buf, z) {
    const v = new DataView(buf);
    if (z.velikost > MAX_ROZBALENO) throw new Error('Soubor je po rozbalení podezřele velký – appka ho nečte.');
    if (z.misto + 30 > buf.byteLength || v.getUint32(z.misto, true) !== 0x04034b50) throw new Error('Soubor .xlsx je poškozený.');
    const zacatek = z.misto + 30 + v.getUint16(z.misto + 26, true) + v.getUint16(z.misto + 28, true);
    let s = new Blob([new Uint8Array(buf, zacatek, z.komp)]).stream();
    if (z.metoda === 8) s = s.pipeThrough(new DecompressionStream('deflate-raw'));
    else if (z.metoda !== 0) throw new Error('Soubor .xlsx má neznámé zabalení.');
    return s.pipeThrough(new TextDecoderStream('utf-8')).getReader();
  }

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function zXml(s) {
    if (s.indexOf('&') >= 0) {
      s = s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, x) =>
        x[0] === '#' ? String.fromCodePoint(x[1] === 'x' ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10)) : ENT[x]);
    }
    if (s.indexOf('_x') >= 0) s = s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
    return s;
  }
  const RE_T = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  function textZ(kus) {
    let out = '', m;
    RE_T.lastIndex = 0;
    while ((m = RE_T.exec(kus))) out += m[1];
    return zXml(out);
  }

  async function sdileneTexty(buf, z) {
    const out = [];
    if (!z) return out;
    const r = proudTextu(buf, z);
    let b = '';
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      b += value;
      let i;
      while ((i = b.indexOf('</si>')) >= 0) {
        const kus = b.slice(0, i);
        b = b.slice(i + 5);
        const od = kus.lastIndexOf('<si');
        const pred = kus.slice(0, od).match(/<si\s*\/>/g);   // prázdné položky před touhle
        if (pred) for (let k = 0; k < pred.length; k++) out.push('');
        out.push(textZ(kus.slice(od)));
      }
    }
    return out;
  }

  const RE_C = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  function bunky(radek, sst, jen) {
    const out = {};
    let m;
    RE_C.lastIndex = 0;
    while ((m = RE_C.exec(radek))) {
      const a = m[1], r = /(?:^|\s)r="([A-Z]+)\d+"/.exec(a);
      if (!r || (jen && !(r[1] in jen)) || m[2] === undefined) continue;
      const t = /(?:^|\s)t="(\w+)"/.exec(a), typ = t ? t[1] : 'n';
      let h;
      if (typ === 'inlineStr') h = textZ(m[2]);
      else {
        const v = /<v>([^<]*)<\/v>/.exec(m[2]);
        if (!v) continue;
        if (typ === 's') h = sst[parseInt(v[1], 10)] || '';
        else if (typ === 'b') h = v[1] === '1';
        else if (typ === 'str' || typ === 'e') h = zXml(v[1]);
        else { h = parseFloat(v[1]); if (!isFinite(h)) continue; }
      }
      out[r[1]] = h;
    }
    return out;
  }

  /* Přečte první list. sloupce = názvy sloupců z prvního řádku, které chceme.
     → { radky: [{název: hodnota}], chybi: [názvy, které v souboru nejsou], celkem } */
  async function cti(soubor, sloupce) {
    if (!soubor || soubor.size > MAX_SOUBOR) throw new Error('Soubor je moc velký (nejvýš 80 MB).');
    if (typeof DecompressionStream !== 'function') throw new Error('Tenhle prohlížeč neumí číst Excel – použij aktuální Chrome, Edge nebo Safari.');
    const buf = await soubor.arrayBuffer();
    const zip = obsahZipu(buf);
    const jmeno = zip['xl/worksheets/sheet1.xml'] ? 'xl/worksheets/sheet1.xml'
      : Object.keys(zip).filter((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k)).sort()[0];
    if (!jmeno) throw new Error('V souboru není žádný list.');
    const sst = await sdileneTexty(buf, zip['xl/sharedStrings.xml']);
    const r = proudTextu(buf, zip[jmeno]);
    const radky = [];
    let b = '', jen = null, celkem = 0, chybi = sloupce.slice();
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      b += value;
      let i;
      while ((i = b.indexOf('</row>')) >= 0) {
        const kus = b.slice(0, i);
        b = b.slice(i + 6);
        const radek = kus.slice(kus.lastIndexOf('<row'));
        if (!jen) {   // první řádek = názvy sloupců
          const hlava = bunky(radek, sst, null);
          jen = {};
          for (const pismeno in hlava) {
            const nazev = String(hlava[pismeno]).trim();
            if (sloupce.indexOf(nazev) >= 0 && chybi.indexOf(nazev) >= 0) { jen[pismeno] = nazev; chybi.splice(chybi.indexOf(nazev), 1); }
          }
          continue;
        }
        celkem++;
        const hod = bunky(radek, sst, jen), o = {};
        let neco = false;
        for (const pismeno in hod) { o[jen[pismeno]] = hod[pismeno]; neco = true; }
        if (neco) radky.push(o);
      }
      if (b.length > 50 * 1024 * 1024) throw new Error('Soubor má nečekaný tvar – appka ho nečte.');
    }
    return { radky: radky, chybi: chybi, celkem: celkem };
  }

  /* ---------- zápis ---------- */
  const CRC = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function zabal(soubory) {   // ZIP bez komprese
    const casti = [], adresar = [];
    let misto = 0;
    for (const s of soubory) {
      const jm = enk.encode(s.jmeno), data = enk.encode(s.text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, jm.length, true);
      const a = new DataView(new ArrayBuffer(46));
      a.setUint32(0, 0x02014b50, true); a.setUint16(4, 20, true); a.setUint16(6, 20, true); a.setUint16(8, 0x0800, true);
      a.setUint16(14, 0x21, true);
      a.setUint32(16, crc, true); a.setUint32(20, data.length, true); a.setUint32(24, data.length, true); a.setUint16(28, jm.length, true);
      a.setUint32(42, misto, true);
      casti.push(h.buffer, jm, data);
      adresar.push(a.buffer, jm);
      misto += 30 + jm.length + data.length;
    }
    let delka = 0;
    for (const x of adresar) delka += x.byteLength;
    const k = new DataView(new ArrayBuffer(22));
    k.setUint32(0, 0x06054b50, true); k.setUint16(8, soubory.length, true); k.setUint16(10, soubory.length, true);
    k.setUint32(12, delka, true); k.setUint32(16, misto, true);
    return new Blob(casti.concat(adresar, [k.buffer]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  const doXml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function pismeno(i) { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }

  /* radky = pole polí (text nebo číslo), sirky = šířky sloupců ve znacích → Blob .xlsx */
  function vyrob(nazevListu, radky, sirky) {
    let x = '';
    radky.forEach((radek, r) => {
      x += '<row r="' + (r + 1) + '">';
      radek.forEach((h, c) => {
        const kde = pismeno(c) + (r + 1);
        if (typeof h === 'number' && isFinite(h)) x += '<c r="' + kde + '"><v>' + h + '</v></c>';
        else if (h != null && h !== '') x += '<c r="' + kde + '" t="inlineStr"><is><t xml:space="preserve">' + doXml(h) + '</t></is></c>';
      });
      x += '</row>';
    });
    const cols = (sirky || []).map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('');
    const hl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    return zabal([
      { jmeno: '[Content_Types].xml', text: hl + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
      { jmeno: '_rels/.rels', text: hl + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { jmeno: 'xl/workbook.xml', text: hl + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + doXml(String(nazevListu).replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31) || 'List') + '" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { jmeno: 'xl/_rels/workbook.xml.rels', text: hl + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
      { jmeno: 'xl/worksheets/sheet1.xml', text: hl + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + (cols ? '<cols>' + cols + '</cols>' : '') + '<sheetData>' + x + '</sheetData></worksheet>' }
    ]);
  }

  window.XLSX_MALY = { cti: cti, vyrob: vyrob };
})();
