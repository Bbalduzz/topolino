import axios from 'axios';
import { contours } from 'd3-contour';
import { BoundingBox, ElevationPoint, ContourLine, Polygon } from '../types';
import { fromUrl } from 'geotiff';

// OpenTopography API configuration
const OPENTOPOGRAPHY_API = 'https://portal.opentopography.org/API/globaldem';
const OPENTOPOGRAPHY_API_KEY = process.env.OPENTOPOGRAPHY_API_KEY || 'demoapikeyot2022';
const OPENTOPOGRAPHY_DEM_TYPE = process.env.OPENTOPOGRAPHY_DEM_TYPE || 'COP30';

/**
 * Generate grid of points for elevation sampling
 */
function generateElevationGrid(bbox: BoundingBox, gridSize: number = 50): Array<{ lat: number; lon: number }> {
  const latStep = (bbox.maxLat - bbox.minLat) / gridSize;
  const lonStep = (bbox.maxLon - bbox.minLon) / gridSize;

  const points: Array<{ lat: number; lon: number }> = [];

  for (let i = 0; i <= gridSize; i++) {
    for (let j = 0; j <= gridSize; j++) {
      points.push({
        lat: bbox.minLat + i * latStep,
        lon: bbox.minLon + j * lonStep,
      });
    }
  }

  return points;
}

/**
 * Fetch elevation data from OpenTopography using GeoTIFF
 */
export async function fetchElevationData(
  area: BoundingBox | Polygon,
  includePoints: boolean = false
): Promise<ElevationPoint[]> {
  // Convert polygon to bounding box
  const bbox = 'type' in area && area.type === 'Polygon'
    ? {
        minLat: Math.min(...area.coordinates[0].map(c => c[1])),
        minLon: Math.min(...area.coordinates[0].map(c => c[0])),
        maxLat: Math.max(...area.coordinates[0].map(c => c[1])),
        maxLon: Math.max(...area.coordinates[0].map(c => c[0])),
      }
    : area;

  try {
    // Build OpenTopography API URL
    const apiUrl = `${OPENTOPOGRAPHY_API}?` +
      `demtype=${OPENTOPOGRAPHY_DEM_TYPE}&` +
      `south=${bbox.minLat}&` +
      `north=${bbox.maxLat}&` +
      `west=${bbox.minLon}&` +
      `east=${bbox.maxLon}&` +
      `outputFormat=GTiff&` +
      `API_Key=${OPENTOPOGRAPHY_API_KEY}`;

    console.log(`Fetching elevation data from OpenTopography (${OPENTOPOGRAPHY_DEM_TYPE})...`);
    console.log(`Bounding box: ${bbox.minLat},${bbox.minLon} to ${bbox.maxLat},${bbox.maxLon}`);

    // Fetch GeoTIFF from OpenTopography
    const tiff = await fromUrl(apiUrl);
    const image = await tiff.getImage();
    const rasters = await image.readRasters();

    // Get raster data (elevation values)
    const elevationData = rasters[0]; // First band contains elevation
    const width = image.getWidth();
    const height = image.getHeight();

    // Get bounding box from GeoTIFF metadata
    const [minX, minY, maxX, maxY] = image.getBoundingBox();

    console.log(`GeoTIFF dimensions: ${width}x${height}`);
    console.log(`GeoTIFF bbox: ${minY},${minX} to ${maxY},${maxX}`);

    // Sample points from the raster at a reasonable grid density
    const gridSize = 30; // 30x30 grid of points
    const elevationPoints: ElevationPoint[] = [];

    const latStep = (maxY - minY) / gridSize;
    const lonStep = (maxX - minX) / gridSize;

    for (let i = 0; i <= gridSize; i++) {
      for (let j = 0; j <= gridSize; j++) {
        const lat = minY + i * latStep;
        const lon = minX + j * lonStep;

        // Convert geographic coordinates to pixel coordinates
        const pixelX = Math.floor(((lon - minX) / (maxX - minX)) * (width - 1));
        const pixelY = Math.floor(((maxY - lat) / (maxY - minY)) * (height - 1)); // Flip Y axis

        // Get elevation value at this pixel
        const pixelIndex = pixelY * width + pixelX;
        const elevation = elevationData[pixelIndex];

        // Skip NODATA values (typically -32768 or very large negative numbers)
        if (elevation > -9999 && isFinite(elevation)) {
          elevationPoints.push({
            lat,
            lon,
            elevation,
          });
        }
      }
    }

    console.log(`Extracted ${elevationPoints.length} elevation points from GeoTIFF`);

    if (elevationPoints.length === 0) {
      console.warn('No valid elevation points extracted, using fallback');
      const gridPoints = generateElevationGrid(bbox, 30);
      return gridPoints.map(p => ({ ...p, elevation: 0 }));
    }

    // IMPORTANT: Sort points in grid order (north to south, west to east)
    // This ensures proper mesh generation on the frontend
    elevationPoints.sort((a, b) => {
      // Sort by latitude descending (north to south)
      const latDiff = b.lat - a.lat;
      if (Math.abs(latDiff) > 0.00001) return latDiff;
      // Then by longitude ascending (west to east)
      return a.lon - b.lon;
    });

    return elevationPoints;
  } catch (error: any) {
    console.error('OpenTopography error:', error.message);
    console.error('Falling back to zero elevation');

    // Fallback: return grid with zero elevation
    const gridPoints = generateElevationGrid(bbox, 30);
    return gridPoints.map(p => ({ ...p, elevation: 0 }));
  }
}

