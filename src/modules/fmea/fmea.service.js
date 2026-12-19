'use strict';
const mongoose = require('mongoose');
const Fmea = require('./fmea.model');
const Event = require('./fmea-event.model');
const Site = require('../organization/site.model');
const User = require('../identity/user.model');
const { evaluatePrincipal } = require('../identity/policy.engine');

const fail = (code, status = 400) => Object.assign(new Error(code), { code, status });
const isAdmin = actor => actor?.role === 'system_admin' && actor?.status === 'active';
const validId = value => mongoose.isValidObjectId(value);
const score = (severity, occurrence, detection) => severity * occurrence * detection;

async function authorize(actor, action, organizationId, siteId) {
  if (!actor || actor.status !== 'active') throw fail('AUTH_REQUIRED', 401);
  if (isAdmin(actor)) return;
  const allowed = await evaluatePrincipal(actor, 'fmea', action, { organizationId, siteId });
  if (!allowed) throw fail('FORBIDDEN', 403);
}

async function resolveSite(siteId, actor) {
  if (!validId(siteId)) throw fail('FMEA_SITE_INVALID');
  const query = { _id: siteId, status: 'active' };
  if (!isAdmin(actor)) query.organizationId = actor.organizationId;
  const site = await Site.findOne(query).select('_id organizationId').lean();
  if (!site) throw fail('FMEA_SCOPE_FORBIDDEN', 403);
  return site;
}

function validateScore(value) {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}
function validateText(value, max, required = false) {
  return typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
}
function appendEvent(session, doc, actor, eventType, fromStatus, changes) {
  return Event.create([{
    aggregateId: doc._id, organizationId: doc.organizationId, siteId: doc.siteId,
    actorId: actor._id, eventType, fromStatus, toStatus: doc.status,
    version: doc.version, changes, occurredAt: new Date()
  }], { session });
}
async function validateOwner(ownerId, organizationId, siteId) {
  if (ownerId == null) return null;
  if (!validId(ownerId)) throw fail('FMEA_OWNER_INVALID');
  const owner = await User.findOne({
    _id: ownerId, status: 'active', organizationId,
    siteIds: siteId
  }).select('_id').lean();
  if (!owner) throw fail('FMEA_OWNER_SCOPE_INVALID', 403);
  return owner._id;
}

async function create(input, actor) {
  if (!input || !validateText(input.process, 120, true) ||
      !validateText(input.operation, 160, true) ||
      !validateText(input.failureMode, 500, true) ||
      !validateText(input.effect, 1000, true) ||
      !validateText(input.cause, 1000, true)) throw fail('FMEA_INPUT_INVALID');
  for (const key of ['severity', 'occurrence', 'detection']) {
    if (!validateScore(input[key])) throw fail('FMEA_SCORE_INVALID');
  }

  const site = await resolveSite(input.siteId, actor);
  await authorize(actor, 'create', site.organizationId, site._id);
  const actionOwner = await validateOwner(input.actionOwner, site.organizationId, site._id);
  const dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (dueDate && Number.isNaN(dueDate.getTime())) throw fail('FMEA_DATE_INVALID');

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const number = `FMEA-${new Date().getUTCFullYear()}-${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`;
      const [doc] = await Fmea.create([{
        number, organizationId: site.organizationId, siteId: site._id,
        process: input.process.trim(), operation: input.operation.trim(),
        failureMode: input.failureMode.trim(), effect: input.effect.trim(), cause: input.cause.trim(),
        controlsPrevention: String(input.controlsPrevention || '').trim().slice(0, 1000),
        controlsDetection: String(input.controlsDetection || '').trim().slice(0, 1000),
        severity: input.severity, occurrence: input.occurrence, detection: input.detection,
        rpn: score(input.severity, input.occurrence, input.detection),
        recommendedAction: String(input.recommendedAction || '').trim().slice(0, 2000),
        actionOwner, dueDate, createdBy: actor._id
      }], { session });
      await appendEvent(session, doc, actor, 'fmea.created', null, { rpn: doc.rpn });
      result = doc;
    });
    return result;
  } finally { await session.endSession(); }
}

