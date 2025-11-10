import { Request, Response } from 'express';
import { ExportOptions } from '../types';
import { fetchOSMData, processOSMData } from '../services/overpassService';
import { fetchElevationData, sampleElevationPoints, generateContours } from '../services/elevationService';
import { generateDXF } from '../services/dxfGenerator';
import { generateSVG } from '../services/svgGenerator';
import { calculateArea, getUTMZone, getUTMProjection } from '../services/geometryUtils';

/**
 * Main export endpoint handler
 */
export async function exportToDXF(req: Request, res: Response): Promise<void> {
  try {
    const options: ExportOptions = req.body;

    // Validate area
    if (!options.area) {
      res.status(400).json({ error: 'Area is required' });
      return;
    }

    // Convert to bounding box if polygon provided
    const bbox = 'minLat' in options.area
      ? options.area
      : {
          minLat: Math.min(...options.area.coordinates[0].map(c => c[1])),
          minLon: Math.min(...options.area.coordinates[0].map(c => c[0])),
          maxLat: Math.max(...options.area.coordinates[0].map(c => c[1])),
          maxLon: Math.max(...options.area.coordinates[0].map(c => c[0])),
        };

    // Check area size
    const areaSqKm = calculateArea(bbox);
    if (areaSqKm > 25) {
      res.status(400).json({
        error: 'Area too large',
        message: `Selected area is ${areaSqKm.toFixed(2)} km². Maximum allowed is 25 km².`,
        areaSqKm,
      });
      return;
    }

    console.log(`Processing export for area: ${areaSqKm.toFixed(2)} km²`);

    // Determine UTM projection
    const centerLon = (bbox.minLon + bbox.maxLon) / 2;
    const centerLat = (bbox.minLat + bbox.maxLat) / 2;
    const utmZone = options.projection || getUTMZone(centerLon, centerLat);
    const utmProjection = getUTMProjection(utmZone);

    console.log(`Using UTM zone: ${utmZone}`);

    // Fetch OSM data - use original area (polygon or bbox) for precise filtering
    console.log('Fetching OSM data...');
    const osmData = await fetchOSMData(options.area, options.layers);
    const processedData = processOSMData(osmData);

    console.log(`Fetched ${osmData.elements.length} OSM elements`);
    console.log(`Buildings: ${processedData.buildings.length}`);
    console.log(`Roads: ${processedData.roads.main.length + processedData.roads.secondary.length + processedData.roads.paths.length}`);

    // Fetch elevation data if requested
    if (options.layers.contours || options.layers.elevationPoints) {
      console.log('Fetching elevation data...');
      const elevationData = await fetchElevationData(options.area, options.layers.elevationPoints);

      // Always store elevation points when elevation data is fetched
      // (needed for terrain mesh and feature draping)
      processedData.elevationPoints = elevationData;
      console.log(`Stored ${processedData.elevationPoints.length} elevation points for terrain mesh`);

      // Generate contour lines using d3-contour
      if (options.layers.contours) {
        console.log('Generating contour lines...');
        processedData.contours = generateContours(
          elevationData,
          options.contourInterval || 10,
          bbox
        );
        console.log(`Generated ${processedData.contours.length} contour lines`);
      }
    }

    // Determine export format (default to DXF)
    const format = options.format || 'dxf';
    console.log(`Requested format: ${format}`);

    // Generate file content based on format
    let fileContent: string;
    let fileExtension: string;

    if (format === 'svg') {
      console.log('Generating SVG...');
      fileContent = generateSVG(processedData, bbox, utmProjection);
      fileExtension = 'svg';
      console.log(`SVG generated successfully, size: ${fileContent.length} bytes`);
    } else if (format === 'dxf') {
      console.log('Generating DXF...');
      fileContent = generateDXF(processedData, bbox, utmProjection, {
        buildings3D: options.buildings3D,
        includeHeightLabels: options.includeHeightLabels,
      });
      fileExtension = 'dxf';
    } else {
      res.status(400).json({
        error: 'Invalid format',
        message: `Format "${format}" is not supported. Supported formats: dxf, svg`,
      });
      return;
    }

    // Calculate statistics
    const stats = {
      buildings: processedData.buildings.length,
      roads: processedData.roads.main.length + processedData.roads.secondary.length + processedData.roads.paths.length,
      railways: processedData.railways.length,
      waterways: processedData.water.length,
      parks: processedData.parks.length,
      poi: processedData.poi.length,
      contours: processedData.contours.length,
      elevationPoints: processedData.elevationPoints.length,
      area: areaSqKm,
    };

    // Prepare full geometry data for preview (sent in body, no simplification)
    const previewData = {
      buildings: processedData.buildings.map(b => ({
        geometry: b.geometry,
        heightInfo: b.heightInfo,
      })),
      roads: {
        main: processedData.roads.main.map(r => ({ geometry: r.geometry })),
        secondary: processedData.roads.secondary.map(r => ({ geometry: r.geometry })),
        paths: processedData.roads.paths.map(r => ({ geometry: r.geometry })),
      },
      parks: processedData.parks.map(p => ({ geometry: p.geometry })),
      water: processedData.water.map(w => ({ geometry: w.geometry })),
      railways: processedData.railways.map(r => ({ geometry: r.geometry })),
      contours: processedData.contours,
      elevationPoints: processedData.elevationPoints,
      bbox,
      utmZone,
    };

    // Send JSON response with file content and preview data in body
    const filename = `export_${Date.now()}.${fileExtension}`;

    res.json({
      dxfContent: fileContent, // Keep same field name for compatibility
      filename,
      stats,
      previewData,
      area: areaSqKm,
      format: fileExtension,
    });

    console.log(`${format.toUpperCase()} export completed successfully`);
  } catch (error: any) {
    console.error('Export error:', error);
    res.status(500).json({
      error: 'Export failed',
      message: error.message,
    });
  }
}

/**
 * Health check endpoint
 */
export function healthCheck(req: Request, res: Response): void {
  res.json({
    status: 'ok',
    service: 'Topolino Export API',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
}
