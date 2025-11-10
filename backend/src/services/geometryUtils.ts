import proj4 from 'proj4';

/**
 * Calculate UTM zone from longitude
 */
export function getUTMZone(lon: number, lat: number): string {
  const zone = Math.floor((lon + 180) / 6) + 1;
  const hemisphere = lat >= 0 ? 'N' : 'S';
  return `${zone}${hemisphere}`;
}

/**
 * Get proj4 definition for UTM zone
 */
export function getUTMProjection(utmZone: string): string {
  const zone = parseInt(utmZone.slice(0, -1));
  const hemisphere = utmZone.slice(-1);

  // EPSG codes: 326XX for north, 327XX for south
  const epsgCode = hemisphere === 'N' ? 32600 + zone : 32700 + zone;

  // Proj4 definition for UTM
  return `+proj=utm +zone=${zone} ${hemisphere === 'S' ? '+south' : ''} +datum=WGS84 +units=m +no_defs`;
}

/**
 * Convert WGS84 coordinates to UTM
 */
export function wgs84ToUTM(lon: number, lat: number, utmProjection: string): [number, number] {
  const wgs84 = 'EPSG:4326';
  const [x, y] = proj4(wgs84, utmProjection, [lon, lat]);
  return [x, y];
}

/**
 * Calculate area in square kilometers using Haversine formula
 */
export function calculateArea(bbox: { minLat: number; minLon: number; maxLat: number; maxLon: number }): number {
  // Earth radius in meters
  const R = 6371000;

  // Convert degrees to radians
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const lat1 = toRad(bbox.minLat);
  const lat2 = toRad(bbox.maxLat);
  const lon1 = toRad(bbox.minLon);
  const lon2 = toRad(bbox.maxLon);

  // Calculate approximate width and height in meters
  const latDiff = lat2 - lat1;
  const lonDiff = lon2 - lon1;

  // Average latitude for longitude calculation
  const avgLat = (lat1 + lat2) / 2;

  // Height (north-south distance)
  const height = latDiff * R;

  // Width (east-west distance, adjusted for latitude)
  const width = lonDiff * R * Math.cos(avgLat);

  // Area in square meters, convert to square kilometers
  const areaSqMeters = Math.abs(height * width);
  return areaSqMeters / 1_000_000;
}

/**
 * Simplify geometry using Ramer-Douglas-Peucker algorithm
 */
export function simplifyGeometry(coordinates: number[][], tolerance: number = 0.00001): number[][] {
  if (coordinates.length < 3) return coordinates;

  return douglasPeucker(coordinates, tolerance);
}

/**
 * Douglas-Peucker simplification algorithm
 */
function douglasPeucker(points: number[][], tolerance: number): number[][] {
  if (points.length <= 2) return points;

  // Find point with maximum distance
  let maxDist = 0;
  let maxIndex = 0;

  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const dist = perpendicularDistance(points[i], first, last);
    if (dist > maxDist) {
      maxDist = dist;
      maxIndex = i;
    }
  }

  // If max distance is greater than tolerance, recursively simplify
  if (maxDist > tolerance) {
    const left = douglasPeucker(points.slice(0, maxIndex + 1), tolerance);
    const right = douglasPeucker(points.slice(maxIndex), tolerance);

    // Concatenate results (exclude duplicate point at junction)
    return [...left.slice(0, -1), ...right];
  } else {
    // All points between first and last can be removed
    return [first, last];
  }
}

/**
 * Calculate perpendicular distance from point to line
 */
function perpendicularDistance(point: number[], lineStart: number[], lineEnd: number[]): number {
  const [x, y] = point;
  const [x1, y1] = lineStart;
  const [x2, y2] = lineEnd;

  const dx = x2 - x1;
  const dy = y2 - y1;

  if (dx === 0 && dy === 0) {
    return Math.sqrt((x - x1) ** 2 + (y - y1) ** 2);
  }

  const t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);

  if (t < 0) {
    return Math.sqrt((x - x1) ** 2 + (y - y1) ** 2);
  } else if (t > 1) {
    return Math.sqrt((x - x2) ** 2 + (y - y2) ** 2);
  }

  const projX = x1 + t * dx;
  const projY = y1 + t * dy;

  return Math.sqrt((x - projX) ** 2 + (y - projY) ** 2);
}

/**
 * Ensure polygon is closed (first point === last point)
 */
export function closePolygon(coordinates: number[][]): number[][] {
  if (coordinates.length < 2) return coordinates;

  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];

  if (first[0] !== last[0] || first[1] !== last[1]) {
    return [...coordinates, first];
  }

  return coordinates;
}
