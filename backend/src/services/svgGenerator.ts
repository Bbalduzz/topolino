import { ProcessedData, OSMElement, BoundingBox } from '../types';
import { wgs84ToUTM } from './geometryUtils';

/**
 * Generate SVG file from processed data
 */
export function generateSVG(
  data: ProcessedData,
  bbox: BoundingBox,
  utmProjection: string
): string {
  // Convert bounding box to UTM
  const [minX, minY] = wgs84ToUTM(bbox.minLon, bbox.minLat, utmProjection);
  const [maxX, maxY] = wgs84ToUTM(bbox.maxLon, bbox.maxLat, utmProjection);

  // Calculate viewBox dimensions
  const width = maxX - minX;
  const height = maxY - minY;
  const padding = Math.max(width, height) * 0.05; // 5% padding

  const viewBoxMinX = minX - padding;
  const viewBoxMinY = minY - padding;
  const viewBoxWidth = width + 2 * padding;
  const viewBoxHeight = height + 2 * padding;

  // Calculate transform values
  const flipY = -(2 * viewBoxMinY + viewBoxHeight);

  // Start SVG document
  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     viewBox="${viewBoxMinX} ${viewBoxMinY} ${viewBoxWidth} ${viewBoxHeight}"
     width="800"
     height="600">
  <style>
    .border { fill: none; stroke: #FF00FF; stroke-width: 2; }
    .building { fill: #E57373; fill-opacity: 0.7; stroke: #C62828; stroke-width: 0.5; }
    .road-main { fill: none; stroke: #FFD54F; stroke-width: 3; stroke-linecap: round; }
    .road-secondary { fill: none; stroke: #FFFFFF; stroke-width: 2; stroke-linecap: round; }
    .road-path { fill: none; stroke: #81D4FA; stroke-width: 1; stroke-linecap: round; }
    .railway { fill: none; stroke: #9E9E9E; stroke-width: 2; stroke-dasharray: 5,5; }
    .park { fill: #A5D6A7; fill-opacity: 0.6; stroke: #66BB6A; stroke-width: 1; }
    .water { fill: none; stroke: #42A5F5; stroke-width: 2; }
    .poi { fill: #E91E63; }
    .poi-text { font-size: 3px; fill: #C2185B; font-family: Arial, sans-serif; }
    .elevation-point { fill: #795548; }
    .elevation-text { font-size: 2px; fill: #5D4037; font-family: Arial, sans-serif; }
    .height-label { font-size: 2px; fill: #424242; font-family: Arial, monospace; }
  </style>
  <g id="map" transform="scale(1,-1) translate(0,${flipY})">
`;

  // Add border
  svg += addBorder(bbox, utmProjection);

  // Add parks first (background)
  if (data.parks.length > 0) {
    svg += '    <g id="parks">\n';
    svg += addPolygons(data.parks, 'park', utmProjection);
    svg += '    </g>\n';
  }

  // Add water
  if (data.water.length > 0) {
    svg += '    <g id="water">\n';
    svg += addPolylines(data.water, 'water', utmProjection);
    svg += '    </g>\n';
  }

  // Add roads
  if (data.roads.main.length > 0) {
    svg += '    <g id="roads-main">\n';
    svg += addPolylines(data.roads.main, 'road-main', utmProjection);
    svg += '    </g>\n';
  }
  if (data.roads.secondary.length > 0) {
    svg += '    <g id="roads-secondary">\n';
    svg += addPolylines(data.roads.secondary, 'road-secondary', utmProjection);
    svg += '    </g>\n';
  }
  if (data.roads.paths.length > 0) {
    svg += '    <g id="roads-paths">\n';
    svg += addPolylines(data.roads.paths, 'road-path', utmProjection);
    svg += '    </g>\n';
  }

  // Add railways
  if (data.railways.length > 0) {
    svg += '    <g id="railways">\n';
    svg += addPolylines(data.railways, 'railway', utmProjection);
    svg += '    </g>\n';
  }

  // Add buildings
  if (data.buildings.length > 0) {
    svg += '    <g id="buildings">\n';
    svg += addBuildings(data.buildings, utmProjection, true);
    svg += '    </g>\n';
  }

  // Add elevation points
  if (data.elevationPoints.length > 0) {
    svg += `    <g id="elevation-points" transform="scale(1,-1) translate(0,${flipY})">\n`;
    svg += addElevationPoints(data.elevationPoints, utmProjection);
    svg += '    </g>\n';
  }

  // Add POI
  if (data.poi.length > 0) {
    svg += `    <g id="poi" transform="scale(1,-1) translate(0,${flipY})">\n`;
    svg += addPOI(data.poi, utmProjection);
    svg += '    </g>\n';
  }

  // Close SVG
  svg += '  </g>\n</svg>';

  return svg;
}

/**
 * Add border rectangle
 */
function addBorder(bbox: BoundingBox, utmProjection: string): string {
  const corners = [
    wgs84ToUTM(bbox.minLon, bbox.minLat, utmProjection),
    wgs84ToUTM(bbox.maxLon, bbox.minLat, utmProjection),
    wgs84ToUTM(bbox.maxLon, bbox.maxLat, utmProjection),
    wgs84ToUTM(bbox.minLon, bbox.maxLat, utmProjection),
  ];

  const points = corners.map(([x, y]) => `${x},${y}`).join(' ');
  return `    <polygon class="border" points="${points}" />\n`;
}

/**
 * Add buildings with optional height labels
 */
function addBuildings(
  buildings: OSMElement[],
  utmProjection: string,
  includeHeightLabels: boolean
): string {
  let svg = '';

  buildings.forEach(building => {
    if (!building.geometry || building.geometry.length < 3) return;

    const coords = building.geometry.map(point =>
      wgs84ToUTM(point.lon, point.lat, utmProjection)
    );

    // Simplify if too many points
    const simplified = coords.length > 100
      ? simplifyCoordinates(coords, 0.5)
      : coords;

    if (simplified.length < 3) return;

    const points = simplified.map(([x, y]) => `${x},${y}`).join(' ');
    svg += `      <polygon class="building" points="${points}" />\n`;

    // Add height label
    if (includeHeightLabels && building.heightInfo) {
      const centroid = calculateCentroid(simplified);
      const heightInfo = building.heightInfo;

      let label = '';
      if (heightInfo.heightSource === 'explicit' || heightInfo.heightSource === 'calculated') {
        label = `H=${heightInfo.totalHeight.toFixed(1)}m`;

        if (heightInfo.levels > 0) {
          label += ` (${heightInfo.levels}L)`;
        }
      }

      if (label) {
        // Text needs to be flipped back for readability
        const textFlipY = -2 * centroid[1];
        svg += `      <text class="height-label" x="${centroid[0]}" y="${centroid[1]}" transform="scale(1,-1) translate(0,${textFlipY})" text-anchor="middle">${escapeXml(label)}</text>\n`;
      }
    }
  });

  return svg;
}

/**
 * Add polylines (roads, railways, water streams)
 */
function addPolylines(
  elements: OSMElement[],
  className: string,
  utmProjection: string
): string {
  let svg = '';

  elements.forEach(element => {
    if (!element.geometry || element.geometry.length < 2) return;

    const coords = element.geometry.map(point =>
      wgs84ToUTM(point.lon, point.lat, utmProjection)
    );

    // Simplify if too many points
    const simplified = coords.length > 200
      ? simplifyCoordinates(coords, 1.0)
      : coords;

    if (simplified.length >= 2) {
      const points = simplified.map(([x, y]) => `${x},${y}`).join(' ');
      svg += `      <polyline class="${className}" points="${points}" />\n`;
    }
  });

  return svg;
}

/**
 * Add polygons (parks, water areas)
 */
function addPolygons(
  elements: OSMElement[],
  className: string,
  utmProjection: string
): string {
  let svg = '';

  elements.forEach(element => {
    if (!element.geometry || element.geometry.length < 3) return;

    const coords = element.geometry.map(point =>
      wgs84ToUTM(point.lon, point.lat, utmProjection)
    );

    const simplified = coords.length > 100
      ? simplifyCoordinates(coords, 0.5)
      : coords;

    if (simplified.length >= 3) {
      const points = simplified.map(([x, y]) => `${x},${y}`).join(' ');
      svg += `      <polygon class="${className}" points="${points}" />\n`;
    }
  });

  return svg;
}

/**
 * Add elevation points
 */
function addElevationPoints(points: any[], utmProjection: string): string {
  let svg = '';

  points.forEach(point => {
    const [x, y] = wgs84ToUTM(point.lon, point.lat, utmProjection);

    if (!isFinite(x) || !isFinite(y)) return;

    // Draw point
    svg += `      <circle class="elevation-point" cx="${x}" cy="${y}" r="0.5" />\n`;

    // Add text with elevation value
    svg += `      <text class="elevation-text" x="${x + 1}" y="${y + 1}" text-anchor="start">${point.elevation.toFixed(1)}</text>\n`;
  });

  return svg;
}

/**
 * Add POI (points of interest)
 */
function addPOI(poi: OSMElement[], utmProjection: string): string {
  let svg = '';

  poi.forEach(element => {
    if (!element.lat || !element.lon) return;

    const [x, y] = wgs84ToUTM(element.lon, element.lat, utmProjection);

    if (!isFinite(x) || !isFinite(y)) return;

    // Draw point
    svg += `      <circle class="poi" cx="${x}" cy="${y}" r="1.5" />\n`;

    // Add text label
    const name = element.tags?.name || element.tags?.amenity || 'POI';
    svg += `      <text class="poi-text" x="${x + 2}" y="${y + 2}" text-anchor="start">${escapeXml(name)}</text>\n`;
  });

  return svg;
}

/**
 * Calculate centroid of polygon
 */
function calculateCentroid(coords: [number, number][]): [number, number] {
  let sumX = 0;
  let sumY = 0;
  const count = coords.length;

  coords.forEach(([x, y]) => {
    sumX += x;
    sumY += y;
  });

  return [sumX / count, sumY / count];
}

/**
 * Simplify coordinates using Douglas-Peucker
 */
function simplifyCoordinates(coords: [number, number][], tolerance: number): [number, number][] {
  if (coords.length <= 2) return coords;

  const result: [number, number][] = [coords[0]];
  simplifyDPStep(coords, 0, coords.length - 1, tolerance, result);
  result.push(coords[coords.length - 1]);

  return result;
}

function simplifyDPStep(
  coords: [number, number][],
  start: number,
  end: number,
  tolerance: number,
  result: [number, number][]
): void {
  if (end - start <= 1) return;

  let maxDist = 0;
  let maxIndex = 0;

  for (let i = start + 1; i < end; i++) {
    const dist = perpendicularDistance(coords[i], coords[start], coords[end]);
    if (dist > maxDist) {
      maxDist = dist;
      maxIndex = i;
    }
  }

  if (maxDist > tolerance) {
    simplifyDPStep(coords, start, maxIndex, tolerance, result);
    result.push(coords[maxIndex]);
    simplifyDPStep(coords, maxIndex, end, tolerance, result);
  }
}

function perpendicularDistance(
  point: [number, number],
  lineStart: [number, number],
  lineEnd: [number, number]
): number {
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
 * Escape XML special characters
 */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
