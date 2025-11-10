/**
 * Building Height Calculator
 * Implements OSM Simple 3D Buildings specification
 * https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings
 * https://wiki.openstreetmap.org/wiki/Key:building:levels
 */

import { BuildingHeightInfo, RoofShape } from '../types';

// Standard conversion: 3 meters per floor (OSM wiki recommendation)
const METERS_PER_LEVEL = 3.0;

// Default building height when no data available
const DEFAULT_BUILDING_HEIGHT = 6.0; // 2 floors

/**
 * Parse numeric value from OSM tag, handling units
 */
function parseHeight(value: string | undefined): number | null {
  if (!value) return null;

  // Remove whitespace
  value = value.trim();

  // Handle meters (explicit)
  if (value.endsWith('m')) {
    const num = parseFloat(value.slice(0, -1));
    return isNaN(num) ? null : num;
  }

  // Handle feet (convert to meters)
  if (value.endsWith('ft') || value.endsWith('\'')) {
    const num = parseFloat(value.replace(/ft|'/, ''));
    return isNaN(num) ? null : num * 0.3048;
  }

  // Plain number (assume meters)
  const num = parseFloat(value);
  return isNaN(num) ? null : num;
}

/**
 * Parse integer level count
 */
function parseLevels(value: string | undefined): number | null {
  if (!value) return null;

  const num = parseInt(value, 10);

  // Must be positive integer (per OSM wiki)
  if (isNaN(num) || num < 0 || !Number.isInteger(num)) {
    return null;
  }

  return num;
}

/**
 * Parse roof shape from OSM tag
 */
function parseRoofShape(value: string | undefined): RoofShape {
  if (!value) return 'flat';

  const normalized = value.toLowerCase().trim();

  const validShapes: RoofShape[] = [
    'flat', 'skillion', 'gabled', 'half-hipped', 'hipped', 'pyramidal',
    'gambrel', 'mansard', 'dome', 'onion', 'round', 'saltbox'
  ];

  if (validShapes.includes(normalized as RoofShape)) {
    return normalized as RoofShape;
  }

  console.warn(`Unknown roof:shape value: "${value}", defaulting to flat`);
  return 'flat';
}

/**
 * Parse roof orientation
 */
function parseRoofOrientation(value: string | undefined): 'along' | 'across' | undefined {
  if (!value) return undefined;

  const normalized = value.toLowerCase().trim();
  if (normalized === 'along' || normalized === 'across') {
    return normalized;
  }

  return undefined;
}

/**
 * Parse angle in degrees
 */
function parseAngle(value: string | undefined): number | undefined {
  if (!value) return undefined;

  const num = parseFloat(value);
  if (isNaN(num)) return undefined;

  // Clamp to 0-90 degrees for roof angles
  return Math.max(0, Math.min(90, num));
}

/**
 * Calculate building height from OSM tags
 *
 * Priority order (per OSM Simple 3D Buildings):
 * 1. height tag (explicit measurement)
 * 2. building:levels * METERS_PER_LEVEL (calculated)
 * 3. Default fallback
 */
export function calculateBuildingHeight(tags: Record<string, string>): BuildingHeightInfo {
  // Extract raw tag values
  const heightTag = tags.height || tags['building:height'];
  const minHeightTag = tags.min_height || tags['building:min_height'];
  const roofHeightTag = tags['roof:height'];
  const levelsTag = tags['building:levels'];
  const minLevelTag = tags['building:min_level'];
  const roofLevelsTag = tags['roof:levels'];

  // Parse values
  const explicitHeight = parseHeight(heightTag);
  const minHeight = parseHeight(minHeightTag) || 0;
  const roofHeight = parseHeight(roofHeightTag) || 0;
  const levels = parseLevels(levelsTag);
  const minLevel = parseLevels(minLevelTag) || 0;
  const roofLevels = parseLevels(roofLevelsTag) || 0;

  // Parse roof properties
  const roofShape = parseRoofShape(tags['roof:shape']);
  const roofOrientation = parseRoofOrientation(tags['roof:orientation']);
  const roofDirection = parseAngle(tags['roof:direction']);
  const roofAngle = parseAngle(tags['roof:angle']);
  const roofColour = tags['roof:colour'] || tags['roof:color'];
  const roofMaterial = tags['roof:material'];

  // Calculate total height
  let totalHeight: number;
  let heightSource: 'explicit' | 'calculated' | 'default';

  if (explicitHeight !== null) {
    // Priority 1: Explicit height tag
    totalHeight = explicitHeight;
    heightSource = 'explicit';
  } else if (levels !== null) {
    // Priority 2: Calculate from levels
    // Formula: (levels + roof_levels) * METERS_PER_LEVEL + min_height
    totalHeight = (levels + roofLevels) * METERS_PER_LEVEL + minHeight;
    heightSource = 'calculated';
  } else {
    // Priority 3: Default
    totalHeight = DEFAULT_BUILDING_HEIGHT;
    heightSource = 'default';
  }

  // Calculate facade height
  // Facade = total height - roof height
  const facadeHeight = Math.max(0, totalHeight - roofHeight);

  // Derive levels if not explicitly set
  const derivedLevels = levels !== null
    ? levels
    : Math.max(1, Math.round((totalHeight - minHeight - roofHeight) / METERS_PER_LEVEL));

  // Validation: ensure physical consistency
  if (minHeight >= totalHeight) {
    console.warn(`Invalid building geometry: min_height (${minHeight}) >= height (${totalHeight})`);
  }

  if (minLevel >= derivedLevels) {
    console.warn(`Invalid building levels: min_level (${minLevel}) >= levels (${derivedLevels})`);
  }

  return {
    totalHeight: Math.max(0, totalHeight),
    minHeight: Math.max(0, minHeight),
    facadeHeight: Math.max(0, facadeHeight),
    roofHeight: Math.max(0, roofHeight),
    levels: derivedLevels,
    minLevel: Math.max(0, minLevel),
    heightSource,
    hasRoof: roofHeight > 0 || roofLevels > 0,
    roofShape,
    roofOrientation,
    roofDirection,
    roofAngle,
    roofColour,
    roofMaterial,
  };
}

/**
 * Format height info for display/export
 */
export function formatBuildingHeightLabel(heightInfo: BuildingHeightInfo): string {
  const parts: string[] = [];

  parts.push(`H=${heightInfo.totalHeight.toFixed(1)}m`);

  if (heightInfo.minHeight > 0) {
    parts.push(`BASE=${heightInfo.minHeight.toFixed(1)}m`);
  }

  parts.push(`LEVELS=${heightInfo.levels}`);

  if (heightInfo.hasRoof) {
    parts.push(`ROOF=${heightInfo.roofHeight.toFixed(1)}m`);
  }

  return parts.join(' | ');
}

/**
 * Get building color based on height (for visualization)
 */
export function getBuildingColorByHeight(heightInfo: BuildingHeightInfo): number {
  const h = heightInfo.totalHeight;

  if (h < 5) return 10;        // Red (low-rise)
  if (h < 15) return 30;       // Orange (mid-rise)
  if (h < 30) return 50;       // Yellow (high-rise)
  return 150;                  // Cyan (skyscraper)
}

/**
 * Check if building should be rendered as 3D
 */
export function shouldRender3D(heightInfo: BuildingHeightInfo): boolean {
  // Only render 3D if we have reliable height data
  return heightInfo.heightSource !== 'default' && heightInfo.totalHeight > 0;
}
