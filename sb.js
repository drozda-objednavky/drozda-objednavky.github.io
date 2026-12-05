/* Spojení se Supabase – vlastní malý klient (žádná cizí knihovna na stránce).
   Přihlášení, volání funkcí databáze a živé změny.
   Přihlášení drží jen sessionStorage téhle záložky (žádné cookies, žádné localStorage). */
(function () {
  'use strict';
  const C = window.NAKUP_CONFIG;
  const ULOZISTE = 'nakup-prihlaseni';
  let sezeni = null;      // { access_token, refresh_token, expires_at }
  let obnovuje = null;    // rozdělaná obnova tokenu (jen jedna naráz)
  const priZmeneTokenu = new Set();

  class Chyba extends Error {
    constructor(text, status, kod) { super(text); this.status = status || 0; this.kod = kod || ''; }
  }

  function uloz(s) {
    sezeni = s && s.access_token ? { access_token: s.access_token, refresh_token: s.refresh_token,
      expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) } : null;
    try {
      if (sezeni) sessionStorage.setItem(ULOZISTE, JSON.stringify(sezeni));
      else sessionStorage.removeItem(ULOZISTE);
    } catch (e) { /* soukromé okno bez úložiště – přihlášení vydrží do zavření stránky */ }
    priZmeneTokenu.forEach((f) => { try { f(sezeni && sezeni.access_token); } catch (e) { /* */ } });
  }

  function hlaska(d, status) {
    const t = d && (d.error_description || d.msg || d.message || (typeof d.error === 'string' ? d.error : '')) || '';
    const kod = d && (d.error_code || d.code) || '';
    if (/invalid login credentials/i.test(t) || kod === 'invalid_credentials') return 'Špatný e-mail nebo heslo.';
    if (/permission denied/i.test(t)) return 'Na tohle nemáš právo.';
    if (status === 429) return 'Moc pokusů za sebou – chvíli počkej.';
    if (kod === 'P0001' || kod === '42501' || (d && typeof d.error === 'string')) return t || 'Něco se nepovedlo.';
    if (status === 401 || status === 403) return 'Přihlášení vypršelo – přihlas se znovu.';
    if (status >= 500) return 'Server teď neodpovídá správně – zkus to za chvíli.';
    return /[áčďéěíňóřšťúůýž]/i.test(t) ? t : 'Něco se nepovedlo (' + (kod || status) + ').';
  }

  async function posli(cesta, volby) {
    const v = volby || {};
    const h = { apikey: C.klic };
    if (v.telo !== undefined) h['Content-Type'] = 'application/json';
    if (v.token) h.Authorization = 'Bearer ' + v.token;
    let r;
    try {
      r = await fetch(C.url + cesta, { method: v.method || 'POST', headers: h, cache: 'no-store', credentials: 'omit',
        referrerPolicy: 'no-referrer', body: v.telo === undefined ? undefined : JSON.stringify(v.telo) });
    } catch (e) {
      throw new Chyba('Nejde se spojit se serverem – zkontroluj internet.', 0, 'sit');
    }
    const text = await r.text();
    let d = null;
    try { d = text ? JSON.parse(text) : null; } catch (e) { /* */ }
    if (!r.ok) throw new Chyba(hlaska(d, r.status), r.status, d && (d.error_code || d.code) || '');
    return d;
  }

  async function obnov() {
    if (!sezeni || !sezeni.refresh_token) { uloz(null); return null; }
    if (!obnovuje) {
      obnovuje = posli('/auth/v1/token?grant_type=refresh_token', { telo: { refresh_token: sezeni.refresh_token } })
        .then((d) => { uloz(d); return sezeni; })
        .catch((e) => { if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) uloz(null); throw e; })   // 429 = jen moc dotazů, přihlášení platí dál
        .finally(() => { obnovuje = null; });
    }
    return obnovuje;
  }

  async function token() {
    if (!sezeni) return null;
    if (sezeni.expires_at - Date.now() / 1000 < 90) await obnov();
    return sezeni && sezeni.access_token;
  }

  // volání s přihlášením; když token mezitím vypršel, jednou ho obnoví a zkusí znovu
  async function sTokenem(cesta, volby) {
    const t = await token();
    if (!t) throw new Chyba('Nejsi přihlášený.', 401);
    try {
      return await posli(cesta, Object.assign({}, volby, { token: t }));
    } catch (e) {
      if (e.status !== 401 || !sezeni) throw e;
      await obnov();
      if (!sezeni) throw new Chyba('Přihlášení vypršelo – přihlas se znovu.', 401);
      return posli(cesta, Object.assign({}, volby, { token: sezeni.access_token }));
    }
  }

  function zTokenu() {
    try {
      const p = sezeni.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(p + '='.repeat((4 - p.length % 4) % 4)))));
    } catch (e) { return {}; }
  }

  /* ---------- živé změny (Supabase Realtime) ---------- */
  function zive(tabulky, priZmene, priStavu) {
    let ws = null, tep = null, cislo = 0, pokus = 0, konec = false, znovu = null;
    const TEMA = 'realtime:nakup';
    const zprava = (tema, udalost, obsah) => {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ topic: tema, event: udalost, payload: obsah, ref: String(++cislo) }));
    };
    const novyToken = (t) => { if (t) zprava(TEMA, 'access_token', { access_token: t }); };
    async function pripoj() {
      if (konec) return;
      let t = null;
      try { t = await token(); } catch (e) { /* */ }
      if (!t) { znovu = setTimeout(pripoj, 15000); return; }
      try {
        ws = new WebSocket(C.url.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(C.klic) + '&vsn=1.0.0');
      } catch (e) { znovu = setTimeout(pripoj, 15000); return; }
      ws.onopen = () => {
        zprava(TEMA, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' },
          postgres_changes: tabulky.map((x) => ({ event: '*', schema: 'public', table: x })), private: false }, access_token: t });
        tep = setInterval(() => zprava('phoenix', 'heartbeat', {}), 25000);
      };
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.topic !== TEMA) return;
        if (m.event === 'postgres_changes') priZmene(m.payload && m.payload.data && m.payload.data.table);
        else if (m.event === 'phx_reply' && m.payload && m.payload.status === 'ok' && m.payload.response && m.payload.response.postgres_changes) { pokus = 0; priStavu(true); }
        else if (m.event === 'phx_error' || m.event === 'phx_close' || (m.event === 'phx_reply' && m.payload && m.payload.status === 'error')) ws.close();
      };
      ws.onclose = () => {
        clearInterval(tep);
        priStavu(false);
        if (!konec) znovu = setTimeout(pripoj, Math.min(30000, 1500 * Math.pow(2, pokus++)));
      };
      ws.onerror = () => { try { ws.close(); } catch (e) { /* */ } };
    }
    priZmeneTokenu.add(novyToken);
    pripoj();
    return () => { konec = true; priZmeneTokenu.delete(novyToken); clearInterval(tep); clearTimeout(znovu); try { ws && ws.close(); } catch (e) { /* */ } };
  }

  window.SB = {
    Chyba,
    // načte přihlášení z téhle záložky (po obnovení stránky)
    async start() {
      try { sezeni = JSON.parse(sessionStorage.getItem(ULOZISTE) || 'null'); } catch (e) { sezeni = null; }
      if (!sezeni || !sezeni.refresh_token) { sezeni = null; return false; }
      try { await token(); } catch (e) { if (e.kod !== 'sit') uloz(null); }
      return !!sezeni;
    },
    prihlaseny: () => !!sezeni,
    // e-mail člověka → vnitřní adresa účtu appky (s účty jiných appek na stejném serveru se nepotká)
    async ucet(email) {
      const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('objednavky-v2|' + String(email).trim().toLowerCase()));
      return 'v2-' + Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32) + '@' + C.domena;
    },
    async prihlas(email, heslo) {
      uloz(await posli('/auth/v1/token?grant_type=password', { telo: { email: await this.ucet(email), password: heslo } }));
    },
    async odhlas() {
      const t = sezeni && sezeni.access_token;
      uloz(null);
      // nejdřív zamknout ceny a zákazníky pro tohle přihlášení, pak odhlásit
      if (t) { try { await posli('/rest/v1/rpc/nakup_zamknout', { token: t, telo: {} }); } catch (e) { /* zamkne se stejně nejpozději za hodinu */ } }
      if (t) { try { await posli('/auth/v1/logout?scope=local', { token: t }); } catch (e) { /* odhlášeno aspoň tady */ } }
    },
    rpc: (jmeno, parametry) => sTokenem('/rest/v1/rpc/' + jmeno, { telo: parametry || {} }),
    funkce: (akce, data) => sTokenem('/functions/v1/nakup', { telo: Object.assign({ action: akce }, data || {}) }),
    // bez přihlášení: první spuštění s kódem ze Supabase
    prvni: (data) => posli('/functions/v1/nakup', { telo: Object.assign({ action: 'prvni' }, data) }),
    zive
  };
})();
