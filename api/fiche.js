// Vercel Serverless Function — /api/fiche
// GET  ?id=lcd0042&k=xxxx  -> renvoie les données publiques de la fiche (si id + k correspondent)
// POST {id, k, data}       -> crée ou met à jour la fiche (k doit correspondre si la fiche existe déjà)
// Variables d'environnement Vercel : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ALLOWED_ORIGINS (ex: https://mon-app-tbs.vercel.app)
// (si votre projet est en ESM / "type":"module", remplacez module.exports = ... par export default ...)

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE = 'https://lescayesdropshipping.vercel.app';
// Domaines autorisés à ENVOYER des fiches (POST) : le site LCD + l'app TBS (variable Vercel ALLOWED_ORIGINS, séparés par des virgules)
const ALLOWED = [SITE, ...(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean)];
const TABLE = '/rest/v1/fiches_verif';

const ID_RE = /^lcd\d{4,8}$/;
const K_RE = /^[A-Za-z0-9]{10,24}$/;
const FIELDS = ['no', 'client', 'status', 'type', 'totalHtg', 'totalUsd', 'paid', 'solde', 'date', 'dateCmd', 'dateUSA', 'dateHT'];

const headers = () => ({ apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' });
const clean = (d) => {
  const out = {};
  FIELDS.forEach((f) => { out[f] = String((d && d[f]) == null ? '' : d[f]).slice(0, 60); });
  return out; // liste blanche : jamais de téléphone ni d'adresse
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const reqOrigin = req.headers.origin || '';
  if (reqOrigin && ALLOWED.includes(reqOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.status(reqOrigin && !ALLOWED.includes(reqOrigin) ? 403 : 204).end();
  if (!SB_URL || !SB_KEY) return res.status(500).json({ error: 'config' });

  try {
    if (req.method === 'GET') {
      const { id, k } = req.query || {};
      if (!ID_RE.test(id || '') || !K_RE.test(k || '')) return res.status(404).json({ error: 'not_found' });
      const r = await fetch(`${SB_URL}${TABLE}?id=eq.${id}&k=eq.${k}&select=data,updated_at`, { headers: headers() });
      if (!r.ok) return res.status(502).json({ error: 'upstream' });
      const rows = await r.json();
      if (!rows.length) return res.status(404).json({ error: 'not_found' });
      return res.status(200).json({ data: rows[0].data, updated_at: rows[0].updated_at });
    }

    if (req.method === 'POST') {
      if (reqOrigin && !ALLOWED.includes(reqOrigin)) return res.status(403).json({ error: 'origin' });
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const { id, k } = body;
      if (!ID_RE.test(id || '') || !K_RE.test(k || '') || typeof body.data !== 'object') return res.status(400).json({ error: 'bad_request' });
      const data = clean(body.data);

      const ex = await fetch(`${SB_URL}${TABLE}?id=eq.${id}&select=k`, { headers: headers() });
      if (!ex.ok) return res.status(502).json({ error: 'upstream' });
      const rows = await ex.json();

      if (!rows.length) {
        const ins = await fetch(`${SB_URL}${TABLE}`, { method: 'POST', headers: { ...headers(), Prefer: 'return=minimal' }, body: JSON.stringify({ id, k, data }) });
        return ins.ok ? res.status(200).json({ ok: true }) : res.status(502).json({ error: 'upstream' });
      }
      if (rows[0].k !== k) return res.status(409).json({ error: 'id_taken' });
      const up = await fetch(`${SB_URL}${TABLE}?id=eq.${id}&k=eq.${k}`, { method: 'PATCH', headers: { ...headers(), Prefer: 'return=minimal' }, body: JSON.stringify({ data, updated_at: new Date().toISOString() }) });
      return up.ok ? res.status(200).json({ ok: true }) : res.status(502).json({ error: 'upstream' });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method' });
  } catch (err) {
    return res.status(500).json({ error: 'server' });
  }
};
