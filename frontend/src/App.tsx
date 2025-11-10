import { useState } from 'react';
import Map from './components/Map';
import Sidebar from './components/Sidebar';
import { BoundingBox, Polygon } from './types';
import './App.css';

function App() {
  const [selectedArea, setSelectedArea] = useState<BoundingBox | Polygon | null>(null);

  return (
    <div className="app">
      <Map onAreaSelected={setSelectedArea} />
      <Sidebar selectedArea={selectedArea} />
    </div>
  );
}

export default App;
