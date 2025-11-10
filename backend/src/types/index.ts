export interface BoundingBox {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export interface Polygon {
  type: 'Polygon';
  coordinates: number[][][]; // GeoJSON format
}

export interface ExportOptions {
  area: BoundingBox | Polygon;
  layers: {
    buildings: boolean;
    roads: boolean;
    railways: boolean;
    parks: boolean;
    water: boolean;
    contours: boolean;
    elevationPoints: boolean;
    poi: boolean;
  };
  format?: 'dxf' | 'svg' | 'pdf'; // Export format (default: dxf)
  contourInterval: number; // meters (1, 2, 5, 10)
  projection?: string; // UTM zone (auto-detected if not provided)
  buildings3D?: boolean; // Export buildings with 3D height information
  includeHeightLabels?: boolean; // Add height text labels to buildings
}

export type RoofShape =
  | 'flat'
  | 'skillion'
  | 'gabled'
  | 'half-hipped'
  | 'hipped'
  | 'pyramidal'
  | 'gambrel'
  | 'mansard'
  | 'dome'
  | 'onion'
  | 'round'
  | 'saltbox';

export interface BuildingHeightInfo {
  totalHeight: number;
  minHeight: number;
  facadeHeight: number;
  roofHeight: number;
  levels: number;
  minLevel: number;
  heightSource: 'explicit' | 'calculated' | 'default';
  hasRoof: boolean;
  // Roof properties
  roofShape: RoofShape;
  roofOrientation?: 'along' | 'across'; // Ridge parallel to longest/shortest side
  roofDirection?: number; // Direction in degrees (0-360)
  roofAngle?: number; // Inclination angle in degrees
  roofColour?: string;
  roofMaterial?: string;
}

export interface OSMElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  nodes?: number[];
  members?: Array<{
    type: string;
    ref: number;
    role: string;
  }>;
  geometry?: Array<{ lat: number; lon: number }>;
  heightInfo?: BuildingHeightInfo; // Building height data (for buildings only)
}

export interface OSMData {
  elements: OSMElement[];
}

export interface ElevationPoint {
  lat: number;
  lon: number;
  elevation: number;
}

export interface ContourLine {
  elevation: number;
  coordinates: number[][];
}

export interface ProcessedData {
  buildings: OSMElement[];
  roads: {
    main: OSMElement[];
    secondary: OSMElement[];
    paths: OSMElement[];
  };
  railways: OSMElement[];
  parks: OSMElement[];
  water: OSMElement[];
  poi: OSMElement[];
  contours: ContourLine[];
  elevationPoints: ElevationPoint[];
}
