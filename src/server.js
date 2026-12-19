'use strict';
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoose = require('mongoose');
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const adminRoutes = require('./routes/admin.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const defectRoutes = require('./routes/defect.routes');
const supplierRoutes = require('./routes/supplier.routes');
const fmeaRoutes = require('./routes/fmea.routes');
const identityService = require('./modules/identity/identity.service');
const defectPermissionSeed = require('./modules/defects/defect-permissions.seed');
const supplierPermissionSeed = require('./modules/suppliers/supplier-permissions.seed');
const fmeaPermissionSeed = require('./modules/fmea/fmea-permissions.seed');

function loadConfig() {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT_INVALID');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI_REQUIRED');
  if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32)
    throw new Error('JWT_SECRET_MUST_BE_AT_LEAST_32_BYTES');
  const refreshDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
  if (!Number.isInteger(refreshDays) || refreshDays < 1 || refreshDays > 90)
    throw new Error('REFRESH_TOKEN_TTL_DAYS_INVALID');
  return { port, host };
}

const app = express();
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean);
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    const error = new Error('Origin is not allowed by CORS');
    error.status = 403;
    return callback(error);
  }
}));
app.use(express.json({ limit: '32kb', strict: true }));
app.get('/api/v1/health', (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'degraded', service: 'iqdws-backend',
    apiVersion: 'v1', database: ready ? 'ready' : 'unavailable',
    timestamp: new Date().toISOString()
  });
});
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/defects', defectRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/fmea', fmeaRoutes);
app.use('/api/v1', userRoutes);
app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } }));
app.use((error, _req, res, _next) => {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
  const code = status === 500 ? 'INTERNAL_ERROR' : (error.code || 'REQUEST_ERROR');
  res.status(status).json({ error: { code, message: status === 500 ? 'Internal server error' : (error.message || 'Request failed') } });
});

async function start() {
  const config = loadConfig();
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await identityService.ensureBuiltInAccessControl();
  await defectPermissionSeed.ensureDefectPermissions();
  await supplierPermissionSeed.ensureSupplierPermissions();
  await fmeaPermissionSeed.ensureFmeaPermissions();
  const server = app.listen(config.port, config.host, () => console.log(`IQDWS API listening on ${config.host}:${config.port}`));
  const shutdown = async () => {
    server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
start().catch(error => { console.error('IQDWS API startup failed:', error.message); process.exit(1); });
