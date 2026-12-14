'use strict';
const mongoose = require('mongoose');
const Defect = require('./defect.model');
const Counter = require('./defect-counter.model');
const Site = require('../organization/site.model');
const Role = require('../identity/role.model');
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function id(value) { return value == null ? '' : String(value); }
async function canAccessSite(actor, organizationId, siteId) {
  if (actor.role === 'system_admin') return true;
  const assignments = (actor.roleAssignments || []).filter(a => a.status === 'active' &&
    ((a.scopeType === 'organization' && id(a.organizationId) === id(organizationId)) ||
     (a.scopeType === 'site' && id(a.organizationId) === id(organizationId) && id(a.siteId) === id(siteId))));
  if (!assignments.length) return false;
  const roleIds = assignments.map(a => a.roleId?._id || a.roleId).filter(Boolean);
  const roles = await Role.find({ _id: { $in: roleIds }, status: 'active' }).populate('permissions', 'resource action').lean();
  const permitted = new Set(roles.flatMap(r => (r.permissions || []).map(p => `${p.resource}:${p.action}`)));
  return permitted.has('defects:create') || permitted.has('defects:read_own') || permitted.has('defects:read_site') || permitted.has('defects:update_assigned') || permitted.has('defects:manage');
}
function validateCreate(input) {
  if (!input || !mongoose.isValidObjectId(input.organizationId) || !mongoose.isValidObjectId(input.siteId)) throw fail('DEFECT_SCOPE_INVALID');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160 || typeof input.description !== 'string' || !input.description.trim() || input.description.length > 5000) throw fail('DEFECT_INPUT_INVALID');
  if (!['process', 'product', 'material', 'equipment', 'documentation', 'other'].includes(input.category)) throw fail('DEFECT_CATEGORY_INVALID');
  if (!['low', 'medium', 'high', 'critical'].includes(input.severity)) throw fail('DEFECT_SEVERITY_INVALID');
  const quantity = input.quantityAffected === undefined ? 0 : input.quantityAffected;
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 100000000) throw fail('DEFECT_QUANTITY_INVALID');
  for (const key of ['productionLine', 'productCode', 'lotNumber']) if (input[key] != null && (typeof input[key] !== 'string' || input[key].length > 80)) throw fail('DEFECT_INPUT_INVALID');
}
async function nextNumber(siteId) {
  const key = `DEF-${new Date().getUTCFullYear()}`;
  const counter = await Counter.findOneAndUpdate({ _id: key }, { $inc: { sequence: 1 } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return `DEF-${new Date().getUTCFullYear()}-${String(counter.sequence).padStart(8, '0')}`;
}
async function create(input, actor) {
  validateCreate(input);
  const site = await Site.findOne({ _id: input.siteId, organizationId: input.organizationId, status: 'active' }).select('_id organizationId').lean();
  if (!site) throw fail('DEFECT_SCOPE_INVALID', 404);
  if (actor.role !== 'system_admin' && !(await canAccessSite(actor, site.organizationId, site._id))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
  const number = await nextNumber(site._id);
  return Defect.create({ number, organizationId: site.organizationId, siteId: site._id, title: input.title.trim(), description: input.description.trim(), category: input.category, severity: input.severity, productionLine: (input.productionLine || '').trim(), productCode: (input.productCode || '').trim(), lotNumber: (input.lotNumber || '').trim(), quantityAffected: input.quantityAffected ?? 0, createdBy: actor._id });
}
async function list({ actor, siteId, status, limit = 50, before } = {}) {
  if (actor.role !== 'system_admin' && !mongoose.isValidObjectId(siteId)) throw fail('DEFECT_SITE_REQUIRED', 400);
  const query = {};
  if (actor.role !== 'system_admin') {
    const site = await Site.findOne({ _id: siteId, status: 'active' }).select('_id organizationId').lean();
    if (!site || !(await canAccessSite(actor, site.organizationId, site._id))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
    const roles = await Role.find({ _id: { $in: (actor.roleAssignments || []).filter(a => a.status === 'active').map(a => a.roleId?._id || a.roleId) }, status: 'active' }).populate('permissions', 'resource action').lean();
    const codes = new Set(roles.flatMap(r => (r.permissions || []).map(p => `${p.resource}:${p.action}`)));
    query.siteId = site._id;
    if (!codes.has('defects:read_site') && !codes.has('defects:manage')) query.createdBy = actor._id;
  } else if (siteId) {
    if (!mongoose.isValidObjectId(siteId)) throw fail('DEFECT_SCOPE_INVALID');
    query.siteId = siteId;
  }
  if (status) { if (!['open', 'under_review', 'contained', 'ncr_open', 'closed'].includes(status)) throw fail('DEFECT_STATUS_INVALID'); query.status = status; }
  if (before) { const date = new Date(before); if (Number.isNaN(date.getTime())) throw fail('DEFECT_CURSOR_INVALID'); query.createdAt = { $lt: date }; }
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  return Defect.find(query).sort({ createdAt: -1, _id: -1 }).limit(safeLimit).populate('createdBy', 'email').populate('assignedTo', 'email').lean();
}
async function addContainment(defectId, input, actor) {
  if (!mongoose.isValidObjectId(defectId) || typeof input?.containment !== 'string' || !input.containment.trim() || input.containment.length > 3000 || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('DEFECT_CONTAINMENT_INVALID');
  const defect = await Defect.findById(defectId);
  if (!defect) throw fail('DEFECT_NOT_FOUND', 404);
  if (actor.role !== 'system_admin' && !(await canAccessSite(actor, defect.organizationId, defect.siteId))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
  if (defect.version !== input.expectedVersion) throw fail('DEFECT_VERSION_CONFLICT', 409);
  if (defect.status === 'closed') throw fail('DEFECT_ALREADY_CLOSED', 409);
  const updated = await Defect.findOneAndUpdate({ _id: defect._id, version: input.expectedVersion, status: { $ne: 'closed' } }, { $set: { containment: input.containment.trim(), containmentAt: new Date(), status: 'contained' }, $inc: { version: 1 } }, { new: true });
  if (!updated) throw fail('DEFECT_VERSION_CONFLICT', 409);
  return updated;
}
async function close(defectId, input, actor) {
  if (!mongoose.isValidObjectId(defectId) || !Number.isInteger(input?.expectedVersion) || input.expectedVersion < 1) throw fail('DEFECT_CLOSE_INVALID');
  const defect = await Defect.findById(defectId);
  if (!defect) throw fail('DEFECT_NOT_FOUND', 404);
  if (actor.role !== 'system_admin' && !(await canAccessSite(actor, defect.organizationId, defect.siteId))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
  if (defect.status === 'closed') throw fail('DEFECT_ALREADY_CLOSED', 409);
  if (defect.version !== input.expectedVersion) throw fail('DEFECT_VERSION_CONFLICT', 409);
  const updated = await Defect.findOneAndUpdate({ _id: defect._id, version: input.expectedVersion, status: { $ne: 'closed' } }, { $set: { status: 'closed', closedBy: actor._id, closedAt: new Date() }, $inc: { version: 1 } }, { new: true });
  if (!updated) throw fail('DEFECT_VERSION_CONFLICT', 409);
  return updated;
}
module.exports = { create, list, addContainment, close, canAccessSite };
