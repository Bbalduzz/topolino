import axios from 'axios';
import { BoundingBox, Polygon, OSMData, OSMElement, ProcessedData } from '../types';
import { calculateBuildingHeight } from './buildingHeightCalculator';

// Multiple Overpass API instances for load distribution
const OVERPASS_APIS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.ru/api/interpreter',
];
const TIMEOUT = 60000; // 60 seconds
let currentApiIndex = 0;

/**
 * Build Overpass QL query for extracting OSM data
 */
function buildOverpassQuery(area: BoundingBox | Polygon, layers: Record<string, boolean>): string {
  let areaFilter: string;

  // Check if it's a polygon or bounding box
  if ('type' in area && area.type === 'Polygon') {
    // Build polygon filter: (poly:"lat1 lon1 lat2 lon2 ...")
    const coords = area.coordinates[0];
    const polyStr = coords.map((coord: number[]) => `${coord[1]} ${coord[0]}`).join(' ');
    areaFilter = `(poly:"${polyStr}")`;
  } else {
    // Use bounding box
    areaFilter = `(${area.minLat},${area.minLon},${area.maxLat},${area.maxLon})`;
  }

  let query = '[out:json][timeout:60];(';

  // Buildings
  if (layers.buildings) {
    query += `
      way["building"]${areaFilter};
      relation["building"]${areaFilter};
    `;
  }

  // Roads (highways)
  if (layers.roads) {
    query += `
      way["highway"]${areaFilter};
    `;
  }

  // Railways
  if (layers.railways) {
    query += `
      way["railway"]${areaFilter};
    `;
  }

  // Parks and green areas
  if (layers.parks) {
    query += `
      way["leisure"="park"]${areaFilter};
      way["leisure"="garden"]${areaFilter};
      way["landuse"="grass"]${areaFilter};
      way["landuse"="forest"]${areaFilter};
      relation["leisure"="park"]${areaFilter};
    `;
  }

  // Water (rivers, canals, lakes, etc.)
  if (layers.water) {
    query += `
      way["waterway"]${areaFilter};
      way["natural"="water"]${areaFilter};
      relation["waterway"]${areaFilter};
      relation["natural"="water"]${areaFilter};
    `;
  }

  // POI
  if (layers.poi) {
    query += `
      node["amenity"~"school|hospital|place_of_worship|town_hall|fire_station|police"]${areaFilter};
      way["amenity"~"school|hospital|place_of_worship|town_hall|fire_station|police"]${areaFilter};
    `;
  }

  query += ');out body;>;out skel qt;';
  return query;
}

/**
 * Fetch OSM data from Overpass API with fallback to alternative instances
 */
export async function fetchOSMData(area: BoundingBox | Polygon, layers: Record<string, boolean>): Promise<OSMData> {
  const query = buildOverpassQuery(area, layers);
  let lastError: Error | null = null;

  // Try each API instance
  for (let attempt = 0; attempt < OVERPASS_APIS.length; attempt++) {
    const apiUrl = OVERPASS_APIS[(currentApiIndex + attempt) % OVERPASS_APIS.length];

    try {
      console.log(`Attempting Overpass API: ${apiUrl}`);
      const response = await axios.post<OSMData>(
        apiUrl,
        `data=${encodeURIComponent(query)}`,
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: TIMEOUT,
        }
      );

      // Success! Update the current index for next request
      currentApiIndex = (currentApiIndex + attempt) % OVERPASS_APIS.length;
      console.log(`Successfully fetched from: ${apiUrl}`);
      return response.data;
    } catch (error: any) {
      console.error(`Failed with ${apiUrl}:`, error.response?.status || error.message);

      // Store the error for later
      if (error.code === 'ECONNABORTED') {
        lastError = new Error('Overpass API request timed out. Try a smaller area.');
      } else if (error.response?.status === 429) {
        lastError = new Error('Rate limit exceeded. Trying alternative server...');
        // Continue to next API instance
        continue;
      } else if (error.response?.status === 504) {
        lastError = new Error('Gateway timeout. The area might be too large or complex.');
      } else {
        lastError = new Error(`Overpass API error: ${error.message}`);
      }

      // If this is not a rate limit error, throw immediately
      if (error.response?.status !== 429) {
        throw lastError;
      }
    }
  }

  // All APIs failed
  throw lastError || new Error('All Overpass API instances failed. Please try again later.');
}

/**
 * Process and categorize OSM elements
 */
export function processOSMData(osmData: OSMData): ProcessedData {
  const nodeMap = new Map<number, OSMElement>();
  const ways: OSMElement[] = [];
  const relations: OSMElement[] = [];

  // First pass: index nodes and categorize elements
  osmData.elements.forEach(element => {
    if (element.type === 'node') {
      nodeMap.set(element.id, element);
    } else if (element.type === 'way') {
      ways.push(element);
    } else if (element.type === 'relation') {
      relations.push(element);
    }
  });

  // Second pass: build geometries for ways
  ways.forEach(way => {
    if (way.nodes) {
      way.geometry = way.nodes
        .map(nodeId => nodeMap.get(nodeId))
        .filter(node => node && node.lat && node.lon)
        .map(node => ({ lat: node!.lat!, lon: node!.lon! }));
    }
  });

  // Categorize elements
  const buildings: OSMElement[] = [];
  const roadsMain: OSMElement[] = [];
  const roadsSecondary: OSMElement[] = [];
  const roadsPaths: OSMElement[] = [];
  const railways: OSMElement[] = [];
  const parks: OSMElement[] = [];
  const water: OSMElement[] = [];
  const poi: OSMElement[] = [];

  [...ways, ...relations].forEach(element => {
    const tags = element.tags || {};

    // Buildings
    if (tags.building) {
      // Calculate height information from OSM tags
      element.heightInfo = calculateBuildingHeight(tags);
      buildings.push(element);
    }

    // Roads
    if (tags.highway) {
      if (['motorway', 'trunk', 'primary'].includes(tags.highway)) {
        roadsMain.push(element);
      } else if (['secondary', 'tertiary', 'residential', 'unclassified'].includes(tags.highway)) {
        roadsSecondary.push(element);
      } else if (['footway', 'path', 'track', 'service', 'cycleway'].includes(tags.highway)) {
        roadsPaths.push(element);
      } else {
        roadsSecondary.push(element); // Default
      }
    }

    // Railways
    if (tags.railway) {
      railways.push(element);
    }

    // Parks
    if (tags.leisure === 'park' || tags.leisure === 'garden' ||
        tags.landuse === 'grass' || tags.landuse === 'forest') {
      parks.push(element);
    }

    // Water
    if (tags.waterway || tags.natural === 'water') {
      water.push(element);
    }
  });

  // POI (nodes with amenity tag)
  osmData.elements.forEach(element => {
    if (element.type === 'node' && element.tags?.amenity) {
      poi.push(element);
    }
  });

  return {
    buildings,
    roads: {
      main: roadsMain,
      secondary: roadsSecondary,
      paths: roadsPaths,
    },
    railways,
    parks,
    water,
    poi,
    contours: [], // Will be filled by elevation service
    elevationPoints: [], // Will be filled by elevation service
  };
}