async function update(id, input, actor) {
  if (!validId(id) || !Number.isInteger(input?.expectedVersion) || input.expectedVersion < 1)
    throw fail('FMEA_INPUT_INVALID');
  const initial = await Fmea.findById(id).lean();
  if (!initial) throw fail('FMEA_NOT_FOUND', 404);
  await authorize(actor, 'update', initial.organizationId, initial.siteId);

  const allowed = new Set([
    'process', 'operation', 'failureMode', 'effect', 'cause',
    'controlsPrevention', 'controlsDetection', 'severity', 'occurrence', 'detection',
    'recommendedAction', 'actionOwner', 'dueDate', 'status',
    'residualSeverity', 'residualOccurrence', 'residualDetection'
  ]);
  for (const key of Object.keys(input)) {
    if (key !== 'expectedVersion' && !allowed.has(key)) throw fail('FMEA_FIELD_NOT_ALLOWED');
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const doc = await Fmea.findOne({ _id: id, version: input.expectedVersion }).session(session);
      if (!doc) throw fail('FMEA_VERSION_CONFLICT', 409);
      if (['approved', 'verified'].includes(doc.status)) throw fail('FMEA_LOCKED', 409);

      const fromStatus = doc.status;
      const limits = {
        process: 120, operation: 160, failureMode: 500, effect: 1000,
        cause: 1000, controlsPrevention: 1000, controlsDetection: 1000,
        recommendedAction: 2000
      };
      for (const [key, max] of Object.entries(limits)) {
        if (input[key] !== undefined) {
          if (!validateText(input[key], max, ['process', 'operation', 'failureMode', 'effect', 'cause'].includes(key)))
            throw fail('FMEA_FIELD_INVALID');
          doc[key] = input[key].trim();
        }
      }
      for (const key of ['severity', 'occurrence', 'detection', 'residualSeverity', 'residualOccurrence', 'residualDetection']) {
        if (input[key] !== undefined) {
          if (!validateScore(input[key])) throw fail('FMEA_SCORE_INVALID');
          doc[key] = input[key];
        }
      }
      if (input.actionOwner !== undefined)
        doc.actionOwner = await validateOwner(input.actionOwner, doc.organizationId, doc.siteId);
      if (input.dueDate !== undefined) {
        const date = input.dueDate ? new Date(input.dueDate) : null;
        if (date && Number.isNaN(date.getTime())) throw fail('FMEA_DATE_INVALID');
        doc.dueDate = date;
      }
      if (input.status !== undefined) {
        const transitions = {
          draft: 'in_review',
          in_review: 'action_planned',
          action_planned: 'implemented',
          implemented: 'verified'
        };
        if (transitions[fromStatus] !== input.status) throw fail('FMEA_TRANSITION_INVALID', 409);
        doc.status = input.status;
      }
      doc.rpn = score(doc.severity, doc.occurrence, doc.detection);
      const residual = [doc.residualSeverity, doc.residualOccurrence, doc.residualDetection];
      if (residual.every(Number.isInteger)) doc.residualRpn = score(...residual);
      else doc.residualRpn = null;
      doc.version += 1;
      await doc.save({ session });
      await appendEvent(session, doc, actor, 'fmea.updated', fromStatus, {
        fields: Object.keys(input).filter(key => key !== 'expectedVersion')
      });
      result = doc;
    });
    return result;
  } finally { await session.endSession(); }
}

async function approve(id, input, actor) {
  if (!validId(id) || !Number.isInteger(input?.expectedVersion) || input.expectedVersion < 1)
    throw fail('FMEA_INPUT_INVALID');
  const initial = await Fmea.findById(id).lean();
  if (!initial) throw fail('FMEA_NOT_FOUND', 404);
  await authorize(actor, 'approve', initial.organizationId, initial.siteId);
  if (String(actor._id) === String(initial.createdBy)) throw fail('FMEA_SEPARATION_OF_DUTIES', 403);

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const doc = await Fmea.findOne({ _id: id, version: input.expectedVersion, status: 'verified' }).session(session);
      if (!doc) throw fail('FMEA_VERSION_CONFLICT', 409);
      const fromStatus = doc.status;
      doc.status = 'approved';
      doc.approvedBy = actor._id;
      doc.approvedAt = new Date();
      doc.version += 1;
      await doc.save({ session });
      await appendEvent(session, doc, actor, 'fmea.approved', fromStatus, {});
      result = doc;
    });
    return result;
  } finally { await session.endSession(); }
}

async function list({ actor, siteId, status, limit = 50 } = {}) {
  const site = await resolveSite(siteId, actor);
  await authorize(actor, 'read', site.organizationId, site._id);
  const query = { organizationId: site.organizationId, siteId: site._id };
  if (status) {
    if (!['draft', 'in_review', 'action_planned', 'implemented', 'verified', 'approved'].includes(status))
      throw fail('FMEA_STATUS_INVALID');
    query.status = status;
  }
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100);
  return Fmea.find(query).sort({ updatedAt: -1, _id: -1 }).limit(safeLimit)
    .populate('actionOwner', 'email').populate('createdBy', 'email')
    .populate('approvedBy', 'email').lean();
}

async function history(id, { actor } = {}) {
  if (!validId(id)) throw fail('FMEA_ID_INVALID');
  const doc = await Fmea.findById(id).select('_id organizationId siteId').lean();
  if (!doc) throw fail('FMEA_NOT_FOUND', 404);
  await authorize(actor, 'read', doc.organizationId, doc.siteId);
  return Event.find({ aggregateId: doc._id }).sort({ version: 1 }).populate('actorId', 'email').lean();
}

module.exports = { create, update, approve, list, history };
