'use strict';
const mongoose = require('mongoose');
const Initiative = require('./initiative.model');
const Event = require('./initiative-event.model');
const Site = require('../organization/site.model');
const { evaluatePrincipal } = require('../identity/policy.engine');
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function validId(value) { return mongoose.isValidObjectId(value); }
async function permit(actor, action, org, site) {
  if (actor?.role === 'system_admin' && actor.status === 'active') return;
  if (!await evaluatePrincipal(actor, 'continuous_improvement', action, { organizationId: org, siteId: site })) throw fail('FORBIDDEN', 403);
}
async function resolveSite(siteId, actor) {
  if (!validId(siteId)) throw fail('CI_SITE_INVALID');
  const q = { _id: siteId, status: 'active' };
  if (actor?.role !== 'system_admin') q.organizationId = actor.organizationId;
  const site = await Site.findOne(q).select('_id organizationId').lean();
  if (!site) throw fail('CI_SCOPE_FORBIDDEN', 403);
  return site;
}
async function load(id) {
  if (!validId(id)) throw fail('CI_ID_INVALID');
  const row = await Initiative.findById(id);
  if (!row) throw fail('CI_NOT_FOUND', 404);
  return row;
}
async function event(session, row, actor, eventType, fromStatus, changes = {}) {
  await Event.create([{ initiativeId: row._id, organizationId: row.organizationId, siteId: row.siteId,
    actorId: actor._id, eventType, fromStatus, toStatus: row.status,
    version: row.version, changes, occurredAt: new Date() }], { session });
}
async function create(input, actor) {
  if (!input || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 180 ||
      typeof input.problem !== 'string' || !input.problem.trim() || input.problem.length > 4000 ||
      typeof input.proposedSolution !== 'string' || !input.proposedSolution.trim() || input.proposedSolution.length > 4000 ||
      typeof input.expectedBenefit !== 'string' || !input.expectedBenefit.trim() || input.expectedBenefit.length > 1200 ||
      !['quality', 'cost', 'delivery', 'safety', 'productivity', 'environment', 'other'].includes(input.category) ||
      !Number.isFinite(Number(input.estimatedCost ?? 0)) || Number(input.estimatedCost ?? 0) < 0) throw fail('CI_INPUT_INVALID');
  const site = await resolveSite(input.siteId, actor);
  await permit(actor, 'create', site.organizationId, site._id);
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      const number = `CI-${new Date().getUTCFullYear()}-${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`;
      [saved] = await Initiative.create([{
        number, organizationId: site.organizationId, siteId: site._id,
        title: input.title.trim(), problem: input.problem.trim(),
        proposedSolution: input.proposedSolution.trim(), category: input.category,
        expectedBenefit: input.expectedBenefit.trim(), estimatedCost: Number(input.estimatedCost ?? 0),
        ownerId: actor._id, createdBy: actor._id
      }], { session });
      await event(session, saved, actor, 'initiative.created', null, { category: saved.category });
    });
  } finally { await session.endSession(); }
  return saved;
}
async function list({ actor, siteId, status, limit = 50 } = {}) {
  const site = await resolveSite(siteId, actor);
  await permit(actor, 'read', site.organizationId, site._id);
  const q = { organizationId: site.organizationId, siteId: site._id };
  if (status) {
    if (!['submitted', 'under_review', 'approved', 'rejected', 'in_progress', 'implemented', 'verified'].includes(status)) throw fail('CI_STATUS_INVALID');
    q.status = status;
  }
  return Initiative.find(q).sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100))
    .populate('ownerId reviewerId verifiedBy', 'email').lean();
}
async function transition(id, input, actor, action) {
  if (!Number.isInteger(input?.expectedVersion) || input.expectedVersion < 1) throw fail('CI_VERSION_REQUIRED');
  const row = await load(id);
  await permit(actor, action, row.organizationId, row.siteId);
  const from = row.status, update = {};
  if (action === 'review') {
    if (from !== 'submitted' || !['approved', 'rejected'].includes(input.decision)) throw fail('CI_REVIEW_TRANSITION_INVALID', 409);
    if (input.decision === 'rejected' && !String(input.comment || '').trim()) throw fail('CI_REJECTION_REASON_REQUIRED');
    update.status = input.decision; update.reviewerId = actor._id; update.reviewedAt = new Date();
  } else if (action === 'update') {
    if (from !== 'approved') throw fail('CI_START_REQUIRES_APPROVAL', 409);
    update.status = 'in_progress';
  } else if (action === 'complete') {
    if (from !== 'in_progress' || typeof input.actualBenefit !== 'string' || !input.actualBenefit.trim() ||
        typeof input.evidence !== 'string' || !input.evidence.trim()) throw fail('CI_COMPLETION_INVALID', 409);
    update.status = 'implemented'; update.actualBenefit = input.actualBenefit.trim().slice(0, 1200);
    update.implementationEvidence = input.evidence.trim().slice(0, 4000);
  } else if (action === 'verify') {
    if (from !== 'implemented' || !String(input.comment || '').trim()) throw fail('CI_VERIFICATION_INVALID', 409);
    if (String(row.ownerId) === String(actor._id)) throw fail('CI_SEPARATION_OF_DUTIES', 403);
    update.status = 'verified'; update.verifiedBy = actor._id; update.verifiedAt = new Date();
  } else throw fail('CI_ACTION_INVALID');
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      saved = await Initiative.findOneAndUpdate(
        { _id: row._id, version: input.expectedVersion, status: from },
        { $set: update, $inc: { version: 1 } }, { new: true, runValidators: true, session }
      );
      if (!saved) throw fail('CI_VERSION_CONFLICT', 409);
      await event(session, saved, actor, `initiative.${action}`, from,
        { decision: input.decision || null, comment: String(input.comment || '').slice(0, 1200) });
    });
  } finally { await session.endSession(); }
  return saved;
}
async function history(id, actor) {
  const row = await load(id);
  await permit(actor, 'read', row.organizationId, row.siteId);
  return Event.find({ initiativeId: row._id }).sort({ version: 1 })
    .limit(200).populate('actorId', 'email').lean();
}
module.exports = { create, list, review: (id, x, a) => transition(id, x, a, 'review'),
  start: (id, x, a) => transition(id, x, a, 'update'),
  complete: (id, x, a) => transition(id, x, a, 'complete'),
  verify: (id, x, a) => transition(id, x, a, 'verify'), history };
