import React, { useEffect } from 'react';
import { Polyline, Polygon, useMap } from 'react-leaflet';
import { PreviewData } from '../services/api';

interface DXF2DViewerProps {
  previewData: PreviewData;
}

export const DXF2DViewer: React.FC<DXF2DViewerProps> = ({ previewData }) => {
  const map = useMap();

  useEffect(() => {
    // Fit map to bounds
    const bounds = [
      [previewData.bbox.minLat, previewData.bbox.minLon],
      [previewData.bbox.maxLat, previewData.bbox.maxLon],
    ] as [[number, number], [number, number]];
    map.fitBounds(bounds, { padding: [20, 20] });
  }, [previewData, map]);

  return (
    <>
      {/* Render buildings */}
      {previewData.buildings.map((building, idx) => {
        if (!building.geometry || building.geometry.length < 3) return null;

        const positions = building.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polygon
            key={`building-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#e74c3c',
              weight: 1,
              fillColor: '#e74c3c',
              fillOpacity: 0.3,
            }}
          >
            {/* You can add a Popup or Tooltip here with building info */}
          </Polygon>
        );
      })}

      {/* Render main roads */}
      {previewData.roads.main.map((road, idx) => {
        if (!road.geometry || road.geometry.length < 2) return null;

        const positions = road.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polyline
            key={`road-main-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#f39c12',
              weight: 3,
              opacity: 0.8,
            }}
          />
        );
      })}

      {/* Render secondary roads */}
      {previewData.roads.secondary.map((road, idx) => {
        if (!road.geometry || road.geometry.length < 2) return null;

        const positions = road.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polyline
            key={`road-secondary-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#ecf0f1',
              weight: 2,
              opacity: 0.7,
            }}
          />
        );
      })}

      {/* Render paths */}
      {previewData.roads.paths.map((path, idx) => {
        if (!path.geometry || path.geometry.length < 2) return null;

        const positions = path.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polyline
            key={`road-path-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#3498db',
              weight: 1,
              opacity: 0.6,
              dashArray: '5, 5',
            }}
          />
        );
      })}

      {/* Render railways */}
      {previewData.railways.map((railway, idx) => {
        if (!railway.geometry || railway.geometry.length < 2) return null;

        const positions = railway.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polyline
            key={`railway-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#34495e',
              weight: 2,
              opacity: 0.8,
            }}
          />
        );
      })}

      {/* Render parks */}
      {previewData.parks.map((park, idx) => {
        if (!park.geometry || park.geometry.length < 3) return null;

        const positions = park.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polygon
            key={`park-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#27ae60',
              weight: 1,
              fillColor: '#2ecc71',
              fillOpacity: 0.2,
            }}
          />
        );
      })}

      {/* Render water */}
      {previewData.water.map((water, idx) => {
        if (!water.geometry || water.geometry.length < 2) return null;

        const positions = water.geometry.map(p => [p.lat, p.lon] as [number, number]);

        return (
          <Polyline
            key={`water-${idx}`}
            positions={positions}
            pathOptions={{
              color: '#3498db',
              weight: 2,
              opacity: 0.7,
            }}
          />
        );
      })}
    </>
  );
};
