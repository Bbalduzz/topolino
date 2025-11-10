import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { exportToDXF, healthCheck } from './controllers/exportController';
import { exportLimiter } from './middleware/rateLimiter';

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({
  exposedHeaders: ['X-Export-Stats', 'X-Export-Filename', 'X-Export-Area', 'X-Export-Preview'],
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Routes
app.get('/health', healthCheck);
app.post('/api/export-dxf', exportLimiter, exportToDXF);

// Error handling
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Server error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: err.message,
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Topolino Export API running on port ${PORT}`);
  console.log(`📍 Health check: http://localhost:${PORT}/health`);
  console.log(`📤 Export endpoint: http://localhost:${PORT}/api/export-dxf`);
});

export default app;
