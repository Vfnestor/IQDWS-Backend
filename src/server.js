'use strict';
require('dotenv').config();
const express = require('express'), helmet = require('helmet'), cors = require('cors'), mongoose = require('mongoose');
const authRoutes = require('./routes/auth.routes'), userRoutes = require('./routes/user.routes'),
  adminRoutes = require('./routes/admin.routes'), dashboardRoutes = require('./routes/dashboard.routes'),
  defectRoutes = require('./routes/defect.routes'), supplierRoutes = require('./routes/supplier.routes'),
  fmeaRoutes = require('./routes/fmea.routes'), apqpRoutes = require('./routes/apqp.routes'),
  warrantyRoutes = require('./routes/warranty.routes'), workforceRoutes = require('./routes/workforce.routes'),
  ciRoutes = require('./routes/continuous-improvement.routes'),
  syncRoutes = require('./routes/sync.routes'), SyncOperation = require('./modules/sync/sync-operation.model');
const identityService = require('./modules/identity/identity.service'),
  defectPermissionSeed = require('./modules/defects/defect-permissions.seed'),
  supplierPermissionSeed = require('./modules/suppliers/supplier-permissions.seed'),
  fmeaPermissionSeed = require('./modules/fmea/fmea-permissions.seed'),
  apqpPermissionSeed = require('./modules/apqp/apqp-permissions.seed'),
  warrantyPermissionSeed = require('./modules/warranty/warranty-permissions.seed'),
  workforcePermissionSeed = require('./modules/workforce/workforce-permissions.seed'),
  ciPermissionSeed = require('./modules/continuous-improvement/ci-permissions.seed');
function loadConfig() {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT_INVALID');
  if (!process.env.MONGODB_URI) throw Error('MONGODB_URI_REQUIRED');
  if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32) throw Error('JWT_SECRET_MUST_BE_AT_LEAST_32_BYTES');
  const refreshDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
  if (!Number.isInteger(refreshDays) || refreshDays < 1 || refreshDays > 90) throw Error('REFRESH_TOKEN_TTL_DAYS_INVALID');
  return { port, host };
}
const app = express(), allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean);
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use(helmet());
app.use(cors({ origin(origin, cb) {
  if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
  const error = Error('Origin is not allowed by CORS'); error.status = 403; return cb(error);
} }));
app.use(express.json({ limit: '32kb', strict: true }));
app.get('/api/v1/health', (_q, res) => {
  const ready = mongoose.connection.readyState === 1;
  return res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'degraded', service: 'iqdws-backend',
    apiVersion: 'v1', database: ready ? 'ready' : 'unavailable', timestamp: new Date().toISOString() });
});
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/defects', defectRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/fmea', fmeaRoutes);
app.use('/api/v1/apqp', apqpRoutes);
app.use('/api/v1/warranty', warrantyRoutes);
app.use('/api/v1/workforce', workforceRoutes);
app.use('/api/v1/continuous-improvement', ciRoutes);
app.use('/api/v1/sync', syncRoutes);
app.use('/api/v1', userRoutes);
app.use((_q, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } }));
app.use((error, _q, res, _next) => {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
  // Server-side failures keep their status, but their internal message is never exposed.
  const code = status === 500 ? 'INTERNAL_ERROR' : (error.code || 'REQUEST_ERROR');
  const message = status === 500 ? 'Internal server error' : status > 500 ? 'Service unavailable' : (error.message || 'Request failed');
  res.status(status).json({ error: { code, message } });
});
async function start() {
  const config = loadConfig();
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  // The unique index is the concurrency guarantee; it must exist before serving.
  await SyncOperation.init();
  await identityService.ensureBuiltInAccessControl();
  await defectPermissionSeed.ensureDefectPermissions();
  await supplierPermissionSeed.ensureSupplierPermissions();
  await fmeaPermissionSeed.ensureFmeaPermissions();
  await apqpPermissionSeed.ensureApqpPermissions();
  await warrantyPermissionSeed.ensureWarrantyPermissions();
  await workforcePermissionSeed.ensureWorkforcePermissions();
  await ciPermissionSeed.ensureContinuousImprovementPermissions();
  const server = app.listen(config.port, config.host, () => console.log(`IQDWS API listening on ${config.host}:${config.port}`));
  const shutdown = async () => server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
start().catch(error => { console.error('IQDWS API startup failed:', error.message); process.exit(1); });
