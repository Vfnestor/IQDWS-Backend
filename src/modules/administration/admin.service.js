'use strict';

const mongoose = require('mongoose');
const SystemSetting = require('./system-setting.model');
const AdminAudit = require('./admin-audit.model');
const ThemeConfig = require('./theme-config.model');

const DEFAULTS = Object.freeze({
  maintenanceBanner: '',
  supportEmail: ''
});

function fail(code, status) {
  return Object.assign(new Error(code), { code, status });
}

function normalizeSetting(key, value) {
  if (key === 'maintenanceBanner') {
    if (typeof value !== 'string' || value.length > 240) throw fail('SETTING_VALUE_INVALID', 400);
    return value.trim();
  }
  if (key === 'supportEmail') {
    if (typeof value !== 'string' || value.length > 254) throw fail('SETTING_VALUE_INVALID', 400);
    const normalized = value.trim().toLowerCase();
    if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw fail('SETTING_VALUE_INVALID', 400);
    return normalized;
  }
  throw fail('SETTING_KEY_NOT_ALLOWED', 400);
}

async function getConfiguration() {
  const [settings, theme] = await Promise.all([
    SystemSetting.find({ key: { $in: Object.keys(DEFAULTS) } }).lean(),
    ThemeConfig.findOne({ scope: 'global' }).lean()
  ]);
  const values = { ...DEFAULTS };
  for (const item of settings) values[item.key] = item.value;
  return {
    settings: Object.entries(values).map(([key, value]) => {
      const row = settings.find(item => item.key === key);
      return { key, value, version: row?.version || 0 };
    }),
    theme: theme ? {
      brandName: theme.brandName,
      primaryColor: theme.primaryColor,
      accentColor: theme.accentColor
    } : { brandName: 'IQDWS', primaryColor: '#174A78', accentColor: '#0F766E' }
  };
}

async function updateSetting({ key, value, expectedVersion, actor, request }) {
  const normalized = normalizeSetting(key, value);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) throw fail('SETTING_VERSION_REQUIRED', 400);

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const current = await SystemSetting.findOne({ key }).session(session);
      const currentVersion = current?.version || 0;
      if (currentVersion !== expectedVersion) throw fail('SETTING_VERSION_CONFLICT', 409);
      const before = current ? current.value : DEFAULTS[key];
      if (current) {
        current.value = normalized;
        current.version += 1;
        current.updatedBy = actor._id;
        await current.save({ session });
        result = { key, value: current.value, version: current.version };
      } else {
        const [created] = await SystemSetting.create([{
          key, value: normalized, version: 1, updatedBy: actor._id
        }], { session });
        result = { key, value: created.value, version: created.version };
      }
      await AdminAudit.create([{
        actorId: actor._id,
        action: 'system_setting.updated',
        resource: 'system_setting',
        resourceId: key,
        before: { value: before, version: currentVersion },
        after: result,
        requestId: request.id || null,
        ipAddress: request.ip || ''
      }], { session });
    });
  } finally {
    await session.endSession();
  }
  return result;
}

async function updateTheme({ input, actor, request }) {
  const brandName = typeof input.brandName === 'string' ? input.brandName.trim() : '';
  const primaryColor = input.primaryColor;
  const accentColor = input.accentColor;
  if (!brandName || brandName.length > 80 ||
      !/^#[0-9A-Fa-f]{6}$/.test(primaryColor || '') ||
      !/^#[0-9A-Fa-f]{6}$/.test(accentColor || '')) throw fail('THEME_VALUE_INVALID', 400);

  const session = await mongoose.startSession();
  let theme;
  try {
    await session.withTransaction(async () => {
      const current = await ThemeConfig.findOne({ scope: 'global' }).session(session);
      const before = current ? {
        brandName: current.brandName, primaryColor: current.primaryColor, accentColor: current.accentColor
      } : null;
      if (current) {
        current.brandName = brandName;
        current.primaryColor = primaryColor;
        current.accentColor = accentColor;
        current.updatedBy = actor._id;
        await current.save({ session });
        theme = current;
      } else {
        [theme] = await ThemeConfig.create([{
          scope: 'global', brandName, primaryColor, accentColor, updatedBy: actor._id
        }], { session });
      }
      await AdminAudit.create([{
        actorId: actor._id, action: 'theme.updated', resource: 'theme', resourceId: 'global',
        before, after: { brandName, primaryColor, accentColor },
        requestId: request.id || null, ipAddress: request.ip || ''
      }], { session });
    });
  } finally {
    await session.endSession();
  }
  return { brandName: theme.brandName, primaryColor: theme.primaryColor, accentColor: theme.accentColor };
}

async function listAudit({ limit = 50, before }) {
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  const query = {};
  if (before) {
    const date = new Date(before);
    if (Number.isNaN(date.getTime())) throw fail('AUDIT_CURSOR_INVALID', 400);
    query.createdAt = { $lt: date };
  }
  const rows = await AdminAudit.find(query).sort({ createdAt: -1 }).limit(safeLimit)
    .populate('actorId', 'email').lean();
  return rows.map(row => ({
    id: String(row._id), actor: row.actorId?.email || 'unknown',
    action: row.action, resource: row.resource, resourceId: row.resourceId,
    before: row.before, after: row.after, createdAt: row.createdAt
  }));
}

async function getMenu() {
  return [
    { code: 'overview', label: 'نمای کلی', route: 'overview', requiredPermission: 'admin:read', sortOrder: 10 },
    { code: 'settings', label: 'تنظیمات سامانه', route: 'settings', requiredPermission: 'admin:manage_settings', sortOrder: 20 },
    { code: 'audit', label: 'گزارش تغییرات', route: 'audit', requiredPermission: 'admin:read_audit', sortOrder: 30 }
  ];
}

module.exports = { getConfiguration, updateSetting, updateTheme, listAudit, getMenu };
