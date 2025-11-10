import { DxfWriter, point3d, Colors } from '@tarikjabiri/dxf';
import { ProcessedData, OSMElement, BoundingBox, BuildingHeightInfo, ElevationPoint } from '../types';
import { wgs84ToUTM } from './geometryUtils';

/**
 * Elevation interpolator for draping features onto terrain
 */
class ElevationInterpolator {
  private elevationGrid: Map<string, number> = new Map();
  private minElevation: number = 0;

  constructor(elevationPoints: ElevationPoint[], minElevation: number) {
    this.minElevation = minElevation;

    // Build grid lookup
    elevationPoints.forEach(point => {
      const key = `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`;
      this.elevationGrid.set(key, point.elevation - minElevation);
    });
  }

  /**
   * Get elevation at a specific lat/lon using nearest neighbor interpolation
   */
  getElevation(lat: number, lon: number): number {
    // Try exact match first
    const exactKey = `${lat.toFixed(6)},${lon.toFixed(6)}`;
    if (this.elevationGrid.has(exactKey)) {
      return this.elevationGrid.get(exactKey)!;
    }

    // Find nearest point (simple nearest neighbor)
    let nearestDist = Infinity;
    let nearestElevation = 0;

    this.elevationGrid.forEach((elevation, key) => {
      const [keyLat, keyLon] = key.split(',').map(Number);
      const dist = Math.sqrt(
        Math.pow(lat - keyLat, 2) + Math.pow(lon - keyLon, 2)
      );

      if (dist < nearestDist) {
        nearestDist = dist;
        nearestElevation = elevation;
      }
    });

    return nearestElevation;
  }
}

/**
 * Generate DXF file from processed data using @tarikjabiri/dxf
 */
export function generateDXF(
  data: ProcessedData,
  bbox: BoundingBox,
  utmProjection: string,
  options?: {
    buildings3D?: boolean;
    includeHeightLabels?: boolean;
  }
): string {
  const dxf = new DxfWriter();
  let entityCount = 0;

  // Calculate minimum elevation for relative positioning
  let minElevation = 0;
  const elevations: number[] = [];

  // Collect all elevations from contours and elevation points
  data.contours.forEach(c => {
    if (c.elevation != null && isFinite(c.elevation)) {
      elevations.push(c.elevation);
    }
  });
  data.elevationPoints.forEach(p => {
    if (p.elevation != null && isFinite(p.elevation)) {
      elevations.push(p.elevation);
    }
  });

  if (elevations.length > 0) {
    minElevation = Math.min(...elevations);
    console.log(`Minimum elevation: ${minElevation.toFixed(2)}m (will be used as Z=0)`);
  }

  // Create elevation interpolator for draping features onto terrain
  const elevationInterpolator = data.elevationPoints.length > 0
    ? new ElevationInterpolator(data.elevationPoints, minElevation)
    : null;

  if (elevationInterpolator) {
    console.log('Elevation interpolator created - features will be draped onto terrain');
  }

  // Add border (bounding box)
  try {
    addBorder(dxf, bbox, utmProjection, elevationInterpolator);
    entityCount++;
  } catch (e) {
    console.warn('Failed to add border:', e);
  }

  // Add buildings
  if (data.buildings.length > 0) {
    const before = entityCount;
    addBuildings(
      dxf,
      data.buildings,
      utmProjection,
      options?.buildings3D || false,
      options?.includeHeightLabels !== false,
      elevationInterpolator
    );
    console.log(`Added ${entityCount - before} buildings`);
  }

  // Add roads
  if (data.roads.main.length > 0) {
    addPolylines(dxf, data.roads.main, 'ROADS_MAIN', Colors.Yellow, utmProjection, elevationInterpolator);
  }
  if (data.roads.secondary.length > 0) {
    addPolylines(dxf, data.roads.secondary, 'ROADS_SECONDARY', Colors.White, utmProjection, elevationInterpolator);
  }
  if (data.roads.paths.length > 0) {
    addPolylines(dxf, data.roads.paths, 'ROADS_PATHS', Colors.Cyan, utmProjection, elevationInterpolator);
  }

  // Add railways
  if (data.railways.length > 0) {
    addPolylines(dxf, data.railways, 'RAILWAYS', 8, utmProjection, elevationInterpolator);
  }

  // Add parks
  if (data.parks.length > 0) {
    addPolygons(dxf, data.parks, 'PARKS', Colors.Green, utmProjection, elevationInterpolator);
  }

  // Add water
  if (data.water.length > 0) {
    addPolylines(dxf, data.water, 'WATER', Colors.Blue, utmProjection, elevationInterpolator);
  }

  // Add terrain mesh (solid 3D surface from elevation grid)
  console.log(`About to generate terrain mesh. Elevation points: ${data.elevationPoints.length}`);
  if (data.elevationPoints.length > 0) {
    addTerrainMesh(dxf, data.elevationPoints, utmProjection, minElevation);
  } else {
    console.log('No elevation points available for terrain mesh');
  }

  // Add contour lines (with relative elevation)
  if (data.contours.length > 0) {
    addContours(dxf, data.contours, utmProjection, minElevation);
  }

  // Add elevation points (with relative elevation) - optional debug layer
  // if (data.elevationPoints.length > 0) {
  //   addElevationPoints(dxf, data.elevationPoints, utmProjection, minElevation);
  // }

  // Add POI
  if (data.poi.length > 0) {
    addPOI(dxf, data.poi, utmProjection);
  }

  console.log(`Total entities to stringify: ${entityCount}`);

  // Stringify with error handling
  try {
    const result = dxf.stringify();
    console.log(`DXF generated successfully, size: ${result.length} bytes`);
    return result;
  } catch (error: any) {
    console.error('DXF stringify error:', error);
    console.error('Stack:', error.stack);

    // Try to inspect document entities
    try {
      console.log('Document modelSpace entities count:', dxf.modelSpace.entities?.length || 0);
    } catch (e) {
      console.log('Cannot inspect entities');
    }

    // Fallback: create minimal valid DXF
    console.log('Creating fallback DXF with test line');
    const fallbackDxf = new DxfWriter();
    fallbackDxf.addLine(point3d(0, 0), point3d(100, 100), { layerName: 'EXPORT_ERROR' });
    return fallbackDxf.stringify();
  }
}

