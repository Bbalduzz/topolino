# Topolino Export - OSM to DXF Converter

Web application per esportare dati cartografici da OpenStreetMap in formato DXF, compatibile con AutoCAD, BricsCAD e altri software CAD.

## Caratteristiche

### Funzionalità principali
- **Selezione interattiva area**: Disegna rettangoli o poligoni sulla mappa
- **Ricerca località**: Geocoding integrato per trovare rapidamente luoghi
- **Layer multipli organizzati**:
  - Edifici (footprints) **con altezze calcolate da OSM**
  - Strade (main/secondary/paths)
  - Ferrovie
  - Parchi e aree verdi
  - Corsi d'acqua
  - Curve di livello (opzionale)
  - Punti quotati (opzionale)
  - Punti di interesse (POI)
- **Esportazione DXF** con layer separati e coordinate UTM
- **Altezze edifici intelligenti**: Calcolo automatico da tag OSM (height, building:levels, roof:height)
- **Etichette altezza**: Label automatiche su ogni edificio (H=X.Xm, NL)
- **Modalità 3D** (sperimentale): Export edifici con informazioni volumetriche
- **Validazione area**: Limite 5 km² per bilanciare utilità e performance
- **Rate limiting**: 10 export/ora per IP

### 🏢 Sistema di calcolo altezze edifici

Implementazione completa delle specifiche [OSM Simple 3D Buildings](https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings):

**Tag OSM supportati:**
- `height=*` - Altezza esplicita in metri (priorità massima)
- `building:levels=*` - Numero piani sopra terra (convertiti: 1 piano = 3m)
- `roof:height=*` - Altezza struttura tetto
- `min_height=*` - Altezza base (edifici sopraelevati/pilotis)
- `building:min_level=*` - Piani saltati sotto edificio
- `roof:levels=*` - Livelli nel tetto

**Logica di calcolo:**
1. Se esiste `height` → usa valore diretto
2. Altrimenti: `(building:levels + roof:levels) × 3.0m + min_height`
3. Fallback: 6.0m (2 piani) se nessun dato disponibile

**Output nel DXF:**
- **Layer BUILDINGS**: Footprint 2D standard
- **Layer BUILDINGS_3D**: Modalità 3D con attributi elevazione (se attivata)
- **Layer BUILDING_HEIGHTS**: Etichette testo con formato `H=12.5m (4L) +2.0m`
  - H = altezza totale
  - (NL) = numero livelli
  - +X.Xm = altezza base (solo se min_height > 0)

**Esempio etichette:**
- `H=9.0m (3L)` - Edificio 3 piani, 9 metri
- `H=15.5m (5L)` - Edificio 5 piani, 15.5 metri
- `H=12.0m (3L) +6.0m` - Edificio 3 piani su pilotis alti 6m

### Tecnologie utilizzate

**Frontend:**
- React 18 + TypeScript
- Vite (build tool)
- Leaflet + Leaflet.draw (mappa interattiva)
- Axios (HTTP client)

**Backend:**
- Node.js + Express + TypeScript
- dxf-writer (generazione DXF)
- @turf/turf (manipolazione geometrie GIS)
- proj4 (conversione coordinate WGS84 → UTM)

**Servizi esterni:**
- Overpass API (dati OpenStreetMap)
- Open-Elevation API (dati altimetrici SRTM)

**Infrastructure:**
- Docker + Docker Compose
- Nginx (reverse proxy + static files)

## Architettura

```
┌─────────────────┐
│   Frontend      │  React + Leaflet
│   (Port 80)     │  - Mappa interattiva
│                 │  - UI selezione layer
└────────┬────────┘
         │ HTTP
         │ /api/export-dxf
         ▼
┌─────────────────┐
│   Backend       │  Node.js + Express
│   (Port 3001)   │  - API REST
│                 │  - Rate limiting
└────────┬────────┘
         │
         ├──────────────────┐
         │                  │
         ▼                  ▼
┌──────────────┐   ┌──────────────┐
│ Overpass API │   │ Elevation API│
│ (OSM data)   │   │ (SRTM data)  │
└──────────────┘   └──────────────┘
         │                  │
         └─────────┬────────┘
                   ▼
         ┌──────────────────┐
         │ DXF Generator    │
         │ - Layer mapping  │
         │ - UTM projection │
         │ - Geometry clean │
         └──────────────────┘
                   │
                   ▼
            ┌──────────┐
            │ DXF File │
            └──────────┘
```

## Quick Start

### Prerequisiti
- Node.js 20+
- npm 9+
- Docker + Docker Compose (opzionale, per deployment)

### Installazione e avvio (Development)

