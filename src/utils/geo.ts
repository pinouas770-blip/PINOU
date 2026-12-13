export const PARIS_13_CENTER: [number, number] = [48.8315, 2.3557]; // Place d'Italie / Av des Gobelins

export interface GeocodedAddress {
  fullAddress: string;
  streetName: string;
  houseNumber: string;
  lat: number;
  lng: number;
}

export async function reverseGeocodeParis13(
  lat: number,
  lng: number
): Promise<GeocodedAddress> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&addressdetails=1&accept-language=fr`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error('Nominatim indisponible');
    }
    const data = (await res.json()) as {
      address?: {
        house_number?: string;
        road?: string;
        pedestrian?: string;
        footway?: string;
        suburb?: string;
        postcode?: string;
      };
      display_name?: string;
    };
    const road =
      data.address?.road ||
      data.address?.pedestrian ||
      data.address?.footway ||
      'Rue inconnue (Paris 13e)';
    const num = data.address?.house_number || '';
    const fullAddress = num ? `${num} ${road}, 75013 Paris` : `${road}, 75013 Paris`;
    return {
      fullAddress,
      streetName: road,
      houseNumber: num,
      lat,
      lng,
    };
  } catch {
    return {
      fullAddress: 'Avenue des Gobelins, 75013 Paris',
      streetName: 'Avenue des Gobelins',
      houseNumber: '',
      lat,
      lng,
    };
  }
}

export async function forwardGeocodeParis13(
  addressQuery: string
): Promise<{lat: number; lng: number; streetName: string; houseNumber: string} | null> {
  const cleaned = addressQuery.trim();
  if (!cleaned) return null;
  const withDistrict = cleaned.toLowerCase().includes('paris')
    ? cleaned
    : `${cleaned}, 75013 Paris, France`;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      withDistrict
    )}&addressdetails=1&limit=1&viewbox=2.338,48.844,2.386,48.815&accept-language=fr`;
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
    });
    if (!res.ok) return null;
    const results = (await res.json()) as Array<{
      lat: string;
      lon: string;
      address?: {house_number?: string; road?: string};
    }>;
    if (!results.length) return null;
    const first = results[0];
    const parsedNum =
      first.address?.house_number ||
      cleaned.match(/^\d+\s*[a-zA-Z]?/)?.[0]?.trim() ||
      '';
    const parsedStreet =
      first.address?.road ||
      cleaned
        .replace(/^\d+\s*[a-zA-Z]?\s*,?\s*/, '')
        .replace(/,?\s*75013.*$/i, '')
        .trim() ||
      cleaned;
    return {
      lat: parseFloat(first.lat),
      lng: parseFloat(first.lon),
      streetName: parsedStreet,
      houseNumber: parsedNum,
    };
  } catch {
    return null;
  }
}

export function extractStreetAndNumber(address: string): {
  streetName: string;
  houseNumber: string;
} {
  const clean = address.replace(/,?\s*75013.*$/i, '').replace(/,?\s*Paris.*$/i, '').trim();
  const match = clean.match(/^(\d+(?:\s*(?:bis|ter|[a-z]))?)\s+(.+)$/i);
  if (match) {
    return {
      houseNumber: match[1].trim(),
      streetName: match[2].trim(),
    };
  }
  return {
    houseNumber: '',
    streetName: clean || 'Paris 13e',
  };
}

export function formatHour(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '--:--';
  }
}

export function formatDateTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '--/-- --:--';
  }
}

export type StreetPolyline = Array<[number, number]>;

const STREET_GEOM_CACHE_KEY = 'mivtsaim_paris13_street_geoms_v2';
const memoryStreetGeomCache = new Map<string, StreetPolyline[]>();
const inFlightStreetRequests = new Map<string, Promise<StreetPolyline[]>>();

