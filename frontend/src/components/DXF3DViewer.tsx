import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PreviewData } from '../services/api';

interface DXF3DViewerProps {
  previewData: PreviewData;
  roadWidth?: number;
}

export const DXF3DViewer: React.FC<DXF3DViewerProps> = ({ previewData, roadWidth = 4 }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    // Scene setup
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xffffff);
    scene.fog = new THREE.Fog(0xffffff, 1000, 10000);

    // Camera
    const camera = new THREE.PerspectiveCamera(
      45,
      containerRef.current.clientWidth / containerRef.current.clientHeight,
      1,
      20000
    );
    camera.position.set(500, 800, 1000);
    camera.lookAt(0, 0, 0);

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 100;
    controls.maxDistance = 5000;
    controls.maxPolarAngle = Math.PI / 2;

    // Lights - softer lighting for clean architectural look
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.5);
    dirLight.position.set(500, 1000, 500);
    dirLight.castShadow = true;
    dirLight.shadow.camera.left = -1000;
    dirLight.shadow.camera.right = 1000;
    dirLight.shadow.camera.top = 1000;
    dirLight.shadow.camera.bottom = -1000;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    scene.add(dirLight);

    // Calculate map bounds for texture
    const centerLat = (previewData.bbox.minLat + previewData.bbox.maxLat) / 2;
    const centerLon = (previewData.bbox.minLon + previewData.bbox.maxLon) / 2;
    const latRange = previewData.bbox.maxLat - previewData.bbox.minLat;
    const lonRange = previewData.bbox.maxLon - previewData.bbox.minLon;

    // Convert lat/lon to local coordinates (meters from center)
    const latToMeters = (lat: number) => (lat - centerLat) * 111320; // ~111km per degree
    const lonToMeters = (lon: number) => (lon - centerLon) * 111320 * Math.cos(centerLat * Math.PI / 180);

    // Generate terrain mesh if elevation data is available, otherwise use flat ground plane
    if (previewData.elevationPoints && previewData.elevationPoints.length > 0) {
      console.log(`Generating terrain mesh from ${previewData.elevationPoints.length} elevation points`);

      // Determine grid size (assuming square grid)
      const gridSize = Math.round(Math.sqrt(previewData.elevationPoints.length)) - 1;
      const pointsPerRow = gridSize + 1;

      // IMPORTANT: Sort elevation points in grid order (top-to-bottom, left-to-right)
      // This ensures the vertices are in the correct order for triangle generation
      const sortedPoints = [...previewData.elevationPoints].sort((a, b) => {
        // Sort by latitude (descending - north to south)
        const latDiff = b.lat - a.lat;
        if (Math.abs(latDiff) > 0.00001) return latDiff;
        // Then by longitude (ascending - west to east)
        return a.lon - b.lon;
      });

      console.log('Elevation range:', {
        minLat: Math.min(...sortedPoints.map(p => p.lat)),
        maxLat: Math.max(...sortedPoints.map(p => p.lat)),
        minLon: Math.min(...sortedPoints.map(p => p.lon)),
        maxLon: Math.max(...sortedPoints.map(p => p.lon)),
        minElev: Math.min(...sortedPoints.map(p => p.elevation)),
        maxElev: Math.max(...sortedPoints.map(p => p.elevation)),
      });

      // Create geometry for terrain mesh
      const terrainGeometry = new THREE.BufferGeometry();
      const vertices: number[] = [];
      const indices: number[] = [];
      const colors: number[] = [];

      // Find elevation for minimum
      const elevations = sortedPoints.map(p => p.elevation);
      const minElev = Math.min(...elevations);
      const maxElev = Math.max(...elevations);
      const elevRange = maxElev - minElev;

      // Create vertices from sorted elevation points
      sortedPoints.forEach(point => {
        const x = lonToMeters(point.lon);
        const y = point.elevation - minElev;  // Relative elevation
        const z = -latToMeters(point.lat);
        vertices.push(x, y, z);

        // Color gradient based on elevation (darker at lower elevations)
        const elevationFactor = elevRange > 0 ? (point.elevation - minElev) / elevRange : 0;
        const baseColor = 0.7 + (elevationFactor * 0.2); // 0.7 to 0.9
        colors.push(baseColor, baseColor * 0.95, baseColor * 0.85); // Slight tan/brown tint
      });

      // Create triangle indices from grid
      for (let i = 0; i < gridSize; i++) {
        for (let j = 0; j < gridSize; j++) {
          const topLeft = i * pointsPerRow + j;
          const topRight = topLeft + 1;
          const bottomLeft = (i + 1) * pointsPerRow + j;
          const bottomRight = bottomLeft + 1;

          // First triangle
          indices.push(topLeft, topRight, bottomLeft);
          // Second triangle
          indices.push(topRight, bottomRight, bottomLeft);
        }
      }

      terrainGeometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      terrainGeometry.setIndex(indices);
      terrainGeometry.computeVertexNormals();

      const terrainMaterial = new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
      });

      const terrainMesh = new THREE.Mesh(terrainGeometry, terrainMaterial);
      terrainMesh.receiveShadow = true;
      scene.add(terrainMesh);

      console.log(`Terrain mesh created with ${indices.length / 3} triangles`);
    } else {
      // Fallback: Simple flat ground plane
      const latDeltaMeters = latRange * 111320;
      const lonDeltaMeters = lonRange * 111320 * Math.cos(centerLat * Math.PI / 180);
      const planeWidth = Math.max(lonDeltaMeters * 3, 2000);
      const planeHeight = Math.max(latDeltaMeters * 3, 2000);

      const groundGeometry = new THREE.PlaneGeometry(planeWidth, planeHeight);
      const groundMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
      });
      const ground = new THREE.Mesh(groundGeometry, groundMaterial);
      ground.rotation.x = -Math.PI / 2;
      scene.add(ground);
    }

    // Create elevation interpolator if elevation data is available
    let minElevation = 0;
    let elevationInterpolator: Map<string, number> | null = null;

    if (previewData.elevationPoints && previewData.elevationPoints.length > 0) {
      // Find minimum elevation
      minElevation = Math.min(...previewData.elevationPoints.map(p => p.elevation));
      console.log(`Minimum elevation: ${minElevation.toFixed(2)}m (will be used as Y=0)`);

      // Build elevation lookup map (lat,lon -> relative elevation)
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

    // Render buildings as 3D extruded shapes
    previewData.buildings.forEach((building) => {
      if (!building.geometry || building.geometry.length < 3) return;

      const height = building.heightInfo?.totalHeight || 10;
      const minHeight = building.heightInfo?.minHeight || 0;

      // Calculate terrain elevation at building centroid
      const centroidLat = building.geometry.reduce((sum, p) => sum + p.lat, 0) / building.geometry.length;
      const centroidLon = building.geometry.reduce((sum, p) => sum + p.lon, 0) / building.geometry.length;
      const terrainElevation = getElevation(centroidLat, centroidLon);

      // Create shape from footprint
      const shape = new THREE.Shape();
      building.geometry.forEach((point, idx) => {
        const x = lonToMeters(point.lon);
        const y = latToMeters(point.lat); // Will become Z after rotation

        if (idx === 0) {
          shape.moveTo(x, y);
        } else {
          shape.lineTo(x, y);
        }
      });

      // Extrude settings
      const extrudeSettings = {
        depth: height - minHeight,
        bevelEnabled: false,
      };

      const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);

      // White/light gray material for clean architectural look
      const material = new THREE.MeshLambertMaterial({
        color: 0xf5f5f5,
        emissive: 0x000000,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2; // Rotate to stand upright
      mesh.position.y = terrainElevation + minHeight; // Position at terrain elevation
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      scene.add(mesh);

      // Add subtle outline/edges (added to scene separately to avoid double rotation)
      const edges = new THREE.EdgesGeometry(geometry);
      const lineMaterial = new THREE.LineBasicMaterial({ color: 0xcccccc, linewidth: 1 });
      const line = new THREE.LineSegments(edges, lineMaterial);
      line.rotation.x = -Math.PI / 2;
      line.position.y = terrainElevation + minHeight; // Position at terrain elevation
      scene.add(line);
    });

    // Render roads as tubes with specified width, draped on terrain
    const roadMaterial = new THREE.MeshLambertMaterial({ color: 0xdddddd });

    [...previewData.roads.main, ...previewData.roads.secondary, ...previewData.roads.paths].forEach((road) => {
      if (!road.geometry || road.geometry.length < 2) return;

      const points = road.geometry.map(p => {
        const x = lonToMeters(p.lon);
        const z = -latToMeters(p.lat);
        const y = getElevation(p.lat, p.lon) + 0.5; // Get terrain elevation + slight offset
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
      const mesh = new THREE.Mesh(tubeGeometry, roadMaterial);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    });

    // Render parks draped on terrain
    previewData.parks.forEach((park) => {
      if (!park.geometry || park.geometry.length < 3) return;

      // Calculate average terrain elevation for park
      const avgElevation = park.geometry.reduce((sum, p) => sum + getElevation(p.lat, p.lon), 0) / park.geometry.length;

      const shape = new THREE.Shape();
      park.geometry.forEach((point, idx) => {
        const x = lonToMeters(point.lon);
        const y = latToMeters(point.lat); // Will become Z after rotation

        if (idx === 0) {
          shape.moveTo(x, y);
        } else {
          shape.lineTo(x, y);
        }
      });

      const geometry = new THREE.ShapeGeometry(shape);
      const material = new THREE.MeshBasicMaterial({
        color: 0xc8e6c9, // Light green for clean architectural look
        side: THREE.DoubleSide,
        opacity: 0.6,
        transparent: true,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = avgElevation + 0.2; // Position at terrain + slight offset
      scene.add(mesh);
    });

    // Animation loop
    const animate = () => {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Handle window resize
    const handleResize = () => {
      if (!containerRef.current) return;

      camera.aspect = containerRef.current.clientWidth / containerRef.current.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    };

    window.addEventListener('resize', handleResize);

    // Cleanup
    return () => {
      window.removeEventListener('resize', handleResize);
      if (containerRef.current && renderer.domElement) {
        containerRef.current.removeChild(renderer.domElement);
      }
      renderer.dispose();
      controls.dispose();
    };
  }, [previewData, roadWidth]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
      }}
    >
      {/* Info overlay */}
      <div
        style={{
          position: 'absolute',
          top: '10px',
          left: '10px',
          background: 'rgba(255,255,255,0.9)',
          padding: '10px',
          borderRadius: '4px',
          fontSize: '12px',
          pointerEvents: 'none',
        }}
      >
        <div><strong>Controls:</strong></div>
        <div>• Left drag: Rotate</div>
        <div>• Right drag: Pan</div>
        <div>• Scroll: Zoom</div>
      </div>
    </div>
  );
};