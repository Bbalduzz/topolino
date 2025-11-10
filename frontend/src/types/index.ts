export interface BoundingBox {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export interface Polygon {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface LayerOptions {
  buildings: boolean;
  roads: boolean;
  railways: boolean;
  parks: boolean;
  water: boolean;
  contours: boolean;
  elevationPoints: boolean;
  poi: boolean;
}

export interface ExportOptions {
  area: BoundingBox | Polygon;
  layers: LayerOptions;
  format?: 'dxf' | 'svg' | 'pdf';
  contourInterval: number;
  projection?: string;
  buildings3D?: boolean;
  includeHeightLabels?: boolean;
}

export interface ExportResponse {
  success: boolean;
  message?: string;
  error?: string;
}