#### Backend
```bash
cd backend
npm install
npm run dev
```

Backend disponibile su: http://localhost:3001

#### Frontend
```bash
cd frontend
npm install
npm run dev
```

Frontend disponibile su: http://localhost:3000

### Deployment con Docker

```bash
# Build e avvio di tutti i servizi
docker-compose up -d

# Verifica stato
docker-compose ps

# Visualizza logs
docker-compose logs -f

# Stop
docker-compose down
```

Applicazione disponibile su: http://localhost

## Struttura del progetto

```
topolino-export/
├── backend/
│   ├── src/
│   │   ├── controllers/
│   │   │   └── exportController.ts      # Gestione endpoint export
│   │   ├── services/
│   │   │   ├── overpassService.ts       # Integrazione OSM
│   │   │   ├── elevationService.ts      # Dati altimetrici
│   │   │   ├── dxfGenerator.ts          # Generazione DXF
│   │   │   └── geometryUtils.ts         # Utilità GIS
│   │   ├── middleware/
│   │   │   └── rateLimiter.ts           # Rate limiting
│   │   ├── types/
│   │   │   └── index.ts                 # TypeScript types
│   │   └── server.ts                    # Entry point Express
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Map.tsx                  # Componente mappa Leaflet
│   │   │   └── Sidebar.tsx              # UI controlli
│   │   ├── services/
│   │   │   └── api.ts                   # Client API
│   │   ├── types/
│   │   │   └── index.ts
│   │   ├── App.tsx
│   │   ├── App.css
│   │   └── main.tsx
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── docker-compose.yml
├── Dockerfile.backend
├── Dockerfile.frontend
├── nginx.conf
└── README.md
```

## API Endpoints

### POST /api/export-dxf
Genera ed esporta file DXF.

**Request body:**
```json
{
  "area": {
    "minLat": 45.4642,
    "minLon": 9.1900,
    "maxLat": 45.4742,
    "maxLon": 9.2000
  },
  "layers": {
    "buildings": true,
    "roads": true,
    "railways": true,
    "parks": true,
    "water": true,
    "contours": false,
    "elevationPoints": false,
    "poi": true
  },
  "contourInterval": 5,
  "projection": "32N",
  "buildings3D": false,
  "includeHeightLabels": true
}
```

**Response:**
- Success: Binary DXF file (application/dxf)
- Error 400: Area troppo grande o parametri invalidi
- Error 429: Rate limit superato
- Error 500: Errore server

### GET /health
Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "service": "Topolino Export API",
  "version": "1.0.0",
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

## Layer DXF generati

Il file DXF esportato contiene i seguenti layer:

| Layer Name          | Contenuto                                      | Colore       |
|---------------------|------------------------------------------------|--------------|
| BORDERS             | Perimetro area selezionata                     | Magenta      |
| BUILDINGS           | Edifici footprint 2D (poligoni chiusi)         | Rosso        |
| BUILDINGS_3D        | Edifici con attributi 3D (se modalità 3D on)   | Rosso        |
| BUILDING_HEIGHTS    | Etichette altezze edifici (H=X.Xm NL)          | Grigio chiaro|
| ROADS_MAIN          | Strade principali                              | Giallo       |
| ROADS_SECONDARY     | Strade secondarie/residenziali                 | Bianco       |
| ROADS_PATHS         | Sentieri/piste ciclabili                       | Ciano        |
| RAILWAYS            | Ferrovie                                       | Grigio       |
| PARKS               | Parchi e aree verdi                            | Verde        |
| WATER               | Corsi d'acqua                                  | Blu          |
| CONTOURS            | Curve di livello (con quote)                   | Marrone      |
| ELEVATION_POINTS    | Punti quotati                                  | Arancio      |
| POI                 | Punti di interesse                             | Magenta      |

**Note:**
- Layer `BUILDING_HEIGHTS` contiene solo testo, può essere disabilitato se non necessario
- Layer `BUILDINGS_3D` appare solo se opzione "Modalità 3D" è attivata
- Le etichette includono: altezza totale (H), numero livelli (L), altezza base (+) se presente

## Limitazioni e considerazioni

### Limitazioni correnti
- **Area massima**: 5 km² per export
- **Rate limit**: 10 export/ora per IP
- **Timeout**: 60 secondi per richieste esterne
- **Curve di livello**: Implementazione semplificata (placeholder per MVP)

### Performance
- Aree > 2 km² possono richiedere 30-60 secondi
- Geometrie semplificate automaticamente se > 100-200 punti
- Cache lato server (24h) per aree identiche

### Coordinate
- **Input**: WGS84 (lat/lon)
- **Output DXF**: UTM (metri) - zona auto-determinata dal centro area

