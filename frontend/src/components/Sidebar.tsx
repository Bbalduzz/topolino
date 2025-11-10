import { useState } from 'react';
import L from 'leaflet';
import * as THREE from 'three';
import { LayerOptions, BoundingBox, Polygon } from '../types';
import { exportToDXF, ExportResult, PreviewData } from '../services/api';
import { ExportResults } from './ExportResults';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Badge } from './ui/badge';
import { Slider } from './ui/slider';
import { Building2, Route, TrainFront, Droplets, TreePine, Mountain, MapPin, Settings } from 'lucide-react';
import { exportToSTL, exportToOBJ } from '../utils/3dExporters';

// Helper function to build Three.js scene from preview data
function buildSceneFromPreviewData(previewData: PreviewData, roadWidth: number = 4): THREE.Scene {
  const scene = new THREE.Scene();

  const centerLat = (previewData.bbox.minLat + previewData.bbox.maxLat) / 2;
  const centerLon = (previewData.bbox.minLon + previewData.bbox.maxLon) / 2;

  const latToMeters = (lat: number) => (lat - centerLat) * 111320;
  const lonToMeters = (lon: number) => (lon - centerLon) * 111320 * Math.cos(centerLat * Math.PI / 180);

  // Add buildings
  previewData.buildings.forEach((building) => {
    if (!building.geometry || building.geometry.length < 3) return;

    const height = building.heightInfo?.totalHeight || 10;
    const minHeight = building.heightInfo?.minHeight || 0;

    const shape = new THREE.Shape();
    building.geometry.forEach((point, idx) => {
      const x = lonToMeters(point.lon);
      const y = latToMeters(point.lat);

      if (idx === 0) {
        shape.moveTo(x, y);
      } else {
        shape.lineTo(x, y);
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
    mesh.position.y = minHeight;

    scene.add(mesh);
  });

  // Add parks as extruded shapes
  previewData.parks.forEach((park) => {
    if (!park.geometry || park.geometry.length < 3) return;

    const shape = new THREE.Shape();
    park.geometry.forEach((point, idx) => {
      const x = lonToMeters(point.lon);
      const y = latToMeters(point.lat);

      if (idx === 0) {
        shape.moveTo(x, y);
      } else {
        shape.lineTo(x, y);
      }
    });

    const extrudeSettings = {
      depth: 1,
      bevelEnabled: false,
    };

    const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    const material = new THREE.MeshStandardMaterial({ color: 0x90ee90 });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0;

    scene.add(mesh);
  });

  // Add roads as tubes
  const roadMaterial = new THREE.MeshStandardMaterial({ color: 0x888888 });
  [...previewData.roads.main, ...previewData.roads.secondary, ...previewData.roads.paths].forEach((road) => {
    if (!road.geometry || road.geometry.length < 2) return;

    const points = road.geometry.map(p => {
      const x = lonToMeters(p.lon);
      const z = -latToMeters(p.lat);
      return new THREE.Vector3(x, 0.5, z);
    });

    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeometry = new THREE.TubeGeometry(
      curve,
      Math.max(points.length * 2, 20),
      roadWidth / 2,
      8,
      false
    );
    const mesh = new THREE.Mesh(tubeGeometry, roadMaterial);
    scene.add(mesh);
  });

  return scene;
}

interface SidebarProps {
  selectedArea: BoundingBox | Polygon | null;
}

export default function Sidebar({ selectedArea }: SidebarProps) {
  const [layers, setLayers] = useState<LayerOptions>({
    buildings: true,
    roads: true,
    railways: true,
    parks: true,
    water: true,
    contours: false,
    elevationPoints: false,
    poi: true,
  });

  const [contourInterval, setContourInterval] = useState<number>(5);
  const [buildings3D, setBuildings3D] = useState<boolean>(false);
  const [includeHeightLabels, setIncludeHeightLabels] = useState<boolean>(true);
  const [roadWidth, setRoadWidth] = useState<number>(4);
  const [selectedFormats2D, setSelectedFormats2D] = useState<{ dxf: boolean; svg: boolean; pdf: boolean }>({
    dxf: true,
    svg: false,
    pdf: false,
  });
  const [selectedFormats3D, setSelectedFormats3D] = useState<{ dxf: boolean; ifc: boolean; obj: boolean; stl: boolean }>({
    dxf: true,
    ifc: false,
    obj: false,
    stl: false,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportResults, setExportResults] = useState<ExportResult[]>([]);

  const handleLayerToggle = (layer: keyof LayerOptions) => {
    setLayers(prev => ({ ...prev, [layer]: !prev[layer] }));
  };

  const isValidArea = (area: BoundingBox | Polygon | null): boolean => {
    if (!area) return false;
    if ('type' in area && area.type === 'Polygon') {
      return area.coordinates && area.coordinates.length > 0;
    }
    return area.minLat !== 0 || area.minLon !== 0 || area.maxLat !== 0 || area.maxLon !== 0;
  };

  const handleExport = async () => {
    if (!isValidArea(selectedArea)) {
      alert('Select an area on the map first!');
      return;
    }

    const hasSelectedLayers = Object.values(layers).some(v => v);
    if (!hasSelectedLayers) {
      alert('Select at least one layer to export!');
      return;
    }

    // Get selected formats - combine 2D and 3D formats
    const selected2DFormats = Object.keys(selectedFormats2D).filter(
      key => selectedFormats2D[key as keyof typeof selectedFormats2D]
    ) as Array<'dxf' | 'svg' | 'pdf'>;

    const selected3DFormats = buildings3D ? Object.keys(selectedFormats3D).filter(
      key => selectedFormats3D[key as keyof typeof selectedFormats3D]
    ) as Array<'dxf' | 'obj' | 'stl' | 'ifc'> : [];

    // Combine both, removing duplicates (e.g., if DXF is selected in both)
    const allSelectedFormats = [...new Set([...selected2DFormats, ...selected3DFormats])];

    console.log('Selected 2D formats:', selected2DFormats);
    console.log('Selected 3D formats:', selected3DFormats);
    console.log('Combined formats:', allSelectedFormats);

    if (allSelectedFormats.length === 0) {
      alert('Select at least one export format!');
      return;
    }

    setIsExporting(true);
    setExportStatus(`Processing ${allSelectedFormats.length} format(s)...`);
    setExportResults([]);

    try {
      const results: ExportResult[] = [];

      // Separate backend and client-side formats
      const backendFormats = allSelectedFormats.filter(f => f === 'dxf' || f === 'svg' || f === 'pdf');
      const clientFormats = allSelectedFormats.filter(f => f === 'obj' || f === 'stl');

      // First, export backend formats
      for (const format of backendFormats) {
        setExportStatus(`Exporting ${format.toUpperCase()}...`);

        const result = await exportToDXF({
          area: selectedArea,
          layers,
          format: format as any,
          contourInterval,
          buildings3D,
          includeHeightLabels,
        });

        results.push(result);
      }

      // If client-side formats requested, we need previewData
      if (clientFormats.length > 0) {
        // If no backend format was exported yet, export DXF to get previewData
        let previewData = results[0]?.previewData;

        if (!previewData) {
          setExportStatus('Fetching 3D data...');
          const dxfResult = await exportToDXF({
            area: selectedArea,
            layers,
            format: 'dxf',
            contourInterval,
            buildings3D,
            includeHeightLabels,
          });
          previewData = dxfResult.previewData;
        }

        if (previewData) {
          // Generate OBJ
          if (clientFormats.includes('obj')) {
            setExportStatus('Generating OBJ...');
            const scene = buildSceneFromPreviewData(previewData, roadWidth);
            const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js');
            const exporter = new OBJExporter();
            const objContent = exporter.parse(scene);
            const objBlob = new Blob([objContent], { type: 'text/plain' });
            const timestamp = Date.now();

            results.push({
              blob: objBlob,
              filename: `export_${timestamp}.obj`,
              stats: results[0].stats,
              previewData,
            });
          }

          // Generate STL
          if (clientFormats.includes('stl')) {
            setExportStatus('Generating STL...');
            const scene = buildSceneFromPreviewData(previewData, roadWidth);
            const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js');
            const exporter = new STLExporter();
            const stlContent = exporter.parse(scene, { binary: true });
            const stlBlob = new Blob([stlContent], { type: 'application/octet-stream' });
            const timestamp = Date.now();

            results.push({
              blob: stlBlob,
              filename: `export_${timestamp}.stl`,
              stats: results[0].stats,
              previewData,
            });
          }
        }
      }

      setExportResults(results);
      setExportStatus(`✓ Exported ${results.length} format(s)!`);
    } catch (error: any) {
      console.error('Export error:', error);
      const message = error.response?.data?.message || error.message || 'Export error';
      setExportStatus(`✗ Error: ${message}`);
      setTimeout(() => setExportStatus(null), 5000);
    } finally {
      setIsExporting(false);
    }
  };

  const handleBackFromResults = () => {
    setExportResults([]);
    setExportStatus(null);
  };

  // Show export results if available (use first result for preview, pass all for download)
  if (exportResults.length > 0 && selectedArea) {
    let bounds: L.LatLngBounds;

    if ('type' in selectedArea && selectedArea.type === 'Polygon') {
      const coords = selectedArea.coordinates[0];
      const latLngs = coords.map(c => L.latLng(c[1], c[0]));
      bounds = L.latLngBounds(latLngs);
    } else {
      bounds = L.latLngBounds(
        [selectedArea.minLat, selectedArea.minLon],
        [selectedArea.maxLat, selectedArea.maxLon]
      );
    }

    // Use first result for preview, but pass all results for download
    const firstResult = exportResults[0];

    return (
      <ExportResults
        area={firstResult.stats.area}
        bounds={bounds}
        stats={firstResult.stats}
        dxfBlob={firstResult.blob}
        fileName={firstResult.filename}
        previewData={firstResult.previewData}
        exportResults={exportResults}
        roadWidth={roadWidth}
        onBack={handleBackFromResults}
      />
    );
  }

  return (
    <Card
      className="flex flex-col overflow-hidden shadow-lg"
      style={{
        position: 'absolute',
        top: '80px',
        right: '10px',
        width: '380px',
        maxHeight: 'calc(100vh - 100px)',
        zIndex: 1000,
      }}
    >
      <div className="overflow-y-auto flex-1">
        {/* 2D Vectorial Map Section */}
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg flex items-center gap-2">
              <Checkbox checked disabled />
              2D Vectorial Map
            </CardTitle>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Export Format Buttons */}
          <div className="flex gap-2">
            <Button
              variant={selectedFormats2D.dxf ? 'default' : 'outline'}
              className="flex-1"
              size="sm"
              onClick={() => setSelectedFormats2D(prev => ({ ...prev, dxf: !prev.dxf }))}
            >
              DXF
            </Button>
            <Button
              variant={selectedFormats2D.svg ? 'default' : 'outline'}
              className="flex-1"
              size="sm"
              onClick={() => setSelectedFormats2D(prev => ({ ...prev, svg: !prev.svg }))}
            >
              SVG
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              size="sm"
              disabled
            >
              PDF
            </Button>
          </div>

          {/* Layer Checkboxes */}
          <div className="space-y-3">
            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('buildings')}>
              <Checkbox checked={layers.buildings} onCheckedChange={() => handleLayerToggle('buildings')} />
              <Building2 className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Buildings</span>
            </div>

            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('roads')}>
              <Checkbox checked={layers.roads} onCheckedChange={() => handleLayerToggle('roads')} />
              <Route className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Roads</span>
            </div>

            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('railways')}>
              <Checkbox checked={layers.railways} onCheckedChange={() => handleLayerToggle('railways')} />
              <TrainFront className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Railways</span>
            </div>

            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('water')}>
              <Checkbox checked={layers.water} onCheckedChange={() => handleLayerToggle('water')} />
              <Droplets className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Waterways</span>
            </div>

            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('parks')}>
              <Checkbox checked={layers.parks} onCheckedChange={() => handleLayerToggle('parks')} />
              <TreePine className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Trees and Green spaces</span>
            </div>

            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('contours')}>
              <Checkbox checked={layers.contours} onCheckedChange={() => handleLayerToggle('contours')} />
              <Mountain className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Contour Lines</span>
              {layers.contours && (
                <Badge variant="secondary" className="ml-auto">
                  {contourInterval} m
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-3 cursor-pointer" onClick={() => handleLayerToggle('poi')}>
              <Checkbox checked={layers.poi} onCheckedChange={() => handleLayerToggle('poi')} />
              <MapPin className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm">Points of Interest</span>
            </div>
          </div>
        </CardContent>

        {/* 3D Modeling Section */}
        <div className="border-t">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Checkbox checked={buildings3D} onCheckedChange={() => setBuildings3D(!buildings3D)} />
                <CardTitle className="text-lg">3D Modeling</CardTitle>
              </div>
              {/* <Badge>PRO</Badge>*/}
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Export Format Buttons for 3D */}
            <div className="flex gap-2 flex-wrap">
              <Button
                variant={selectedFormats3D.dxf && buildings3D ? 'default' : 'outline'}
                className="flex-1 min-w-[70px]"
                size="sm"
                onClick={() => setSelectedFormats3D(prev => ({ ...prev, dxf: !prev.dxf }))}
                disabled={!buildings3D}
              >
                DXF
              </Button>
              <Button
                variant={selectedFormats3D.obj && buildings3D ? 'default' : 'outline'}
                className="flex-1 min-w-[70px]"
                size="sm"
                onClick={() => setSelectedFormats3D(prev => ({ ...prev, obj: !prev.obj }))}
                disabled={!buildings3D}
              >
                OBJ
              </Button>
              <Button
                variant={selectedFormats3D.stl && buildings3D ? 'default' : 'outline'}
                className="flex-1 min-w-[70px]"
                size="sm"
                onClick={() => setSelectedFormats3D(prev => ({ ...prev, stl: !prev.stl }))}
                disabled={!buildings3D}
              >
                STL
              </Button>
              <Button
                variant="outline"
                className="flex-1 min-w-[70px]"
                size="sm"
                disabled
              >
                IFC
              </Button>
            </div>

            {/* 3D Layer Checkboxes */}
            <div className={`space-y-3 ${!buildings3D ? 'opacity-50' : ''}`}>
              <div className="flex items-center gap-3">
                <Checkbox checked={layers.buildings && buildings3D} disabled={!buildings3D} />
                <Building2 className="w-5 h-5 text-muted-foreground" />
                <span className="text-sm">Buildings</span>
              </div>

              <div className="flex items-center gap-3">
                <Checkbox checked={layers.roads && buildings3D} disabled={!buildings3D} />
                <Route className="w-5 h-5 text-muted-foreground" />
                <span className="text-sm">Roads</span>
              </div>

              <div className="flex items-center gap-3">
                <Checkbox checked={layers.railways && buildings3D} disabled={!buildings3D} />
                <TrainFront className="w-5 h-5 text-muted-foreground" />
                <span className="text-sm">Railways</span>
              </div>

              <div className="flex items-center gap-3">
                <Checkbox checked={layers.water && buildings3D} disabled={!buildings3D} />
                <Droplets className="w-5 h-5 text-muted-foreground" />
                <span className="text-sm">Waterways</span>
              </div>

              <div className="flex items-center gap-3">
                <Checkbox checked={layers.parks && buildings3D} disabled={!buildings3D} />
                <TreePine className="w-5 h-5 text-muted-foreground" />
                <span className="text-sm">Trees and Green spaces</span>
              </div>
            </div>
          </CardContent>
        </div>

        {/* Tweaks Section */}
        <div className="border-t">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <Settings className="w-5 h-5" />
              <CardTitle className="text-lg">Tweaks</CardTitle>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Road Width Control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Route className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm">Road Width</span>
                </div>
                <Badge variant="secondary">{roadWidth} m</Badge>
              </div>
              <Slider
                min={1}
                max={20}
                step={0.5}
                value={roadWidth}
                onValueChange={setRoadWidth}
              />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>1m</span>
                <span>20m</span>
              </div>
            </div>
          </CardContent>
        </div>
      </div>

      {/* Footer with Total and Preview Button */}
      <div className="border-t p-4 mt-auto bg-muted/30">
        <div className="flex items-center justify-between">
          {/*<span className="text-sm font-semibold text-muted-foreground">Total</span>*/}
          {/*<Badge variant="default" className="text-base">FREE</Badge>*/}
        </div>

        <Button
          onClick={handleExport}
          disabled={isExporting || !isValidArea(selectedArea)}
          className="w-full"
          size="lg"
        >
          {isExporting ? 'Processing...' : 'Preview'}
        </Button>

        {exportStatus && (
          <div
            className={`mt-3 p-3 rounded-md text-sm text-center ${
              exportStatus.startsWith('✓')
                ? 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400'
                : 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400'
            }`}
          >
            {exportStatus}
          </div>
        )}
      </div>
    </Card>
  );
}