/**
 * Generate contour lines from elevation points using d3-contour
 */
export function generateContours(
  elevationPoints: ElevationPoint[],
  interval: number,
  bbox: BoundingBox
): ContourLine[] {
  if (elevationPoints.length < 9) { // Need at least 3x3 grid
    return [];
  }

  try {
    // Determine grid dimensions
    const gridSize = Math.round(Math.sqrt(elevationPoints.length));

    // Sort points by lat/lon to ensure they're in grid order
    const sortedPoints = elevationPoints.sort((a, b) => {
      if (Math.abs(a.lat - b.lat) < 0.0001) {
        return a.lon - b.lon;
      }
      return b.lat - a.lat; // Descending latitude
    });

    // Extract elevation values as a flat array
    const values = sortedPoints.map(p => p.elevation);

    // Find min/max elevations for threshold generation
    const minElevation = Math.min(...values);
    const maxElevation = Math.max(...values);

    // Generate threshold breaks
    const thresholds: number[] = [];
    for (let e = Math.ceil(minElevation / interval) * interval; e <= maxElevation; e += interval) {
      thresholds.push(e);
    }

    if (thresholds.length === 0) {
      return [];
    }

    // Generate contours using d3-contour
    const contourGenerator = contours()
      .size([gridSize, gridSize])
      .thresholds(thresholds);

    const contourPolygons = contourGenerator(values);

    // Convert d3 contours to our ContourLine format
    const contourLines: ContourLine[] = contourPolygons
      .map(contour => {
        if (!contour.coordinates || contour.coordinates.length === 0) {
          return null;
        }

        // Convert grid coordinates back to lat/lon
        const latStep = (bbox.maxLat - bbox.minLat) / (gridSize - 1);
        const lonStep = (bbox.maxLon - bbox.minLon) / (gridSize - 1);

        const geoCoordinates = contour.coordinates.map(polygon =>
          polygon.map(ring =>
            ring.map(point => {
              const lon = bbox.minLon + point[0] * lonStep;
              const lat = bbox.maxLat - point[1] * latStep; // Flip Y axis
              return [lon, lat];
            })
          )
        ).flat(2); // Flatten to single array of [lon, lat] pairs

        return {
          elevation: contour.value,
          coordinates: geoCoordinates,
        };
      })
      .filter((c): c is ContourLine => c !== null && c.coordinates.length > 0);

    console.log(`Generated ${contourLines.length} contour lines`);
    return contourLines;
  } catch (error) {
    console.error('Contour generation error:', error);
    return [];
  }
}

/**
 * Sample elevation points for export (every Nth point)
 */
export function sampleElevationPoints(
  elevationPoints: ElevationPoint[],
  sampleRate: number = 5
): ElevationPoint[] {
  return elevationPoints.filter((_, index) => index % sampleRate === 0);
}

/**
 * ALTERNATIVE: Simpler contour generation using grid interpolation
 * This is a placeholder - production system would use libraries like:
 * - conrec (contour generation)
 * - d3-contour
 * - or custom marching squares implementation
 */
export function generateSimpleContours(
  elevationPoints: ElevationPoint[],
  interval: number,
  bbox: BoundingBox
): ContourLine[] {
  // For now, return empty array
  // In production, implement proper contouring algorithm
  // or integrate with specialized library

  console.log(`Contour generation requested with ${interval}m interval`);
  console.log(`Total elevation points: ${elevationPoints.length}`);

  // Placeholder return
  return [];
}