## Estensioni future suggerite

### Funzionalità aggiuntive
1. **Autenticazione utenti**
   - Registrazione/login
   - Quote personalizzate per utenti premium
   - Storico export

2. **Job queue con Redis**
   ```typescript
   // backend/src/services/queueService.ts
   import Bull from 'bull';
   const exportQueue = new Bull('dxf-export');

   exportQueue.process(async (job) => {
     const { area, layers } = job.data;
     // Process export
     return dxfFile;
   });
   ```

3. **Supporto formati aggiuntivi**
   - **GeoJSON**: Già utilizzato internamente, facile da esportare
   - **Shapefile**: Usare `shpjs` library
   - **KML**: Per Google Earth
   - **GeoPackage**: Standard OGC moderno

4. **Curve di livello avanzate**
   ```typescript
   // Integra algoritmo contouring completo
   import { contours } from 'd3-contour';
   import { geoPath } from 'd3-geo';

   function generateProperContours(elevationGrid, interval) {
     return contours()
       .size([width, height])
       .thresholds(generateThresholds(interval))
       (elevationGrid);
   }
   ```

5. **Cache con Redis**
   ```typescript
   import Redis from 'ioredis';
   const redis = new Redis();

   async function getCachedExport(areaHash: string) {
     return await redis.get(`export:${areaHash}`);
   }
   ```

6. **Servizio altimetrico locale**
   - Download SRTM tiles localmente
   - Processing con GDAL
   - Riduce dipendenza da API esterne

7. **WebSocket per progress**
   ```typescript
   // Notifica real-time dello stato export
   io.emit('export-progress', {
     stage: 'fetching-osm',
     progress: 30
   });
   ```

8. **Admin dashboard**
   - Monitoraggio export in tempo reale
   - Statistiche utilizzo
   - Gestione rate limits

### Miglioramenti tecnici

1. **Testing**
   ```bash
   # Jest per unit tests
   npm install --save-dev jest @types/jest ts-jest

   # Esempio test
   describe('geometryUtils', () => {
     test('calculates UTM zone correctly', () => {
       expect(getUTMZone(9.19, 45.46)).toBe('32N');
     });
   });
   ```

2. **CI/CD Pipeline**
   ```yaml
   # .github/workflows/deploy.yml
   name: Deploy
   on:
     push:
       branches: [main]
   jobs:
     deploy:
       runs-on: ubuntu-latest
       steps:
         - uses: actions/checkout@v2
         - name: Build and deploy
           run: |
             docker-compose build
             docker-compose up -d
   ```

3. **Monitoring**
   - Sentry per error tracking
   - Prometheus + Grafana per metriche
   - ELK stack per logs

4. **Database per persistenza**
   ```typescript
   // PostgreSQL + PostGIS per storico export
   interface ExportRecord {
     id: string;
     userId: string;
     bbox: Geometry;
     layers: LayerOptions;
     fileUrl: string;
     createdAt: Date;
   }
   ```

## Troubleshooting

### Backend non si avvia
```bash
# Verifica dipendenze
cd backend
rm -rf node_modules package-lock.json
npm install

# Controlla porte
lsof -i :3001
```

### Frontend non carica mappa
```bash
# Verifica console browser (F12)
# Controlla connessione internet (Leaflet tiles)
# Verifica CORS se backend su altro dominio
```

### Export fallisce
- Controlla area non superi 5 km²
- Verifica connessione a Overpass API (può essere lenta)
- Controlla rate limit
- Logs backend: `docker-compose logs backend`

### Errori Overpass API
```
Error: Overpass API request timed out
```
**Soluzione**: L'area è troppo complessa. Riduci dimensioni o disabilita alcuni layer.

## Contribuire

Pull requests benvenute! Per modifiche major, apri prima una issue.

### Development workflow
```bash
# Crea branch feature
git checkout -b feature/nome-feature

# Sviluppa e testa
npm run dev

# Commit con conventional commits
git commit -m "feat: aggiungi supporto GeoJSON export"

# Push e crea PR
git push origin feature/nome-feature
```

## License

MIT License - vedi file LICENSE

## Credits

- **OpenStreetMap contributors** per i dati cartografici
- **Leaflet** per la libreria mappa
- **Overpass API** per query OSM ottimizzate
- **Open-Elevation** per dati SRTM gratuiti

## Contatti

Per domande, bug reports o suggerimenti, apri una issue su GitHub.

---

**Nota**: Questo è un progetto MVP. Le curve di livello sono semplificate. Per uso production, implementa algoritmo contouring completo (marching squares o libreria specializzata).
