import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {createServer as createViteServer} from 'vite';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral HMAC key if SESSION_SECRET is not provided in environment
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface ClaimedAdmin {
  username: string;
  salt: string;
  hashHex: string;
}

// In-memory claimed admin (used only when process.env.ADMIN_PASSWORD is unset)
let claimedAdmin: ClaimedAdmin | null = null;

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signAdminToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      role: 'admin',
      exp: Date.now() + 1000 * 60 * 60 * 16,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): {valid: boolean; username?: string} {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return {valid: false};
  }
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return {valid: false};
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!safeCompareHex(sig, expectedSig)) return {valid: false};
  try {
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as {sub?: string; role?: string; exp?: number};
    if (
      decoded.role !== 'admin' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now()
    ) {
      return {valid: false};
    }
    return {valid: true, username: decoded.sub || 'admin'};
  } catch {
    return {valid: false};
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '256kb'}));

  app.get('/api/admin/status', (_req, res) => {
    const envPassword = (process.env.ADMIN_PASSWORD || '').trim();
    const envManaged = envPassword.length > 0;
    const configured = envManaged || claimedAdmin !== null;
    res.json({configured, envManaged});
  });

  app.post('/api/admin/claim', (req, res) => {
    const envPassword = (process.env.ADMIN_PASSWORD || '').trim();
    if (envPassword.length > 0 || claimedAdmin !== null) {
      res.status(409).json({
        error: 'Un compte administrateur est déjà configuré.',
      });
      return;
    }
    const rawUser =
      typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPass =
      typeof req.body?.password === 'string' ? req.body.password : '';
    const username = rawUser || 'admin';

    if (username.length < 2 || username.length > 40) {
      res.status(400).json({error: 'Identifiant invalide (2 à 40 caractères).'});
      return;
    }
    if (rawPass.length < 4 || rawPass.length > 100) {
      res.status(400).json({
        error: 'Mot de passe trop court (minimum 4 caractères).',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPassword(rawPass, salt);
    claimedAdmin = {username, salt, hashHex};

    const token = signAdminToken(username);
    res.status(201).json({token, username});
  });

  app.post('/api/admin/login', (req, res) => {
    const rawUser =
      typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPass =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUser || !rawPass) {
      res.status(400).json({error: 'Identifiant et mot de passe requis.'});
      return;
    }

    const envPassword = (process.env.ADMIN_PASSWORD || '').trim();
    const envUsername = (process.env.ADMIN_USERNAME || 'admin').trim();

    if (envPassword.length > 0) {
      const userOk = safeCompareHex(
        rawUser.toLowerCase(),
        envUsername.toLowerCase()
      );
      const passOk = safeCompareHex(rawPass, envPassword);
      if (!userOk || !passOk) {
        res.status(401).json({error: 'Identifiant ou mot de passe incorrect.'});
        return;
      }
      res.json({token: signAdminToken(envUsername), username: envUsername});
      return;
    }

    if (!claimedAdmin) {
      res.status(404).json({
        error: 'Aucun compte administrateur configuré.',
      });
      return;
    }

    const userOk = safeCompareHex(
      rawUser.toLowerCase(),
      claimedAdmin.username.toLowerCase()
    );
    const candidateHash = hashPassword(rawPass, claimedAdmin.salt);
    const passOk = safeCompareHex(candidateHash, claimedAdmin.hashHex);

    if (!userOk || !passOk) {
      res.status(401).json({error: 'Identifiant ou mot de passe incorrect.'});
      return;
    }

    res.json({
      token: signAdminToken(claimedAdmin.username),
      username: claimedAdmin.username,
    });
  });

  app.get('/api/admin/verify', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const result = verifyAdminToken(token);
    if (!result.valid) {
      res.status(401).json({valid: false});
      return;
    }
    res.json({valid: true, username: result.username});
  });

  // Street geometry proxy (Overpass mirrors + Nominatim fallback) so full Paris 13e streets render continuously
  const streetGeomCache = new Map<string, Array<Array<[number, number]>>>();

  const normalizeStreetForOsm = (rawName: string): string => {
    let clean = rawName
      .replace(/,?\s*75013.*$/i, '')
      .replace(/,?\s*Paris.*$/i, '')
      .replace(/[’‘`]/g, "'")
      .trim();

    clean = clean.replace(
      /^(?:\d+(?:\s*(?:bis|ter|[a-z]))?\s+)(?=(?:rue|avenue|av\.?|boulevard|bd\.?|bld\.?|place|pl\.?|impasse|imp\.?|villa|passage|square|sq\.?|quai|all[ée]e|cours|cit[ée]|sentier|voie)\b)/i,
      ''
    );

    clean = clean
      .replace(/^(?:av\.?)\s+/i, 'Avenue ')
      .replace(/^(?:bd\.?|bld\.?)\s+/i, 'Boulevard ')
      .replace(/^(?:r\.?)\s+/i, 'Rue ')
      .replace(/^(?:pl\.?)\s+/i, 'Place ')
      .replace(/^(?:imp\.?)\s+/i, 'Impasse ')
      .replace(/^(?:sq\.?)\s+/i, 'Square ');

    return clean.replace(/\s+/g, ' ').trim();
  };

  const buildOsmRegex = (streetName: string): string => {
    const tokens = streetName
      .split(/[\s\-]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    return tokens
      .map((token) =>
        token
          .split('')
          .map((ch) => {
            const lower = ch.toLowerCase();
            if (lower === "'" || lower === '’') return "['’]";
            if ('eéèêë'.includes(lower)) return '[eéèêë]';
            if ('aàâ'.includes(lower)) return '[aàâ]';
            if ('iîï'.includes(lower)) return '[iîï]';
            if ('oô'.includes(lower)) return '[oô]';
            if ('uùû'.includes(lower)) return '[uùû]';
            if ('cç'.includes(lower)) return '[cç]';
            if (/[.*+?^${}()|[\]\\"]/.test(ch)) return `\\\\${ch}`;
            return ch;
          })
          .join('')
      )
      .join('[ -]+');
  };

  const fetchOverpassFromMirrors = async (
    regexPattern: string,
    exact: boolean
  ): Promise<Array<Array<[number, number]>>> => {
    const matcher = exact ? `^${regexPattern}$` : regexPattern;
    const ql = `[out:json][timeout:10];way["highway"]["name"~"${matcher}",i](48.813,2.333,48.846,2.391);out geom;`;
    const mirrors = [
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
      'https://overpass-api.de/api/interpreter',
    ];

    const queryMirror = async (
      base: string
    ): Promise<Array<Array<[number, number]>>> => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(`${base}?data=${encodeURIComponent(ql)}`, {
          headers: {
            Accept: 'application/json, */*',
            'User-Agent': 'MivtsaimParis13/1.0',
          },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.trim().startsWith('{')) throw new Error('Non-JSON Overpass response');
        const data = JSON.parse(text) as {
          elements?: Array<{
            type?: string;
            geometry?: Array<{lat: number; lon: number}>;
          }>;
        };
        const lines: Array<Array<[number, number]>> = [];
        for (const el of data.elements || []) {
          if (
            el.type === 'way' &&
            Array.isArray(el.geometry) &&
            el.geometry.length >= 2
          ) {
            lines.push(el.geometry.map((pt) => [pt.lat, pt.lon]));
          }
        }
        if (lines.length === 0) throw new Error('Empty Overpass result');
        return lines;
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      return await Promise.any(mirrors.map((base) => queryMirror(base)));
    } catch {
      return [];
    }
  };

  app.get('/api/street-geometry', async (req, res) => {
    const rawName = typeof req.query.name === 'string' ? req.query.name : '';
    const normalized = normalizeStreetForOsm(rawName);
    if (!normalized || normalized.length < 3) {
      res.json({polylines: []});
      return;
    }

    const cacheKey = normalized.toLowerCase();
    const cached = streetGeomCache.get(cacheKey);
    if (cached && cached.length > 0) {
      res.json({polylines: cached});
      return;
    }

    const regexPattern = buildOsmRegex(normalized);
    let polylines = await fetchOverpassFromMirrors(regexPattern, true);
    if (polylines.length === 0 && normalized.length >= 4) {
      polylines = await fetchOverpassFromMirrors(regexPattern, false);
    }

    if (polylines.length === 0) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=geojson&polygon_geojson=1&q=${encodeURIComponent(
          `${normalized}, 75013 Paris, France`
        )}&viewbox=2.333,48.846,2.391,48.813&bounded=1&limit=20&accept-language=fr`;
        const nomRes = await fetch(nomUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'MivtsaimParis13/1.0',
          },
          signal: controller.signal,
        });
        if (nomRes.ok) {
          const geojson = (await nomRes.json()) as {
            features?: Array<{
              geometry?: {type?: string; coordinates?: unknown};
            }>;
          };
          for (const feat of geojson.features || []) {
            const geom = feat.geometry;
            if (!geom || !geom.coordinates) continue;
            if (geom.type === 'LineString') {
              const coords = geom.coordinates as Array<[number, number]>;
              if (coords.length >= 2) {
                polylines.push(coords.map(([lng, lat]) => [lat, lng]));
              }
            } else if (geom.type === 'MultiLineString') {
              const multi = geom.coordinates as Array<Array<[number, number]>>;
              for (const seg of multi) {
                if (seg.length >= 2) {
                  polylines.push(seg.map(([lng, lat]) => [lat, lng]));
                }
              }
            }
          }
        }
      } catch {
        // Ignore
      } finally {
        clearTimeout(timeout);
      }
    }

    if (polylines.length > 0) {
      streetGeomCache.set(cacheKey, polylines);
    }
    res.json({polylines});
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mivtsaïm Paris 13e server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
