'use strict';
const mongoose = require('mongoose');
const crypto = require('node:crypto');
const Defect = require('./defect.model');
const Ncr = require('./ncr.model');
const defectService = require('./defect.service');
function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
async function openFromDefect(defectId, input, actor) {
  if (!mongoose.isValidObjectId(defectId) || typeof input?.problemStatement !== 'string' || !input.problemStatement.trim() || input.problemStatement.length > 3000) throw fail('NCR_INPUT_INVALID');
  const defect = await Defect.findById(defectId);
  if (!defect) throw fail('DEFECT_NOT_FOUND', 404);
  if (actor.role !== 'system_admin' && !(await defectService.canAccessSite(actor, defect.organizationId, defect.siteId))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
  const number = `NCR-${new Date().getUTCFullYear()}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const currentDefect = await Defect.findOne({ _id: defect._id, status: { $ne: 'closed' } }).session(session);
      if (!currentDefect) throw fail('DEFECT_ALREADY_CLOSED', 409);
      const [ncr] = await Ncr.create([{ number, defectId: defect._id, organizationId: defect.organizationId, siteId: defect.siteId, problemStatement: input.problemStatement.trim(), createdBy: actor._id }], { session });
      const updated = await Defect.updateOne({ _id: defect._id, status: { $ne: 'closed' } }, { $set: { status: 'ncr_open' }, $inc: { version: 1 } }, { session });
      if (updated.modifiedCount !== 1) throw fail('DEFECT_STATUS_CONFLICT', 409);
      created = ncr;
    });
    return created;
  } catch (error) {
    if (error?.code === 11000) throw fail('NCR_ALREADY_EXISTS', 409);
    throw error;
  } finally { await session.endSession(); }
}
async function update8D(ncrId, input, actor) {
  if (!mongoose.isValidObjectId(ncrId) || !Number.isInteger(input?.expectedVersion) || input.expectedVersion < 1) throw fail('NCR_INPUT_INVALID');
  const fields = ['d1Team', 'd2ProblemDescription', 'd3Containment', 'd4RootCause', 'd5CorrectiveAction', 'd6ImplementationEvidence', 'd7Prevention', 'd8ClosureApproval'];
  const update = {};
  for (const field of fields) if (input[field] !== undefined) {
    if (field === 'd1Team') {
      if (!Array.isArray(input[field]) || input[field].length > 20 || input[field].some(id => !mongoose.isValidObjectId(id))) throw fail('NCR_TEAM_INVALID');
      update[field] = [...new Set(input[field].map(String))];
    } else {
      if (typeof input[field] !== 'string' || input[field].length > (field === 'd3Containment' || field === 'd6ImplementationEvidence' || field === 'd8ClosureApproval' ? 3000 : 5000)) throw fail('NCR_FIELD_INVALID');
      update[field] = input[field].trim();
    }
  }
  if (!Object.keys(update).length) throw fail('NCR_UPDATE_EMPTY');
  const ncr = await Ncr.findById(ncrId);
  if (!ncr) throw fail('NCR_NOT_FOUND', 404);
  if (actor.role !== 'system_admin' && !(await defectService.canAccessSite(actor, ncr.organizationId, ncr.siteId))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
  const nextStatus = input.status;
  if (nextStatus !== undefined) {
    const order = ['open', 'investigating', 'corrective_action', 'verification', 'closed'];
    const currentIndex = order.indexOf(ncr.status);
    const nextIndex = order.indexOf(nextStatus);
    if (nextIndex < 0 || nextIndex > currentIndex + 1) throw fail('NCR_STATUS_TRANSITION_INVALID', 409);
    const merged = { ...ncr.toObject(), ...update };
    if (nextStatus === 'corrective_action' && !String(merged.d4RootCause || '').trim()) throw fail('NCR_ROOT_CAUSE_REQUIRED', 409);
    if (nextStatus === 'verification' && !String(merged.d5CorrectiveAction || '').trim()) throw fail('NCR_CORRECTIVE_ACTION_REQUIRED', 409);
    if (nextStatus === 'closed') {
      const complete = Array.isArray(merged.d1Team) && merged.d1Team.length > 0 &&
        ['d2ProblemDescription', 'd3Containment', 'd4RootCause', 'd5CorrectiveAction', 'd6ImplementationEvidence', 'd7Prevention', 'd8ClosureApproval'].every(key => typeof merged[key] === 'string' && merged[key].trim());
      if (!complete) throw fail('NCR_8D_INCOMPLETE', 409);
    }
    update.status = nextStatus;
  }
  const result = await Ncr.findOneAndUpdate({ _id: ncr._id, version: input.expectedVersion }, { $set: update, $inc: { version: 1 } }, { new: true, runValidators: true });
  if (!result) throw fail('NCR_VERSION_CONFLICT', 409);
  return result;
}
async function list({ actor, siteId, limit = 50 } = {}) {
  if (actor.role !== 'system_admin' && !mongoose.isValidObjectId(siteId)) throw fail('DEFECT_SITE_REQUIRED');
  const query = {};
  if (siteId) query.siteId = siteId;
  if (actor.role !== 'system_admin') {
    const sample = await Ncr.findOne(query).select('organizationId siteId').lean();
    if (sample && !(await defectService.canAccessSite(actor, sample.organizationId, sample.siteId))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
    // The site must be explicitly within an active assignment even when it has no NCRs.
    const DefectSite = require('../organization/site.model');
    const site = await DefectSite.findOne({ _id: siteId, status: 'active' }).select('_id organizationId').lean();
    if (!site || !(await defectService.canAccessSite(actor, site.organizationId, site._id))) throw fail('DEFECT_SCOPE_FORBIDDEN', 403);
  }
  return Ncr.find(query).sort({ createdAt: -1, _id: -1 }).limit(Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100)).populate('createdBy', 'email').populate('d1Team', 'email').lean();
}
module.exports = { openFromDefect, update8D, list };
