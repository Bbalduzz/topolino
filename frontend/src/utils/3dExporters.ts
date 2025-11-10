import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { PreviewData } from '../services/api';

/**
 * Build a Three.js scene from preview data
 */
function buildSceneFromPreviewData(previewData: PreviewData, roadWidth: number = 4): THREE.Scene {
  const scene = new THREE.Scene();

  const centerLat = (previewData.bbox.minLat + previewData.bbox.maxLat) / 2;
  const centerLon = (previewData.bbox.minLon + previewData.bbox.maxLon) / 2;

  const latToMeters = (lat: number) => (lat - centerLat) * 111320;
  const lonToMeters = (lon: number) => (lon - centerLon) * 111320 * Math.cos(centerLat * Math.PI / 180);

  // Create elevation interpolator if elevation data is available
  let minElevation = 0;
  let elevationInterpolator: Map<string, number> | null = null;

  if (previewData.elevationPoints && previewData.elevationPoints.length > 0) {
    // Find minimum elevation
    minElevation = Math.min(...previewData.elevationPoints.map(p => p.elevation));
    console.log(`STL/OBJ Export: Minimum elevation: ${minElevation.toFixed(2)}m`);

    // Build elevation lookup map
    elevationInterpolator = new Map();
    previewData.elevationPoints.forEach(point => {
      const key = `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`;
      elevationInterpolator!.set(key, point.elevation - minElevation);
    });
  }

  // Helper function to get elevation at a given lat/lon
  const getElevation = (lat: number, lon: number): number => {
    if (!elevationInterpolator) return 0;

    // Try exact match first
    const exactKey = `${lat.toFixed(6)},${lon.toFixed(6)}`;
    if (elevationInterpolator.has(exactKey)) {
      return elevationInterpolator.get(exactKey)!;
    }

    // Find nearest neighbor
    let minDist = Infinity;
    let nearestElevation = 0;

    previewData.elevationPoints.forEach(point => {
      const dist = Math.sqrt(
        Math.pow(point.lat - lat, 2) + Math.pow(point.lon - lon, 2)
      );
      if (dist < minDist) {
        minDist = dist;
        nearestElevation = point.elevation - minElevation;
      }
    });

    return nearestElevation;
  };

  // Generate terrain mesh if elevation data is available
  if (previewData.elevationPoints && previewData.elevationPoints.length > 0) {
    const gridSize = Math.round(Math.sqrt(previewData.elevationPoints.length)) - 1;
    const pointsPerRow = gridSize + 1;

    // IMPORTANT: Sort elevation points in grid order (top-to-bottom, left-to-right)
    const sortedPoints = [...previewData.elevationPoints].sort((a, b) => {
      // Sort by latitude (descending - north to south)
      const latDiff = b.lat - a.lat;
      if (Math.abs(latDiff) > 0.00001) return latDiff;
      // Then by longitude (ascending - west to east)
      return a.lon - b.lon;
    });

    const terrainGeometry = new THREE.BufferGeometry();
    const vertices: number[] = [];
    const indices: number[] = [];

    // Create vertices from sorted elevation points
    sortedPoints.forEach(point => {
      const x = lonToMeters(point.lon);
      const y = point.elevation - minElevation;
      const z = -latToMeters(point.lat);
      vertices.push(x, y, z);
    });

    // Create triangle indices from grid
    for (let i = 0; i < gridSize; i++) {
      for (let j = 0; j < gridSize; j++) {
        const topLeft = i * pointsPerRow + j;
        const topRight = topLeft + 1;
        const bottomLeft = (i + 1) * pointsPerRow + j;
        const bottomRight = bottomLeft + 1;

        indices.push(topLeft, topRight, bottomLeft);
        indices.push(topRight, bottomRight, bottomLeft);
      }
    }

    terrainGeometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    terrainGeometry.setIndex(indices);
    terrainGeometry.computeVertexNormals();

    const terrainMaterial = new THREE.MeshStandardMaterial({ color: 0xd2b48c });
    const terrainMesh = new THREE.Mesh(terrainGeometry, terrainMaterial);
    scene.add(terrainMesh);

    console.log(`STL/OBJ Export: Terrain mesh created with ${indices.length / 3} triangles`);
  }

  // Add buildings at terrain elevation
  previewData.buildings.forEach((building) => {
    if (!building.geometry || building.geometry.length < 3) return;

    const height = building.heightInfo?.totalHeight || 10;
    const minHeight = building.heightInfo?.minHeight || 0;

    // Calculate terrain elevation at building centroid
    const centroidLat = building.geometry.reduce((sum, p) => sum + p.lat, 0) / building.geometry.length;
    const centroidLon = building.geometry.reduce((sum, p) => sum + p.lon, 0) / building.geometry.length;
    const terrainElevation = getElevation(centroidLat, centroidLon);

    const shape = new THREE.Shape();
    building.geometry.forEach((point, idx) => {
      const x = lonToMeters(point.lon);
      const z = -latToMeters(point.lat);

      if (idx === 0) {
        shape.moveTo(x, z);
      } else {
        shape.lineTo(x, z);
      }
    });

    const extrudeSettings = {
      depth: height - minHeight,
      bevelEnabled: false,
    };

    const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    const material = new THREE.MeshStandardMaterial({ color: 0xcccccc });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = terrainElevation + minHeight; // Position at terrain elevation

    scene.add(mesh);
  });

  // Add parks as extruded shapes at terrain elevation
  previewData.parks.forEach((park) => {
    if (!park.geometry || park.geometry.length < 3) return;

    // Calculate average terrain elevation for park
    const avgElevation = park.geometry.reduce((sum, p) => sum + getElevation(p.lat, p.lon), 0) / park.geometry.length;

    const shape = new THREE.Shape();
    park.geometry.forEach((point, idx) => {
      const x = lonToMeters(point.lon);
      const z = -latToMeters(point.lat);

      if (idx === 0) {
        shape.moveTo(x, z);
      } else {
        shape.lineTo(x, z);
      }
    });

    const extrudeSettings = {
      depth: 1, // Small extrusion for parks
      bevelEnabled: false,
    };

    const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    const material = new THREE.MeshStandardMaterial({ color: 0x90ee90 });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = avgElevation; // Position at terrain elevation

    scene.add(mesh);
  });

  // Add roads as extruded tubes draped on terrain
  [...previewData.roads.main, ...previewData.roads.secondary, ...previewData.roads.paths].forEach((road) => {
    if (!road.geometry || road.geometry.length < 2) return;

    const points = road.geometry.map(p => {
      const x = lonToMeters(p.lon);
      const z = -latToMeters(p.lat);
      const y = getElevation(p.lat, p.lon) + 0.5; // Elevation + slight offset
      return new THREE.Vector3(x, y, z);
    });

    // Create a tube geometry along the path with specified width
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeometry = new THREE.TubeGeometry(
      curve,
      Math.max(points.length * 2, 20), // Number of segments
      roadWidth / 2, // Radius (half of width)
      8, // Radial segments
      false
    );
    const material = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const mesh = new THREE.Mesh(tubeGeometry, material);
    scene.add(mesh);
  });

  // Add contour lines as elevated 3D lines
  if (previewData.contours && previewData.contours.length > 0) {
    console.log(`STL/OBJ Export: Adding ${previewData.contours.length} contour lines`);

    previewData.contours.forEach((contour) => {
      if (!contour.coordinates || contour.coordinates.length < 2) return;

      // Convert contour coordinates to 3D points at the contour elevation
      const points = contour.coordinates.map(coord => {
        const lon = coord[0];
        const lat = coord[1];
        const x = lonToMeters(lon);
        const z = -latToMeters(lat);
        // Use the contour's elevation (relative to minElevation) plus small offset to sit above terrain
        const y = (contour.elevation - minElevation) + 0.2;
        return new THREE.Vector3(x, y, z);
      });

      // Create tube geometry for contour line (thin tubes for visibility)
      const curve = new THREE.CatmullRomCurve3(points);
      const tubeGeometry = new THREE.TubeGeometry(
        curve,
        Math.max(points.length * 2, 20), // Number of segments
        0.3, // Thin radius for contour lines
        6, // Radial segments
        false
      );

      // Use brown/earth color for contours to distinguish from roads
      const material = new THREE.MeshStandardMaterial({ color: 0x8B4513 });
      const mesh = new THREE.Mesh(tubeGeometry, material);
      scene.add(mesh);
    });
  }

  return scene;
}

/**
 * Generate STL content from preview data
 */
export function generateSTLBlob(previewData: PreviewData, roadWidth: number = 4): Blob {
  const scene = buildSceneFromPreviewData(previewData, roadWidth);
  const exporter = new STLExporter();

  // Export as binary STL (smaller file size)
  const result = exporter.parse(scene, { binary: true });
  return new Blob([result], { type: 'application/octet-stream' });
}

/**
 * Generate OBJ content from preview data
 */
export function generateOBJBlob(previewData: PreviewData, roadWidth: number = 4): Blob {
  const scene = buildSceneFromPreviewData(previewData, roadWidth);
  const exporter = new OBJExporter();

  const result = exporter.parse(scene);
  return new Blob([result], { type: 'text/plain' });
}

/**
 * Export scene as STL
 */
export function exportToSTL(previewData: PreviewData, filename: string, roadWidth: number = 4): void {
  const blob = generateSTLBlob(previewData, roadWidth);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace('.dxf', '.stl');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Export scene as OBJ
 */
export function exportToOBJ(previewData: PreviewData, filename: string, roadWidth: number = 4): void {
  const blob = generateOBJBlob(previewData, roadWidth);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace('.dxf', '.obj');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