function normalizeStreetQuery(rawName: string): string {
  let clean = rawName
    .replace(/,?\s*75013.*$/i, '')
    .replace(/,?\s*Paris.*$/i, '')
    .replace(/[’‘`]/g, "'")
    .trim();

  // Strip leading house number if user pasted full address (e.g. "42 Avenue des Gobelins")
  clean = clean.replace(
    /^(?:\d+(?:\s*(?:bis|ter|[a-z]))?\s+)(?=(?:rue|avenue|av\.?|boulevard|bd\.?|bld\.?|place|pl\.?|impasse|imp\.?|villa|passage|square|sq\.?|quai|all[ée]e|cours|cit[ée]|sentier|voie)\b)/i,
    ''
  );

  // Expand common French street prefixes
  clean = clean
    .replace(/^(?:av\.?)\s+/i, 'Avenue ')
    .replace(/^(?:bd\.?|bld\.?)\s+/i, 'Boulevard ')
    .replace(/^(?:r\.?)\s+/i, 'Rue ')
    .replace(/^(?:pl\.?)\s+/i, 'Place ')
    .replace(/^(?:imp\.?)\s+/i, 'Impasse ')
    .replace(/^(?:sq\.?)\s+/i, 'Square ');

  return clean.replace(/\s+/g, ' ').trim();
}

function getCachedStreetGeoms(cacheKey: string): StreetPolyline[] | null {
  const mem = memoryStreetGeomCache.get(cacheKey);
  if (mem && mem.length > 0) return mem;

  try {
    const raw = localStorage.getItem(STREET_GEOM_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, StreetPolyline[]>;
    const hit = parsed[cacheKey];
    if (Array.isArray(hit) && hit.length > 0) {
      memoryStreetGeomCache.set(cacheKey, hit);
      return hit;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function setCachedStreetGeoms(cacheKey: string, polylines: StreetPolyline[]) {
  if (!polylines.length) return;
  memoryStreetGeomCache.set(cacheKey, polylines);
  try {
    const raw = localStorage.getItem(STREET_GEOM_CACHE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Record<string, StreetPolyline[]>)
      : {};
    parsed[cacheKey] = polylines;
    localStorage.setItem(STREET_GEOM_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
}

function buildAccentInsensitiveOverpassRegex(streetName: string): string {
  const tokens = streetName
    .split(/[\s\-]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const tokenPatterns = tokens.map((token) =>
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
  );

  return tokenPatterns.join('[ -]+');
}

async function queryServerStreetProxy(
  streetName: string
): Promise<StreetPolyline[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(
      `/api/street-geometry?name=${encodeURIComponent(streetName)}`,
      {signal: controller.signal}
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {polylines?: StreetPolyline[]};
    return Array.isArray(data.polylines) ? data.polylines : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function queryOverpassStreet(
  regexPattern: string,
  exact: boolean
): Promise<StreetPolyline[]> {
  const matcher = exact ? `^${regexPattern}$` : regexPattern;
  const query = `[out:json][timeout:10];way["highway"]["name"~"${matcher}",i](48.813,2.333,48.846,2.391);out geom;`;
  const mirrors = [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
  ];

  for (const base of mirrors) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${base}?data=${encodeURIComponent(query)}`, {
        headers: {Accept: 'application/json, */*'},
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        elements?: Array<{
          type?: string;
          geometry?: Array<{lat: number; lon: number}>;
        }>;
      };

      const lines: StreetPolyline[] = [];
      for (const el of data.elements || []) {
        if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
          lines.push(el.geometry.map((pt) => [pt.lat, pt.lon]));
        }
      }
      if (lines.length > 0) return lines;
    } catch {
      // Try next mirror
    } finally {
      clearTimeout(timeout);
    }
  }
  return [];
}

async function queryNominatimStreetGeojson(
  streetName: string
): Promise<StreetPolyline[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const q = `${streetName}, 75013 Paris, France`;
    const url = `https://nominatim.openstreetmap.org/search?format=geojson&polygon_geojson=1&q=${encodeURIComponent(
      q
    )}&viewbox=2.333,48.846,2.391,48.813&bounded=1&limit=15&accept-language=fr`;
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: {
          type?: string;
          coordinates?: unknown;
        };
      }>;
    };

    const lines: StreetPolyline[] = [];
    for (const feat of data.features || []) {
      const geom = feat.geometry;
      if (!geom || !geom.coordinates) continue;
      if (geom.type === 'LineString') {
        const coords = geom.coordinates as Array<[number, number]>;
        if (coords.length >= 2) {
          lines.push(coords.map(([lng, lat]) => [lat, lng]));
        }
      } else if (geom.type === 'MultiLineString') {
        const multi = geom.coordinates as Array<Array<[number, number]>>;
        for (const seg of multi) {
          if (seg.length >= 2) {
            lines.push(seg.map(([lng, lat]) => [lat, lng]));
          }
        }
      }
    }
    return lines;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchParis13StreetGeometry(
  rawStreetName: string
): Promise<StreetPolyline[]> {
  const normalized = normalizeStreetQuery(rawStreetName);
  if (!normalized || normalized.length < 3) return [];

  const cacheKey = normalized.toLowerCase();
  const cached = getCachedStreetGeoms(cacheKey);
  if (cached) return cached;

  const existingInFlight = inFlightStreetRequests.get(cacheKey);
  if (existingInFlight) return existingInFlight;

  const task = (async () => {
    try {
      let lines = await queryServerStreetProxy(normalized);

      if (lines.length === 0) {
        const regexPattern = buildAccentInsensitiveOverpassRegex(normalized);
        lines = await queryOverpassStreet(regexPattern, true);

        if (lines.length === 0 && normalized.length >= 4) {
          lines = await queryOverpassStreet(regexPattern, false);
        }

        if (lines.length === 0) {
          lines = await queryNominatimStreetGeojson(normalized);
        }
      }

      if (lines.length > 0) {
        setCachedStreetGeoms(cacheKey, lines);
      }
      return lines;
    } finally {
      inFlightStreetRequests.delete(cacheKey);
    }
  })();

  inFlightStreetRequests.set(cacheKey, task);
  return task;
}
