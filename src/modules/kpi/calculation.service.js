'use strict';
const mongoose = require('mongoose');
const KpiDefinition = require('./kpi-definition.model');
const KpiObservation = require('./observation.model');
const { User } = require('../../models/identity.models');
const Organization = require('../organization/organization.model');
const Site = require('../organization/site.model');
const Role = require('../identity/role.model');
const AdminAudit = require('../administration/admin-audit.model');
const FORMULAS = Object.freeze({
  'users.total': () => User.countDocuments({}),
  'users.active': () => User.countDocuments({ status: 'active' }),
  'organizations.active': () => Organization.countDocuments({ status: 'active' }),
  'sites.active': () => Site.countDocuments({ status: 'active' }),
  'roles.active': () => Role.countDocuments({ status: 'active' }),
  'admin.audit.30d': () => AdminAudit.countDocuments({ createdAt: { $gte: new Date(Date.now() - 30 * 86400000) } })
});
async function calculate(code) {
  const definition = await KpiDefinition.findOne({ code, status: 'active' }).lean();
  if (!definition) throw Object.assign(new Error('KPI_DEFINITION_NOT_FOUND'), { code: 'KPI_DEFINITION_NOT_FOUND', status: 404 });
  const formulaCode = definition.formula?.code;
  const executor = FORMULAS[formulaCode];
  if (!executor) throw Object.assign(new Error('KPI_FORMULA_UNSUPPORTED'), { code: 'KPI_FORMULA_UNSUPPORTED', status: 422 });
  const value = await executor();
  return { code: definition.code, name: definition.name, value, unit: definition.unit, direction: definition.direction,
    definitionVersion: definition.version, calculationVersion: '1.0.0', source: definition.source, calculatedAt: new Date().toISOString() };
}
async function createDefinition(input) {
  const allowed = new Set(Object.keys(FORMULAS));
  if (!input || typeof input.code !== 'string' || !/^[a-z][a-z0-9_.-]{2,79}$/.test(input.code) ||
      typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120 ||
      typeof input.unit !== 'string' || !input.unit.trim() || input.unit.length > 24 ||
      !['higher_is_better', 'lower_is_better', 'informational'].includes(input.direction) ||
      !allowed.has(input.formula?.code) || typeof input.source !== 'string' || !input.source.trim() || input.source.length > 160 ||
      typeof input.owner !== 'string' || !input.owner.trim() || input.owner.length > 120)
    throw Object.assign(new Error('KPI_DEFINITION_INVALID'), { code: 'KPI_DEFINITION_INVALID', status: 400 });
  try { return await KpiDefinition.create({ ...input, code: input.code.toLowerCase(), name: input.name.trim(), unit: input.unit.trim(),
    source: input.source.trim(), owner: input.owner.trim(), formula: { code: input.formula.code }, version: 1, status: 'active' }); }
  catch (error) { if (error?.code === 11000) throw Object.assign(new Error('KPI_CODE_ALREADY_EXISTS'), { code: 'KPI_CODE_ALREADY_EXISTS', status: 409 }); throw error; }
}
async function recordObservation(input, actor) {
  if (!input || !mongoose.isValidObjectId(input.definitionId)) throw Object.assign(new Error('KPI_DEFINITION_NOT_FOUND'), { code: 'KPI_DEFINITION_NOT_FOUND', status: 404 });
  const definition = await KpiDefinition.findOne({ _id: input.definitionId, status: 'active' });
  if (!definition) throw Object.assign(new Error('KPI_DEFINITION_NOT_FOUND'), { code: 'KPI_DEFINITION_NOT_FOUND', status: 404 });
  const start = new Date(input.periodStart); const end = new Date(input.periodEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end || !Number.isFinite(input.value))
    throw Object.assign(new Error('KPI_OBSERVATION_INVALID'), { code: 'KPI_OBSERVATION_INVALID', status: 400 });
  if ((input.baseline != null && !Number.isFinite(input.baseline)) || (input.target != null && !Number.isFinite(input.target)))
    throw Object.assign(new Error('KPI_OBSERVATION_INVALID'), { code: 'KPI_OBSERVATION_INVALID', status: 400 });
  if (!input.sourceRef || typeof input.sourceRef !== 'string' || input.sourceRef.length > 256)
    throw Object.assign(new Error('KPI_SOURCE_REQUIRED'), { code: 'KPI_SOURCE_REQUIRED', status: 400 });
  const scopeType = input.scopeType;
  if (!['global', 'organization', 'site'].includes(scopeType) || (scopeType === 'global' && (input.organizationId || input.siteId)) ||
      (scopeType === 'organization' && (!mongoose.isValidObjectId(input.organizationId) || input.siteId)) ||
      (scopeType === 'site' && (!mongoose.isValidObjectId(input.organizationId) || !mongoose.isValidObjectId(input.siteId))))
    throw Object.assign(new Error('KPI_SCOPE_INVALID'), { code: 'KPI_SCOPE_INVALID', status: 400 });
  if (scopeType !== 'global') {
    const organization = await Organization.findOne({ _id: input.organizationId, status: 'active' }).select('_id').lean();
    if (!organization) throw Object.assign(new Error('KPI_SCOPE_INVALID'), { code: 'KPI_SCOPE_INVALID', status: 400 });
  }
  if (scopeType === 'site') {
    const site = await Site.findOne({ _id: input.siteId, organizationId: input.organizationId, status: 'active' }).select('_id').lean();
    if (!site) throw Object.assign(new Error('KPI_SCOPE_INVALID'), { code: 'KPI_SCOPE_INVALID', status: 400 });
  }
  try {
    return await KpiObservation.create({ ...input, periodStart: start, periodEnd: end, definitionVersion: definition.version,
      calculationVersion: '1.0.0', recordedBy: actor._id });
  } catch (error) {
    if (error?.code === 11000) throw Object.assign(new Error('KPI_OBSERVATION_ALREADY_EXISTS'), { code: 'KPI_OBSERVATION_ALREADY_EXISTS', status: 409 });
    throw error;
  }
}
module.exports = { calculate, createDefinition, recordObservation };
