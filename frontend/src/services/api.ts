import axios from 'axios';
import { ExportOptions } from '../types';

const API_BASE_URL = '/api';

export interface ExportStats {
  buildings: number;
  roads: number;
  railways: number;
  waterways: number;
  parks: number;
  poi: number;
  area: number;
}

export interface PreviewGeometry {
  lat: number;
  lon: number;
}

export interface BuildingPreview {
  geometry: PreviewGeometry[];
  heightInfo?: {
    totalHeight: number;
    minHeight: number;
    facadeHeight: number;
    roofHeight: number;
    roofShape: string;
    roofOrientation?: string;
    roofDirection?: number;
    roofAngle?: number;
    roofColour?: string;
    roofMaterial?: string;
  };
}

export interface RoadPreview {
  geometry: PreviewGeometry[];
}

export interface ElevationPoint {
  lat: number;
  lon: number;
  elevation: number;
}

export interface ContourLine {
  elevation: number;
  coordinates: [number, number][];
}

export interface PreviewData {
  buildings: BuildingPreview[];
  roads: {
    main: RoadPreview[];
    secondary: RoadPreview[];
    paths: RoadPreview[];
  };
  parks: RoadPreview[];
  water: RoadPreview[];
  railways: RoadPreview[];
  contours: ContourLine[];
  elevationPoints: ElevationPoint[];
  bbox: {
    minLat: number;
    minLon: number;
    maxLat: number;
    maxLon: number;
  };
  utmZone: string;
}

export interface ExportResult {
  blob: Blob;
  stats: ExportStats;
  filename: string;
  previewData?: PreviewData;
}

export async function exportToDXF(options: ExportOptions): Promise<ExportResult> {
  const response = await axios.post(`${API_BASE_URL}/export-dxf`, options, {
    timeout: 120000, // 2 minutes
  });

  // Extract data from JSON response body
  const { dxfContent, filename, stats, previewData, area, format } = response.data;

  // Determine MIME type based on format
  const mimeTypes: Record<string, string> = {
    dxf: 'application/dxf',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
  };

  const mimeType = format ? mimeTypes[format] : 'application/dxf';

  // Convert file content string to Blob for download
  const blob = new Blob([dxfContent], { type: mimeType });

  return {
    blob,
    stats,
    filename,
    previewData,
  };
}

export async function checkHealth(): Promise<any> {
  const response = await axios.get('/health');
  return response.data;
}
