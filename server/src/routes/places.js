import { Router } from 'express';
import { getConfig } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';

const CATEGORY_TO_OSM_AMENITY = {
  hospital: 'hospital',
  clinic: 'clinic',
  pharmacy: 'pharmacy',
  police: 'police',
  fire_station: 'fire_station',
  all: 'hospital|clinic|pharmacy|police|fire_station',
};

const CATEGORY_TO_GOOGLE_TYPE = {
  hospital: 'hospital',
  clinic: 'doctor',
  pharmacy: 'pharmacy',
  police: 'police',
  fire_station: 'fire_station',
  all: 'hospital',
};

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatOsmAddress(tags = {}) {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:district'],
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : tags['addr:full'] || 'Address not provided by OpenStreetMap';
}

export function buildPlacesRouter({ fetchImpl = fetch } = {}) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    const config = getConfig();
    const rawCategory = String(req.query.category || 'hospital').toLowerCase();
    const category = Object.hasOwn(CATEGORY_TO_OSM_AMENITY, rawCategory) ? rawCategory : 'hospital';
    const area = req.query.area ? String(req.query.area).trim() : '';
    const radius = Math.min(Math.max(Number(req.query.radius || 5000), 500), 25000);

    let lat = req.query.lat !== undefined && req.query.lat !== '' ? Number(req.query.lat) : null;
    let lng = req.query.lng !== undefined && req.query.lng !== '' ? Number(req.query.lng) : null;
    let searchCenterLabel = null;
    let mode = 'coordinates';

    if ((lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) && !area) {
      return res.status(400).json({
        error: 'Provide coordinates (lat & lng) or a manual city/area query (area).',
      });
    }

    try {
      // Manual city/area fallback geocoding via Nominatim
      if (area && (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng))) {
        mode = 'manual_area';
        const geoUrl = `${config.places.nominatimUrl}?format=json&limit=1&countrycodes=pk&q=${encodeURIComponent(area)}`;
        const geoRes = await fetchImpl(geoUrl, {
          headers: { 'User-Agent': 'SafeLinkPakistan/2.0 (emergency-safety-demo)' },
          signal: AbortSignal.timeout(8000),
        });
        if (!geoRes.ok) {
          throw new Error(`Geocoding provider returned HTTP ${geoRes.status}`);
        }
        const geoJson = await geoRes.json();
        if (!Array.isArray(geoJson) || geoJson.length === 0) {
          return res.json({
            provider: 'OpenStreetMap Nominatim + Overpass',
            source: 'OpenStreetMap (open data)',
            mode,
            areaQuery: area,
            lastUpdatedAt: new Date().toISOString(),
            places: [],
          });
        }
        lat = Number(geoJson[0].lat);
        lng = Number(geoJson[0].lon);
        searchCenterLabel = geoJson[0].display_name;
      }

      if (config.places.provider === 'google' && config.places.googleApiKey) {
        const gType = CATEGORY_TO_GOOGLE_TYPE[category] || 'hospital';
        const gUrl = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lng}&radius=${radius}&type=${gType}&key=${encodeURIComponent(config.places.googleApiKey)}`;
        const gRes = await fetchImpl(gUrl, { signal: AbortSignal.timeout(8000) });
        if (!gRes.ok) throw new Error(`Google Places HTTP ${gRes.status}`);
        const gData = await gRes.json();
        if (gData.status && !['OK', 'ZERO_RESULTS'].includes(gData.status)) {
          throw new Error(`Google Places status: ${gData.status}`);
        }

        const places = (gData.results || []).slice(0, 25).map((item) => {
          const pLat = item.geometry?.location?.lat;
          const pLng = item.geometry?.location?.lng;
          return {
            id: item.place_id,
            name: item.name,
            category,
            address: item.vicinity || 'Address not provided by provider',
            latitude: pLat,
            longitude: pLng,
            distanceMeters:
              typeof pLat === 'number' && typeof pLng === 'number'
                ? haversineMeters(lat, lng, pLat, pLng)
                : null,
            directionsUrl:
              typeof pLat === 'number' && typeof pLng === 'number'
                ? `https://www.google.com/maps/dir/?api=1&destination=${pLat},${pLng}`
                : null,
          };
        });

        return res.json({
          provider: 'Google Places API',
          source: 'Google Places API',
          mode,
          searchCenter: { lat, lng, label: searchCenterLabel },
          lastUpdatedAt: new Date().toISOString(),
          places,
        });
      }

      // Default: OpenStreetMap Overpass API
      const amenityExpr = CATEGORY_TO_OSM_AMENITY[category];
      const overpassQuery = `[out:json][timeout:10];(node["amenity"~"${amenityExpr}"](around:${radius},${lat},${lng});way["amenity"~"${amenityExpr}"](around:${radius},${lat},${lng}););out center 30;`;
      const ovRes = await fetchImpl(config.places.overpassUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'SafeLinkPakistan/2.0 (emergency-safety-demo)',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: AbortSignal.timeout(10000),
      });

      if (!ovRes.ok) {
        throw new Error(`Overpass provider returned HTTP ${ovRes.status}`);
      }

      const ovData = await ovRes.json();
      const places = (ovData.elements || [])
        .map((el) => {
          const pLat = el.lat ?? el.center?.lat;
          const pLng = el.lon ?? el.center?.lon;
          const tags = el.tags || {};
          if (typeof pLat !== 'number' || typeof pLng !== 'number') return null;
          return {
            id: `${el.type}:${el.id}`,
            name: tags.name || `Unnamed ${tags.amenity || category}`,
            category: tags.amenity || category,
            address: formatOsmAddress(tags),
            latitude: pLat,
            longitude: pLng,
            distanceMeters: haversineMeters(lat, lng, pLat, pLng),
            directionsUrl: `https://www.openstreetmap.org/directions?to=${pLat}%2C${pLng}`,
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, 25);

      return res.json({
        provider: 'OpenStreetMap Overpass API',
        source: 'OpenStreetMap contributors (open data)',
        mode,
        searchCenter: { lat, lng, label: searchCenterLabel },
        lastUpdatedAt: new Date().toISOString(),
        places,
      });
    } catch (err) {
      return res.status(503).json({
        providerUnavailable: true,
        error: `Places provider is unavailable (${err?.message || 'network or upstream timeout'}). Please try again later.`,
      });
    }
  });

  return router;
}

export default buildPlacesRouter();
