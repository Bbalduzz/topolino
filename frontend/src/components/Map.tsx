import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import 'leaflet-draw';
import { BoundingBox, Polygon } from '../types';
import { Input } from './ui/input';
import { Search } from 'lucide-react';

interface MapProps {
  onAreaSelected: (area: BoundingBox | Polygon) => void;
}

export default function Map({ onAreaSelected }: MapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const drawnItemsRef = useRef<L.FeatureGroup | null>(null);
  const [areaSize, setAreaSize] = useState<number | null>(null);

  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    // Initialize map
    const map = L.map(mapRef.current).setView([45.4642, 9.1900], 13); // Milan default

    // Add tile layer 
    // https://tiles-a.basemaps.cartocdn.com/vectortiles/carto.streets/v1/{z}/{x}/{y}.mvt
    // https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png
    var geojsonURL = 'https://tiles.basemaps.cartocdn.com/vector/carto.streets/v1/tiles.json';
    L.tileLayer('https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    // FeatureGroup to store drawn items
    const drawnItems = new L.FeatureGroup();
    map.addLayer(drawnItems);
    drawnItemsRef.current = drawnItems;

    // Drawing control
    const drawControl = new L.Control.Draw({
      position: 'topleft',
      draw: {
        rectangle: {
          shapeOptions: {
            color: '#3388ff',
            weight: 2,
          },
        },
        polygon: {
          shapeOptions: {
            color: '#3388ff',
            weight: 2,
          },
        },
        polyline: false,
        circle: false,
        marker: false,
        circlemarker: false,
      },
      edit: {
        featureGroup: drawnItems,
        remove: true,
      },
    });

    map.addControl(drawControl);

    // Event listeners
    map.on(L.Draw.Event.CREATED, (e: any) => {
      const layer = e.layer;
      drawnItems.clearLayers();
      drawnItems.addLayer(layer);

      const bounds = layer.getBounds();
      let areaData: BoundingBox | Polygon;

      // Check if it's a polygon or rectangle
      if (layer instanceof L.Polygon && !(layer instanceof L.Rectangle)) {
        // It's a polygon - extract actual coordinates
        const latLngs = layer.getLatLngs()[0] as L.LatLng[];
        const coordinates = latLngs.map(latLng => [latLng.lng, latLng.lat]);

        // Close the polygon by adding first point at the end
        coordinates.push(coordinates[0]);

        areaData = {
          type: 'Polygon',
          coordinates: [coordinates],
        };
      } else {
        // It's a rectangle - use bounding box
        areaData = {
          minLat: bounds.getSouth(),
          minLon: bounds.getWest(),
          maxLat: bounds.getNorth(),
          maxLon: bounds.getEast(),
        };
      }

      // Calculate approximate area in km²
      const latDiff = bounds.getNorth() - bounds.getSouth();
      const lonDiff = bounds.getEast() - bounds.getWest();
      const avgLat = (bounds.getSouth() + bounds.getNorth()) / 2;
      const kmPerDegreeLat = 111.32;
      const kmPerDegreeLon = 111.32 * Math.cos((avgLat * Math.PI) / 180);
      const area = (latDiff * kmPerDegreeLat) * (lonDiff * kmPerDegreeLon);

      setAreaSize(area);
      onAreaSelected(areaData);
    });

    map.on(L.Draw.Event.DELETED, () => {
      setAreaSize(null);
      onAreaSelected({
        minLat: 0,
        minLon: 0,
        maxLat: 0,
        maxLon: 0,
      });
    });

    mapInstanceRef.current = map;

    // Geocoder search (simple implementation)
    addSearchControl(map);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [onAreaSelected]);

  return (
    <div style={{ position: 'relative', height: '100%', width: '100%' }}>
      <div ref={mapRef} style={{ height: '100%', width: '100%' }} />
      {areaSize !== null && (
        <div
          style={{
            position: 'absolute',
            bottom: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(255, 255, 255, 0.95)',
            padding: '10px 20px',
            borderRadius: '8px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
            fontWeight: 'bold',
            zIndex: 1000,
            color: areaSize > 25 ? '#d32f2f' : '#2e7d32',
          }}
        >
          Area selezionata: {areaSize.toFixed(2)} km²
          {areaSize > 25 && ' ⚠️ Troppo grande (max 25 km²)'}
        </div>
      )}
    </div>
  );
}

/**
 * Search Bar Component using shadcn/ui
 */
function SearchBar({ onSearch }: { onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && query.trim()) {
      onSearch(query);
    }
  };

  return (
    <div
      className="bg-card rounded-lg shadow-lg p-3"
      style={{ width: '380px' }}
    >
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          type="text"
          placeholder="Search location..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyPress={handleKeyPress}
          className="pl-10"
        />
      </div>
    </div>
  );
}

/**
 * Add search control using React component
 */
function addSearchControl(map: L.Map) {
  const searchContainer = L.DomUtil.create('div', '');

  const handleSearch = async (query: string) => {
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`
      );
      const results = await response.json();

      if (results.length > 0) {
        const result = results[0];
        map.setView([parseFloat(result.lat), parseFloat(result.lon)], 14);
      } else {
        alert('Location not found');
      }
    } catch (error) {
      console.error('Search error:', error);
    }
  };

  // Render React component into the container
  const root = createRoot(searchContainer);
  root.render(<SearchBar onSearch={handleSearch} />);

  L.DomEvent.disableClickPropagation(searchContainer);

  const SearchControl = L.Control.extend({
    onAdd: () => searchContainer,
  });

  new SearchControl({ position: 'topright' }).addTo(map);
}