/**
 * Validate and create point3d, filtering out invalid coordinates
 */
function safePoint3d(x: number, y: number, z: number = 0): ReturnType<typeof point3d> | null {
  if (!isFinite(x) || !isFinite(y) || !isFinite(z)) {
    return null;
  }
  return point3d(x, y, z);
}

/**
 * Convert coordinates to valid point3d array, filtering invalid points
 * Optionally with terrain elevation
 */
function toPoint3dArray(
  coords: [number, number][],
  elevationInterpolator?: ElevationInterpolator | null,
  coordsAreLatLon?: boolean,
  geoCoords?: Array<{ lat: number; lon: number }>
): ReturnType<typeof point3d>[] {
  const points = coords
    .map(([x, y], index) => {
      let z = 0;

      // Get terrain elevation if interpolator available
      if (elevationInterpolator && coordsAreLatLon && geoCoords && geoCoords[index]) {
        z = elevationInterpolator.getElevation(geoCoords[index].lat, geoCoords[index].lon);
      }

      return safePoint3d(x, y, z);
    })
    .filter((p): p is ReturnType<typeof point3d> => p !== null);

  return points;
}

/**
 * Add polyline as sequence of lines (workaround for dxf library bug)
 */
function addPolylineAsLines(
  dxf: DxfWriter,
  coords: [number, number][],
  closed: boolean,
  layerName: string,
  colorNumber: number,
  elevationInterpolator?: ElevationInterpolator | null,
  geoCoords?: Array<{ lat: number; lon: number }>
): void {
  const points = toPoint3dArray(coords, elevationInterpolator, true, geoCoords);
  if (points.length < 2) return;

  // Draw lines connecting each point
  for (let i = 0; i < points.length - 1; i++) {
    dxf.addLine(points[i], points[i + 1], {
      layerName: layerName,
      colorNumber,
    });
  }

  // Close polygon if needed
  if (closed && points.length >= 3) {
    dxf.addLine(points[points.length - 1], points[0], {
      layerName: layerName,
      colorNumber,
    });
  }
}

/**
 * Add border rectangle
 */
