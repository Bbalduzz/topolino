import React, { useState } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Rectangle } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { ExportStats, PreviewData } from '../services/api';
import { DXF2DViewer } from './DXF2DViewer';
import { DXF3DViewer } from './DXF3DViewer';
import { exportToSTL, exportToOBJ, generateSTLBlob, generateOBJBlob } from '../utils/3dExporters';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs';
import { Badge } from './ui/badge';
import {
  ArrowLeft,
  Download,
  Building2,
  Route,
  TrainFront,
  Droplets,
  TreePine,
  MapPin,
  FileArchive,
  Ruler
} from 'lucide-react';
import JSZip from 'jszip';

interface ExportResultsProps {
  area: number; // km²
  bounds: L.LatLngBounds;
  stats: ExportStats;
  dxfBlob: Blob;
  fileName: string;
  previewData?: PreviewData;
  exportResults?: ExportResult[];
  roadWidth?: number;
  onBack: () => void;
}

export const ExportResults: React.FC<ExportResultsProps> = ({
  area,
  bounds,
  stats,
  dxfBlob,
  fileName,
  previewData,
  exportResults,
  roadWidth = 4,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<'2d' | '3d'>('2d');

  const handleDownload = () => {
    const url = URL.createObjectURL(dxfBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSTL = () => {
    if (!previewData) return;
    exportToSTL(previewData, fileName, roadWidth);
  };

  const handleDownloadOBJ = () => {
    if (!previewData) return;
    exportToOBJ(previewData, fileName, roadWidth);
  };

  const handleDownloadAll = async () => {
    const zip = new JSZip();

    // If exportResults is provided, add all those files
    if (exportResults && exportResults.length > 0) {
      exportResults.forEach(result => {
        zip.file(result.filename, result.blob);
      });

      // Also add STL and OBJ if previewData exists
      if (previewData) {
        const stlBlob = generateSTLBlob(previewData, roadWidth);
        zip.file(fileName.replace(/\.[^.]+$/, '.stl'), stlBlob);

        const objBlob = generateOBJBlob(previewData, roadWidth);
        zip.file(fileName.replace(/\.[^.]+$/, '.obj'), objBlob);
      }
    } else {
      // Fallback: add main file
      zip.file(fileName, dxfBlob);

      // Add STL and OBJ files if previewData exists
      if (previewData) {
        const stlBlob = generateSTLBlob(previewData, roadWidth);
        zip.file(fileName.replace(/\.[^.]+$/, '.stl'), stlBlob);

        const objBlob = generateOBJBlob(previewData, roadWidth);
        zip.file(fileName.replace(/\.[^.]+$/, '.obj'), objBlob);
      }
    }

    // Generate and download ZIP
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(zipBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName.replace(/\.[^.]+$/, '_archive.zip');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const fileSizeMB = (dxfBlob.size / 1024 / 1024).toFixed(2);

  const center = bounds.getCenter();
  const north = bounds.getNorth();
  const south = bounds.getSouth();
  const east = bounds.getEast();
  const west = bounds.getWest();

  const layers = [
    { icon: Building2, name: 'Buildings', count: stats.buildings },
    { icon: Route, name: 'Roads', count: stats.roads },
    { icon: TrainFront, name: 'Railways', count: stats.railways },
    { icon: Droplets, name: 'Waterways', count: stats.waterways },
    { icon: TreePine, name: 'Parks', count: stats.parks },
    { icon: MapPin, name: 'POI', count: stats.poi },
  ].filter(layer => layer.count > 0);

  return (
    <div className="fixed inset-0 bg-background z-[2000] flex flex-col">
      {/* Header */}
      <div className="border-b bg-card">
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={onBack}
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold">MY EXPORT</h1>
              <p className="text-sm text-muted-foreground">
                {center.lat.toFixed(4)}, {center.lng.toFixed(4)}
              </p>
            </div>
          </div>
          <Badge variant="secondary" className="gap-2">
            <Ruler className="h-4 w-4" />
            {area.toFixed(2)} km²
          </Badge>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Left Panel - Map and Stats */}
        <div className="flex-1 p-6 overflow-auto">
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as '2d' | '3d')}>
            <TabsList className="mb-4">
              <TabsTrigger value="2d">2D Map</TabsTrigger>
              <TabsTrigger value="3d">3D Modeling</TabsTrigger>
            </TabsList>

            <TabsContent value="2d" className="mt-0">
              <Card>
                <CardHeader>
                  <CardTitle>Export Summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                  {/* Stats Table */}
                  <div className="rounded-lg border">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b bg-muted/50">
                          <th className="text-left p-3 text-sm font-medium text-muted-foreground">Layers</th>
                          <th className="text-left p-3 text-sm font-medium text-muted-foreground">Dataset</th>
                          <th className="text-left p-3 text-sm font-medium text-muted-foreground">Year</th>
                        </tr>
                      </thead>
                      <tbody>
                        {layers.map(({ icon: Icon, name, count }, index) => (
                          <tr key={name} className={index !== layers.length - 1 ? 'border-b' : ''}>
                            <td className="p-3">
                              <div className="flex items-center gap-2">
                                <Icon className="h-4 w-4 text-muted-foreground" />
                                <span>{name}</span>
                                <Badge variant="secondary" className="ml-2">{count}</Badge>
                              </div>
                            </td>
                            <td className="p-3 text-muted-foreground">OSM {name}</td>
                            <td className="p-3 text-muted-foreground">2025</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Preview Map */}
                  <div className="h-96 rounded-lg overflow-hidden border">
                    {previewData ? (
                      <MapContainer
                        center={[center.lat, center.lng]}
                        zoom={15}
                        style={{ height: '100%', width: '100%' }}
                        zoomControl={true}
                      >
                        <TileLayer
                          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                          url="https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png"
                        />
                        <DXF2DViewer previewData={previewData} />
                      </MapContainer>
                    ) : (
                      <MapContainer
                        center={[center.lat, center.lng]}
                        zoom={15}
                        style={{ height: '100%', width: '100%' }}
                        zoomControl={true}
                      >
                        <TileLayer
                          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                          url="https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png"
                        />
                        <Rectangle
                          bounds={[[south, west], [north, east]]}
                          pathOptions={{
                            color: '#4285f4',
                            weight: 2,
                            fillOpacity: 0.1,
                          }}
                        />
                      </MapContainer>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="3d" className="mt-0">
              <Card>
                <CardContent className="p-6">
                  {previewData ? (
                    <div className="h-[600px]">
                      <DXF3DViewer previewData={previewData} roadWidth={roadWidth} />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-96 text-center">
                      <div className="text-6xl mb-4">🏗️</div>
                      <h3 className="text-lg font-semibold mb-2">3D Modeling View</h3>
                      <p className="text-sm text-muted-foreground max-w-md">
                        Unable to display the DXF. Open the DXF file in AutoCAD or BricsCAD to view the 3D model
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Right Panel - Download */}
        <div className="w-96 border-l bg-card p-6 flex flex-col">
          <h2 className="text-lg font-bold mb-6">DOWNLOAD</h2>

          <div className="flex-1 flex flex-col">
            <Card className="mb-4">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <FileArchive className="h-5 w-5" />
                  <CardTitle className="text-base">My Archive</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {/* Show all exported files if exportResults is provided, otherwise show default */}
                {exportResults && exportResults.length > 0 ? (
                  exportResults.map((result, index) => {
                    const resultFileSizeMB = (result.blob.size / 1024 / 1024).toFixed(2);
                    const fileExtension = result.filename.split('.').pop()?.toUpperCase() || 'FILE';

                    return (
                      <button
                        key={index}
                        onClick={() => {
                          const url = URL.createObjectURL(result.blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = result.filename;
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                          URL.revokeObjectURL(url);
                        }}
                        className="w-full flex items-center justify-between p-3 bg-muted rounded-md hover:bg-muted/80 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <Download className="h-4 w-4 text-muted-foreground" />
                          <div className="text-left">
                            <div className="text-sm font-medium">{result.filename}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">{fileExtension} File</div>
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          ~{resultFileSizeMB} MB
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <>
                    {/* Fallback to single file display */}
                    <button
                      onClick={handleDownload}
                      className="w-full flex items-center justify-between p-3 bg-muted rounded-md hover:bg-muted/80 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Download className="h-4 w-4 text-muted-foreground" />
                        <div className="text-left">
                          <div className="text-sm font-medium">{fileName}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">File</div>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        ~{fileSizeMB} MB
                      </div>
                    </button>

                    {/* STL File */}
                    {previewData && (
                      <button
                        onClick={handleDownloadSTL}
                        className="w-full flex items-center justify-between p-3 bg-muted rounded-md hover:bg-muted/80 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <Download className="h-4 w-4 text-muted-foreground" />
                          <div className="text-left">
                            <div className="text-sm font-medium">{fileName.replace('.dxf', '.stl')}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">STL File (3D)</div>
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          ~{fileSizeMB} MB
                        </div>
                      </button>
                    )}

                    {/* OBJ File */}
                    {previewData && (
                      <button
                        onClick={handleDownloadOBJ}
                        className="w-full flex items-center justify-between p-3 bg-muted rounded-md hover:bg-muted/80 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <Download className="h-4 w-4 text-muted-foreground" />
                          <div className="text-left">
                            <div className="text-sm font-medium">{fileName.replace('.dxf', '.obj')}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">OBJ File (3D)</div>
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          ~{fileSizeMB} MB
                        </div>
                      </button>
                    )}
                  </>
                )}

                {/* Download All Button - show when multiple files are available */}
                {(exportResults && exportResults.length > 1) || (exportResults && exportResults.length === 1 && previewData) ? (
                  <Button
                    onClick={handleDownloadAll}
                    className="w-full mt-4"
                    variant="default"
                  >
                    <FileArchive className="h-4 w-4 mr-2" />
                    Download All
                  </Button>
                ) : null}
              </CardContent>
            </Card>

            <div className="mt-auto">
              <p className="text-xs text-center text-muted-foreground">
                Your export includes all selected layers with proper georeferencing
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