function addBorder(dxf: DxfWriter, bbox: BoundingBox, utmProjection: string, elevationInterpolator?: ElevationInterpolator | null): void {
  const geoCorners = [
    { lat: bbox.minLat, lon: bbox.minLon },
    { lat: bbox.minLat, lon: bbox.maxLon },
    { lat: bbox.maxLat, lon: bbox.maxLon },
    { lat: bbox.maxLat, lon: bbox.minLon },
  ];

  const corners = [
    wgs84ToUTM(bbox.minLon, bbox.minLat, utmProjection),
    wgs84ToUTM(bbox.maxLon, bbox.minLat, utmProjection),
    wgs84ToUTM(bbox.maxLon, bbox.maxLat, utmProjection),
    wgs84ToUTM(bbox.minLon, bbox.maxLat, utmProjection),
  ];

  addPolylineAsLines(dxf, corners, true, 'BORDERS', Colors.Magenta, elevationInterpolator, geoCorners);
}

/**
 * Helper: Calculate bounding box of footprint
 */
function calculateFootprintBounds(coords: [number, number][]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
} {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  for (const [x, y] of coords) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Add flat roof building
 */
function addFlatRoof(
  dxf: DxfWriter,
  coords: [number, number][],
  facadeHeight: number,
  roofHeight: number,
  layerName: string,
  terrainElevation: number = 0
): void {
  const wallTop = terrainElevation + facadeHeight;
  const roofTop = terrainElevation + facadeHeight + roofHeight;

  // Create wall points
  const wallBottomPoints: ReturnType<typeof point3d>[] = [];
  const wallTopPoints: ReturnType<typeof point3d>[] = [];

  for (const [x, y] of coords) {
    const bottom = safePoint3d(x, y, terrainElevation);
    const top = safePoint3d(x, y, wallTop);
    if (bottom && top) {
      wallBottomPoints.push(bottom);
      wallTopPoints.push(top);
    }
  }

  if (wallBottomPoints.length < 3) return;

  // Draw vertical walls
  for (let i = 0; i < wallBottomPoints.length; i++) {
    const next = (i + 1) % wallBottomPoints.length;
    dxf.add3dFace(
      wallBottomPoints[i],
      wallBottomPoints[next],
      wallTopPoints[next],
      wallTopPoints[i],
      { layerName, colorNumber: Colors.Red }
    );
  }

  // Draw flat roof (simple horizontal face)
  if (wallTopPoints.length === 3) {
    dxf.add3dFace(wallTopPoints[0], wallTopPoints[1], wallTopPoints[2], wallTopPoints[2], {
      layerName,
      colorNumber: 8, // Gray for roofs
    });
  } else if (wallTopPoints.length === 4) {
    dxf.add3dFace(wallTopPoints[0], wallTopPoints[1], wallTopPoints[2], wallTopPoints[3], {
      layerName,
      colorNumber: 8,
    });
  } else {
    // Fan triangulation for complex polygons
    for (let i = 1; i < wallTopPoints.length - 1; i++) {
      dxf.add3dFace(wallTopPoints[0], wallTopPoints[i], wallTopPoints[i + 1], wallTopPoints[i + 1], {
        layerName,
        colorNumber: 8,
      });
    }
  }
}

/**
 * Add gabled roof building
 */
function addGabledRoof(
  dxf: DxfWriter,
  coords: [number, number][],
  facadeHeight: number,
  roofHeight: number,
  layerName: string,
  orientation?: 'along' | 'across',
  terrainElevation: number = 0
): void {
  const wallTop = terrainElevation + facadeHeight;
  const roofTop = terrainElevation + facadeHeight + roofHeight;
  const bounds = calculateFootprintBounds(coords);

  // Determine ridge direction (along longest side by default)
  const ridgeAlongLongSide = orientation === 'across' ? false : (orientation === 'along' ? true : bounds.width >= bounds.height);

  // Create wall points
  const wallBottomPoints: ReturnType<typeof point3d>[] = [];
  const wallTopPoints: ReturnType<typeof point3d>[] = [];

  for (const [x, y] of coords) {
    const bottom = safePoint3d(x, y, terrainElevation);
    const top = safePoint3d(x, y, wallTop);
    if (bottom && top) {
      wallBottomPoints.push(bottom);
      wallTopPoints.push(top);
    }
  }

  if (wallBottomPoints.length < 3) return;

  // Draw vertical walls
  for (let i = 0; i < wallBottomPoints.length; i++) {
    const next = (i + 1) % wallBottomPoints.length;
    dxf.add3dFace(
      wallBottomPoints[i],
      wallBottomPoints[next],
      wallTopPoints[next],
      wallTopPoints[i],
      { layerName, colorNumber: Colors.Red }
    );
  }

  // Create ridge line and roof slopes
  // Ridge runs through center, parallel to longer/shorter side
  if (ridgeAlongLongSide) {
    // Ridge parallel to X-axis (width)
    const ridge1 = safePoint3d(bounds.minX, bounds.centerY, roofTop);
    const ridge2 = safePoint3d(bounds.maxX, bounds.centerY, roofTop);

    if (ridge1 && ridge2) {
      // Front slope
      const frontEdge = wallTopPoints.filter(p => p.y <= bounds.centerY);
      for (let i = 0; i < frontEdge.length - 1; i++) {
        dxf.add3dFace(frontEdge[i], frontEdge[i + 1], ridge2, ridge1, {
          layerName,
          colorNumber: 8,
        });
      }

      // Back slope
      const backEdge = wallTopPoints.filter(p => p.y > bounds.centerY);
      for (let i = 0; i < backEdge.length - 1; i++) {
        dxf.add3dFace(backEdge[i], backEdge[i + 1], ridge2, ridge1, {
          layerName,
          colorNumber: 8,
        });
      }
    }
  } else {
    // Ridge parallel to Y-axis (height)
    const ridge1 = safePoint3d(bounds.centerX, bounds.minY, roofTop);
    const ridge2 = safePoint3d(bounds.centerX, bounds.maxY, roofTop);

    if (ridge1 && ridge2) {
      // Left slope
      const leftEdge = wallTopPoints.filter(p => p.x <= bounds.centerX);
      for (let i = 0; i < leftEdge.length - 1; i++) {
        dxf.add3dFace(leftEdge[i], leftEdge[i + 1], ridge2, ridge1, {
          layerName,
          colorNumber: 8,
        });
      }

      // Right slope
      const rightEdge = wallTopPoints.filter(p => p.x > bounds.centerX);
      for (let i = 0; i < rightEdge.length - 1; i++) {
        dxf.add3dFace(rightEdge[i], rightEdge[i + 1], ridge2, ridge1, {
          layerName,
          colorNumber: 8,
        });
      }
    }
  }
}

/**
 * Add pyramidal roof building (point at apex)
 */
function addPyramidalRoof(
  dxf: DxfWriter,
  coords: [number, number][],
  facadeHeight: number,
  roofHeight: number,
  layerName: string,
  terrainElevation: number = 0
): void {
  const wallTop = terrainElevation + facadeHeight;
  const roofTop = terrainElevation + facadeHeight + roofHeight;
  const bounds = calculateFootprintBounds(coords);

  // Apex is at center of footprint
  const apex = safePoint3d(bounds.centerX, bounds.centerY, roofTop);
  if (!apex) return;

  // Create wall points
  const wallBottomPoints: ReturnType<typeof point3d>[] = [];
  const wallTopPoints: ReturnType<typeof point3d>[] = [];

  for (const [x, y] of coords) {
    const bottom = safePoint3d(x, y, terrainElevation);
    const top = safePoint3d(x, y, wallTop);
    if (bottom && top) {
      wallBottomPoints.push(bottom);
      wallTopPoints.push(top);
    }
  }

  if (wallBottomPoints.length < 3) return;

  // Draw vertical walls
  for (let i = 0; i < wallBottomPoints.length; i++) {
    const next = (i + 1) % wallBottomPoints.length;
    dxf.add3dFace(
      wallBottomPoints[i],
      wallBottomPoints[next],
      wallTopPoints[next],
      wallTopPoints[i],
      { layerName, colorNumber: Colors.Red }
    );
  }

  // Draw triangular roof faces from each edge to apex
  for (let i = 0; i < wallTopPoints.length; i++) {
    const next = (i + 1) % wallTopPoints.length;
    dxf.add3dFace(wallTopPoints[i], wallTopPoints[next], apex, apex, {
      layerName,
      colorNumber: 8,
    });
  }
}

/**
 * Add hipped roof building (four slopes)
 */
function addHippedRoof(
  dxf: DxfWriter,
  coords: [number, number][],
  facadeHeight: number,
  roofHeight: number,
  layerName: string,
  terrainElevation: number = 0
): void {
  // For simplicity, use pyramidal for now
  // A true hipped roof would have a ridge at the top
  // TODO: Implement proper hipped roof with ridge
  addPyramidalRoof(dxf, coords, facadeHeight, roofHeight, layerName, terrainElevation);
}

/**
 * Main function: Create 3D extruded building with proper roof
 */
function addBuilding3D(
  dxf: DxfWriter,
  coords: [number, number][],
  heightInfo: BuildingHeightInfo,
  layerName: string,
  terrainElevation: number = 0,
  elevationInterpolator?: ElevationInterpolator | null,
  geoCoords?: Array<{ lat: number; lon: number }>
): void {
  const facadeHeight = heightInfo.facadeHeight;
  const roofHeight = heightInfo.roofHeight;

  switch (heightInfo.roofShape) {
    case 'flat':
      addFlatRoof(dxf, coords, facadeHeight, roofHeight, layerName, terrainElevation);
      break;

    case 'gabled':
      addGabledRoof(dxf, coords, facadeHeight, roofHeight, layerName, heightInfo.roofOrientation, terrainElevation);
      break;

    case 'pyramidal':
      addPyramidalRoof(dxf, coords, facadeHeight, roofHeight, layerName, terrainElevation);
      break;

    case 'hipped':
      addHippedRoof(dxf, coords, facadeHeight, roofHeight, layerName, terrainElevation);
      break;

    // TODO: Implement other roof types
    case 'skillion':
    case 'half-hipped':
    case 'gambrel':
    case 'mansard':
    case 'dome':
    case 'onion':
    case 'round':
    case 'saltbox':
      console.log(`Roof shape "${heightInfo.roofShape}" not yet implemented, using flat`);
      addFlatRoof(dxf, coords, facadeHeight, roofHeight, layerName, terrainElevation);
      break;

    default:
      addFlatRoof(dxf, coords, facadeHeight, roofHeight, layerName, terrainElevation);
  }
}

/**
 * Add buildings with optional height labels and 3D extrusion
 */
function addBuildings(
  dxf: DxfWriter,
  buildings: OSMElement[],
  utmProjection: string,
  enable3D: boolean,
  includeHeightLabels: boolean,
  elevationInterpolator?: ElevationInterpolator | null
): void {
  buildings.forEach(building => {
    if (!building.geometry || building.geometry.length < 3) return;

    const coords = building.geometry.map(point =>
      wgs84ToUTM(point.lon, point.lat, utmProjection)
    );

    // Simplify if too many points
    const simplified = coords.length > 100
      ? simplifyCoordinatesUTM(coords, 0.5)
      : coords;

    if (simplified.length < 3) return;

    const heightInfo = building.heightInfo;
    const layerName = enable3D && heightInfo ? 'BUILDINGS_3D' : 'BUILDINGS';

    // Get terrain elevation for building base (using centroid)
    let terrainElevation = 0;
    if (elevationInterpolator && building.geometry.length > 0) {
      const centroidGeo = {
        lat: building.geometry.reduce((sum, p) => sum + p.lat, 0) / building.geometry.length,
        lon: building.geometry.reduce((sum, p) => sum + p.lon, 0) / building.geometry.length,
      };
      terrainElevation = elevationInterpolator.getElevation(centroidGeo.lat, centroidGeo.lon);
    }

    if (enable3D && heightInfo) {
      // Create true 3D extruded building at terrain elevation
      addBuilding3D(dxf, simplified, heightInfo, layerName, terrainElevation, elevationInterpolator, building.geometry);
    } else {
      // Draw 2D building footprint as closed polygon at terrain elevation
      addPolylineAsLines(dxf, simplified, true, layerName, Colors.Red, elevationInterpolator, building.geometry);
    }

    // Add height label at terrain elevation
    if (includeHeightLabels && heightInfo) {
      const centroid = calculateCentroid(simplified);

      let label = '';
      if (heightInfo.heightSource === 'explicit' || heightInfo.heightSource === 'calculated') {
        label = `H=${heightInfo.totalHeight.toFixed(1)}m`;

        if (heightInfo.levels > 0) {
          label += ` (${heightInfo.levels}L)`;
        }

        if (heightInfo.minHeight > 0) {
          label += ` +${heightInfo.minHeight.toFixed(1)}m`;
        }
      }

      if (label) {
        const textPoint = safePoint3d(centroid[0], centroid[1], terrainElevation);
        if (textPoint) {
          dxf.addText(textPoint, 1.5, label, {
            layerName: 'BUILDING_HEIGHTS',
            colorNumber: 252,
          });
        }
      }
    }
  });
}

/**
 * Add polylines (roads, railways, water streams)
 */
function addPolylines(
  dxf: DxfWriter,
  elements: OSMElement[],
  layerName: string,
  colorNumber: number,
  utmProjection: string,
  elevationInterpolator?: ElevationInterpolator | null
): void {
  elements.forEach(element => {
    if (!element.geometry || element.geometry.length < 2) return;

    const coords = element.geometry.map(point =>
      wgs84ToUTM(point.lon, point.lat, utmProjection)
    );

    // Simplify if too many points
    const simplified = coords.length > 200
      ? simplifyCoordinatesUTM(coords, 1.0)
      : coords;

    if (simplified.length >= 2) {
      // Pass original geometry for elevation lookup
      addPolylineAsLines(dxf, simplified, false, layerName, colorNumber, elevationInterpolator, element.geometry);
    }
  });
}

/**
 * Add polygons (parks, water areas)
 */
function addPolygons(
  dxf: DxfWriter,
  elements: OSMElement[],
  layerName: string,
  colorNumber: number,
  utmProjection: string,
  elevationInterpolator?: ElevationInterpolator | null
): void {
  elements.forEach(element => {
    if (!element.geometry || element.geometry.length < 3) return;

    const coords = element.geometry.map(point =>
      wgs84ToUTM(point.lon, point.lat, utmProjection)
    );

    const simplified = coords.length > 100
      ? simplifyCoordinatesUTM(coords, 0.5)
      : coords;

    if (simplified.length >= 3) {
      // Pass original geometry for elevation lookup
      addPolylineAsLines(dxf, simplified, true, layerName, colorNumber, elevationInterpolator, element.geometry);
    }
  });
}

/**
 * Add contour lines with elevation
 */
function addContours(dxf: DxfWriter, contours: any[], utmProjection: string, minElevation: number = 0): void {
  contours.forEach(contour => {
    if (!contour.coordinates || contour.coordinates.length < 2) return;

    const absoluteElevation = contour.elevation;
    const relativeElevation = absoluteElevation - minElevation; // Make relative to minimum

    // Convert coordinates from [lon, lat] to UTM [x, y, z]
    const points3d: ReturnType<typeof point3d>[] = [];

    for (const coord of contour.coordinates) {
      const lon = coord[0];
      const lat = coord[1];
      const [x, y] = wgs84ToUTM(lon, lat, utmProjection);

      if (isFinite(x) && isFinite(y) && isFinite(relativeElevation)) {
        const pt = safePoint3d(x, y, relativeElevation);
        if (pt) {
          points3d.push(pt);
        }
      }
    }

    // Draw contour as connected lines at the elevation
    if (points3d.length >= 2) {
      for (let i = 0; i < points3d.length - 1; i++) {
        dxf.addLine(points3d[i], points3d[i + 1], {
          layerName: 'CONTOURS',
          colorNumber: 8, // Gray color for contours
        });
      }
    }
  });
}

/**
 * Add elevation points
 */
function addElevationPoints(dxf: DxfWriter, points: any[], utmProjection: string, minElevation: number = 0): void {
  points.forEach(point => {
    const [x, y] = wgs84ToUTM(point.lon, point.lat, utmProjection);
    const absoluteElevation = point.elevation || 0;
    const relativeElevation = absoluteElevation - minElevation; // Make relative to minimum

    if (!isFinite(x) || !isFinite(y) || !isFinite(relativeElevation)) return;

    // Draw point at relative elevation
    dxf.addPoint(x, y, relativeElevation, {
      layerName: 'ELEVATION_POINTS',
      colorNumber: 30,
    });

    // Add text with absolute elevation value (for reference)
    const textPos = safePoint3d(x + 1, y + 1, relativeElevation);
    if (textPos) {
      dxf.addText(textPos, 1.5, absoluteElevation.toFixed(1), {
        layerName: 'ELEVATION_POINTS',
        colorNumber: 30,
      });
    }
  });
}

/**
 * Generate terrain mesh from elevation grid
 * The elevation points are in a regular grid (31x31 for gridSize=30)
 */
function addTerrainMesh(dxf: DxfWriter, points: any[], utmProjection: string, minElevation: number = 0): void {
  if (points.length === 0) return;

  // Determine grid size (assuming square grid)
  const gridSize = Math.round(Math.sqrt(points.length)) - 1; // 30 for a 31x31 grid
  const pointsPerRow = gridSize + 1; // 31 points per row

  console.log(`Generating terrain mesh from ${points.length} points (${pointsPerRow}x${pointsPerRow} grid)...`);

  // Convert all elevation points to UTM coordinates with relative elevation
  const gridPoints: Array<{ x: number; y: number; z: number } | null> = points.map(point => {
    const [x, y] = wgs84ToUTM(point.lon, point.lat, utmProjection);
    const absoluteElevation = point.elevation || 0;
    const relativeElevation = absoluteElevation - minElevation;

    if (!isFinite(x) || !isFinite(y) || !isFinite(relativeElevation)) {
      return null;
    }

    return { x, y, z: relativeElevation };
  });

  let faceCount = 0;

  // Create quad faces from the grid
  // Each grid cell becomes 1 quad face
  for (let i = 0; i < gridSize; i++) {
    for (let j = 0; j < gridSize; j++) {
      // Get the 4 corners of this grid cell
      const topLeft = i * pointsPerRow + j;
      const topRight = topLeft + 1;
      const bottomLeft = (i + 1) * pointsPerRow + j;
      const bottomRight = bottomLeft + 1;

      const p1 = gridPoints[topLeft];
      const p2 = gridPoints[topRight];
      const p3 = gridPoints[bottomRight];
      const p4 = gridPoints[bottomLeft];

      // Skip if any corner is missing
      if (!p1 || !p2 || !p3 || !p4) continue;

      // Create 3D points in counter-clockwise order
      const pt1 = safePoint3d(p1.x, p1.y, p1.z);
      const pt2 = safePoint3d(p2.x, p2.y, p2.z);
      const pt3 = safePoint3d(p3.x, p3.y, p3.z);
      const pt4 = safePoint3d(p4.x, p4.y, p4.z);

      if (!pt1 || !pt2 || !pt3 || !pt4) continue;

      // Create quad face (top-left, top-right, bottom-right, bottom-left)
      dxf.add3dFace(pt1, pt2, pt3, pt4, {
        layerName: 'TERRAIN',
        colorNumber: 82, // Brown/terrain color
      });
      faceCount++;
    }
  }

  console.log(`Generated terrain mesh with ${faceCount} quad faces`);
}

/**
 * Add POI (points of interest)
 */
function addPOI(dxf: DxfWriter, poi: OSMElement[], utmProjection: string): void {
  poi.forEach(element => {
    if (!element.lat || !element.lon) return;

    const [x, y] = wgs84ToUTM(element.lon, element.lat, utmProjection);

    if (!isFinite(x) || !isFinite(y)) return;

    // Draw point
    dxf.addPoint(x, y, 0, {
      layerName: 'POI',
      colorNumber: Colors.Magenta,
    });

    // Add text label
    const name = element.tags?.name || element.tags?.amenity || 'POI';
    const textPos = safePoint3d(x + 2, y + 2);
    if (textPos) {
      dxf.addText(textPos, 2.0, name, {
        layerName: 'POI',
        colorNumber: Colors.Magenta,
      });
    }
  });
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
 * Simplify UTM coordinates using Douglas-Peucker
 */
function simplifyCoordinatesUTM(coords: [number, number][], tolerance: number): [number, number][] {
  if (coords.length <= 2) return coords;

  // Douglas-Peucker simplification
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
