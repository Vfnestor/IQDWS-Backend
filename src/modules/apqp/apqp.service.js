'use strict';
const mongoose = require('mongoose');
const Apqp = require('./apqp.model');
const Ppap = require('./ppap.model');
const Ecr = require('./ecr.model');
const Event = require('./apqp-event.model');
const Site = require('../organization/site.model');
const { evaluatePrincipal } = require('../identity/policy.engine');
const fail = (code, status = 400) => Object.assign(new Error(code), { code, status });
const validId = value => mongoose.isValidObjectId(value);
const admin = actor => actor?.role === 'system_admin' && actor?.status === 'active';
const text = (value, max, required = true) => typeof value === 'string' && value.length <= max && (!required || !!value.trim());
const dateValue = value => { if (value === null || value === '') return null; const date = new Date(value); if (!Number.isFinite(date.getTime())) throw fail('INVALID_DATE'); return date; };
const onlyKeys = (obj, allowed) => { const extra = Object.keys(obj || {}).filter(key => !allowed.includes(key)); if (extra.length) throw fail('UNKNOWN_FIELDS', 400); };
async function scope(siteId, actor) {
  if (!validId(siteId)) throw fail('APQP_SITE_INVALID');
  const query = { _id: siteId, status: 'active' };
  if (!admin(actor)) query.organizationId = actor?.organizationId;
  const site = await Site.findOne(query).select('_id organizationId').lean();
  if (!site) throw fail('APQP_SCOPE_FORBIDDEN', 403);
  return site;
}
async function permit(actor, action, organizationId, siteId) {
  if (!actor || actor.status !== 'active') throw fail('AUTH_REQUIRED', 401);
  if (!admin(actor) && !(await evaluatePrincipal(actor, 'apqp', action, { organizationId, siteId }))) throw fail('FORBIDDEN', 403);
}
async function record(session, type, doc, actor, action, fromStatus, details = {}) {
  await Event.create([{ aggregateType: type, aggregateId: doc._id, organizationId: doc.organizationId, siteId: doc.siteId, actorId: actor._id, action, fromStatus, toStatus: doc.status, version: doc.version, details }], { session });
}
async function withTransaction(work) { const session = await mongoose.startSession(); try { let result; await session.withTransaction(async () => { result = await work(session); }); return result; } finally { await session.endSession(); } }
async function loadAggregate(Model, id, type, notFound) {
  if (!validId(id)) throw fail('APQP_ID_INVALID');
  const doc = await Model.findById(id).lean();
  if (!doc) throw fail(notFound, 404);
  return doc;
}
async function createProject(input, actor) {
  onlyKeys(input, ['siteId', 'title', 'productCode', 'customer', 'targetLaunchDate']);
  if (!text(input.title, 180) || !text(input.productCode, 80) || !text(input.customer || '', 180, false)) throw fail('APQP_INPUT_INVALID');
  const site = await scope(input.siteId, actor); await permit(actor, 'create', site.organizationId, site._id);
  const targetLaunchDate = dateValue(input.targetLaunchDate);
  return withTransaction(async session => { const [doc] = await Apqp.create([{ number: `APQP-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-5).toUpperCase()}`, organizationId: site.organizationId, siteId: site._id, title: input.title.trim(), productCode: input.productCode.trim(), customer: (input.customer || '').trim(), targetLaunchDate, createdBy: actor._id }], { session }); await record(session, 'apqp', doc, actor, 'created', null); return doc; });
}
async function listProjects({ actor, siteId, limit = 50 } = {}) { const site = await scope(siteId, actor); await permit(actor, 'read', site.organizationId, site._id); return Apqp.find({ organizationId: site.organizationId, siteId: site._id }).sort({ updatedAt: -1 }).limit(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)).populate('createdBy', 'email').lean(); }
async function updateProject(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'title', 'customer', 'targetLaunchDate']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('APQP_INPUT_INVALID');
  const old = await loadAggregate(Apqp, id, 'apqp', 'APQP_NOT_FOUND'); await permit(actor, 'update', old.organizationId, old.siteId);
  if (['completed', 'cancelled'].includes(old.status)) throw fail('APQP_LOCKED', 409);
  return withTransaction(async session => {
    const doc = await Apqp.findOne({ _id: id, version: input.expectedVersion }).session(session); if (!doc) throw fail('APQP_VERSION_CONFLICT', 409);
    const from = doc.status;
    if (input.title !== undefined) { if (!text(input.title, 180)) throw fail('APQP_TITLE_INVALID'); doc.title = input.title.trim(); }
    if (input.customer !== undefined) { if (!text(input.customer, 180, false)) throw fail('APQP_CUSTOMER_INVALID'); doc.customer = input.customer.trim(); }
    if (input.targetLaunchDate !== undefined) doc.targetLaunchDate = dateValue(input.targetLaunchDate);
    // Status changes are exclusively driven by Gate/workflow commands; never by generic PATCH.
    doc.version += 1; await doc.save({ session }); await record(session, 'apqp', doc, actor, 'updated', from, { fields: Object.keys(input).filter(key => key !== 'expectedVersion') }); return doc;
  });
}
async function reviewGate(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'code', 'decision', 'evidence', 'comment']);
  const codes = ['planning', 'product_design', 'process_design', 'validation', 'launch'];
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || !codes.includes(input.code) || !['passed', 'blocked'].includes(input.decision) || !text(input.evidence, 3000) || !text(input.comment || '', 1000, false)) throw fail('APQP_GATE_REVIEW_INVALID');
  const old = await loadAggregate(Apqp, id, 'apqp', 'APQP_NOT_FOUND'); await permit(actor, 'approve', old.organizationId, old.siteId);
  if (String(old.createdBy) === String(actor._id)) throw fail('APQP_SEPARATION_OF_DUTIES', 403);
  return withTransaction(async session => {
    const doc = await Apqp.findOne({ _id: id, version: input.expectedVersion }).session(session); if (!doc) throw fail('APQP_VERSION_CONFLICT', 409);
    if (['completed', 'cancelled'].includes(doc.status)) throw fail('APQP_LOCKED', 409);
    const index = codes.indexOf(input.code), gate = doc.gates.find(item => item.code === input.code); if (!gate) throw fail('APQP_GATE_NOT_FOUND', 404);
    if (index > 0 && doc.gates[index - 1].status !== 'passed') throw fail('APQP_PREVIOUS_GATE_NOT_PASSED', 409);
    if (gate.status === 'passed') throw fail('APQP_GATE_ALREADY_PASSED', 409);
    const from = doc.status; gate.status = input.decision; gate.evidence = input.evidence.trim(); gate.reviewedBy = actor._id; gate.reviewedAt = new Date();
    if (input.decision === 'passed' && doc.status === 'draft') doc.status = 'active';
    doc.version += 1; await doc.save({ session }); await record(session, 'apqp', doc, actor, 'gate_reviewed', from, { gate: input.code, decision: input.decision, evidence: input.evidence.trim(), comment: input.comment || '' }); return doc;
  });
}
async function createPpap(input, actor) {
  onlyKeys(input, ['apqpProjectId', 'productCode', 'level', 'reason', 'documents']);
  if (!validId(input.apqpProjectId) || !text(input.productCode, 80) || !Number.isInteger(input.level) || input.level < 1 || input.level > 5 || !text(input.reason, 1000) || !Array.isArray(input.documents) || input.documents.length > 30) throw fail('PPAP_INPUT_INVALID');
  const project = await loadAggregate(Apqp, input.apqpProjectId, 'apqp', 'APQP_NOT_FOUND'); await permit(actor, 'create', project.organizationId, project.siteId);
  if (input.productCode.trim() !== project.productCode) throw fail('PPAP_PRODUCT_MISMATCH', 409);
  const requiredGates = ['planning', 'product_design', 'process_design', 'validation'];
  if (!Array.isArray(project.gates) || requiredGates.some(code => !project.gates.some(g => g.code === code && g.status === 'passed'))) throw fail('PPAP_APQP_GATES_INCOMPLETE', 409);
  if (['cancelled', 'completed'].includes(project.status)) throw fail('PPAP_APQP_PROJECT_LOCKED', 409);
  const seen = new Set(); const documents = input.documents.map(item => { if (!text(item?.code, 40) || !text(item?.reference, 500)) throw fail('PPAP_DOCUMENT_INVALID'); const code = item.code.trim().toLowerCase(); if (seen.has(code)) throw fail('PPAP_DUPLICATE_DOCUMENT_CODE'); seen.add(code); return { code: item.code.trim(), reference: item.reference.trim(), verified: false }; });
  return withTransaction(async session => { const [doc] = await Ppap.create([{ number: `PPAP-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-5).toUpperCase()}`, organizationId: project.organizationId, siteId: project.siteId, apqpProjectId: project._id, productCode: input.productCode.trim(), level: input.level, reason: input.reason.trim(), documents, submittedBy: actor._id }], { session }); await record(session, 'ppap', doc, actor, 'created', null); return doc; });
}
async function listPpap({ actor, siteId, limit = 50 } = {}) { const site = await scope(siteId, actor); await permit(actor, 'read', site.organizationId, site._id); return Ppap.find({ organizationId: site.organizationId, siteId: site._id }).sort({ updatedAt: -1 }).limit(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)).populate('apqpProjectId', 'number title').lean(); }
async function verifyPpapDocument(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'code', 'verified', 'comment']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 || !text(input.code, 40) || typeof input.verified !== 'boolean' || !text(input.comment || '', 3000, false)) throw fail('PPAP_DOCUMENT_VERIFICATION_INVALID');
  const old = await loadAggregate(Ppap, id, 'ppap', 'PPAP_NOT_FOUND');
  await permit(actor, 'approve', old.organizationId, old.siteId);
  if (String(old.submittedBy) === String(actor._id)) throw fail('PPAP_DOCUMENT_SEPARATION_OF_DUTIES', 403);
  return withTransaction(async session => {
    const doc = await Ppap.findOne({ _id: id, version: input.expectedVersion, status: 'draft' }).session(session);
    if (!doc) throw fail('PPAP_DOCUMENT_VERSION_OR_STATUS_CONFLICT', 409);
    const item = doc.documents.find(d => d.code.toLowerCase() === input.code.trim().toLowerCase());
    if (!item) throw fail('PPAP_DOCUMENT_NOT_FOUND', 404);
    item.verified = input.verified;
    item.verifiedBy = actor._id;
    item.verifiedAt = new Date();
    item.verificationComment = input.comment || '';
    doc.version += 1;
    await doc.save({ session });
    await record(session, 'ppap', doc, actor, 'document_verified', 'draft', { code: item.code, verified: item.verified, comment: input.comment || '' });
    return doc;
  });
}
async function submitPpap(id, input, actor) {
  onlyKeys(input, ['expectedVersion']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('PPAP_INPUT_INVALID'); const old = await loadAggregate(Ppap, id, 'ppap', 'PPAP_NOT_FOUND'); await permit(actor, 'submit', old.organizationId, old.siteId);
  if (String(old.submittedBy) !== String(actor._id)) throw fail('PPAP_SUBMIT_OWNER_ONLY', 403);
  return withTransaction(async session => { const doc = await Ppap.findOne({ _id: id, version: input.expectedVersion, status: 'draft' }).session(session); if (!doc) throw fail('PPAP_VERSION_CONFLICT', 409); if (!doc.documents?.length) throw fail('PPAP_DOCUMENTS_REQUIRED', 409); if (doc.documents.some(item => item.verified !== true)) throw fail('PPAP_DOCUMENTS_UNVERIFIED', 409); const project = await Apqp.findById(doc.apqpProjectId).session(session).lean(); const requiredGates = ['planning', 'product_design', 'process_design', 'validation']; if (!project || requiredGates.some(code => !project.gates?.some(g => g.code === code && g.status === 'passed'))) throw fail('PPAP_APQP_GATES_INCOMPLETE', 409); const from = doc.status; doc.status = 'submitted'; doc.version += 1; await doc.save({ session }); await record(session, 'ppap', doc, actor, 'submitted', from); return doc; });
}
async function reviewPpap(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'decision', 'comment']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('PPAP_REVIEW_INVALID');
  if (!['approved', 'rejected', 'interim'].includes(input.decision) || !text(input.comment || '', 3000, false)) throw fail('PPAP_REVIEW_INVALID');
  const old = await loadAggregate(Ppap, id, 'ppap', 'PPAP_NOT_FOUND'); await permit(actor, 'approve', old.organizationId, old.siteId); if (String(old.submittedBy) === String(actor._id)) throw fail('PPAP_SEPARATION_OF_DUTIES', 403);
  return withTransaction(async session => { const doc = await Ppap.findOne({ _id: id, version: input.expectedVersion, status: { $in: ['submitted', 'under_review'] } }).session(session); if (!doc) throw fail('PPAP_NOT_READY_FOR_REVIEW', 409); if (input.decision !== 'rejected' && (!doc.documents?.length || doc.documents.some(item => item.verified !== true))) throw fail('PPAP_DOCUMENTS_UNVERIFIED', 409); const from = doc.status; doc.status = input.decision; doc.reviewComment = input.comment || ''; doc.reviewedBy = actor._id; doc.reviewedAt = new Date(); doc.version += 1; await doc.save({ session }); await record(session, 'ppap', doc, actor, 'reviewed', from, { decision: input.decision }); return doc; });
}
async function createEcr(input, actor) {
  onlyKeys(input, ['siteId', 'title', 'description', 'reason', 'impact', 'affectedItems', 'changeType']);
  if (!text(input.title, 180) || !text(input.description, 5000) || !text(input.reason, 2000) || !text(input.impact, 3000) || !['product', 'process', 'material', 'software', 'document'].includes(input.changeType) || (input.affectedItems !== undefined && (!Array.isArray(input.affectedItems) || input.affectedItems.length > 100 || input.affectedItems.some(item => !text(item, 100))))) throw fail('ECR_INPUT_INVALID');
  const site = await scope(input.siteId, actor); await permit(actor, 'create', site.organizationId, site._id);
  return withTransaction(async session => { const [doc] = await Ecr.create([{ number: `ECR-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-5).toUpperCase()}`, organizationId: site.organizationId, siteId: site._id, title: input.title.trim(), description: input.description.trim(), reason: input.reason.trim(), impact: input.impact.trim(), affectedItems: (input.affectedItems || []).map(item => item.trim()), changeType: input.changeType, createdBy: actor._id }], { session }); await record(session, 'ecr', doc, actor, 'created', null); return doc; });
}
async function listEcr({ actor, siteId, limit = 50 } = {}) { const site = await scope(siteId, actor); await permit(actor, 'read', site.organizationId, site._id); return Ecr.find({ organizationId: site.organizationId, siteId: site._id }).sort({ updatedAt: -1 }).limit(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)).populate('createdBy', 'email').populate('reviewerId', 'email').lean(); }
async function submitEcr(id, input, actor) {
  onlyKeys(input, ['expectedVersion']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('ECR_INPUT_INVALID'); const old = await loadAggregate(Ecr, id, 'ecr', 'ECR_NOT_FOUND'); await permit(actor, 'submit', old.organizationId, old.siteId); if (String(old.createdBy) !== String(actor._id)) throw fail('ECR_SUBMIT_OWNER_ONLY', 403);
  return withTransaction(async session => { const doc = await Ecr.findOne({ _id: id, version: input.expectedVersion, status: 'draft' }).session(session); if (!doc) throw fail('ECR_VERSION_CONFLICT', 409); const from = doc.status; doc.status = 'submitted'; doc.version += 1; await doc.save({ session }); await record(session, 'ecr', doc, actor, 'submitted', from); return doc; });
}
async function decideEcr(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'decision', 'comment']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw fail('ECR_DECISION_INVALID');
  if (!['approved', 'rejected'].includes(input.decision) || !text(input.comment || '', 3000, false)) throw fail('ECR_DECISION_INVALID');
  const old = await loadAggregate(Ecr, id, 'ecr', 'ECR_NOT_FOUND'); await permit(actor, 'approve', old.organizationId, old.siteId); if (String(old.createdBy) === String(actor._id)) throw fail('ECR_SEPARATION_OF_DUTIES', 403);
  return withTransaction(async session => { const doc = await Ecr.findOne({ _id: id, version: input.expectedVersion, status: { $in: ['submitted', 'in_review'] } }).session(session); if (!doc) throw fail('ECR_NOT_READY_FOR_DECISION', 409); const from = doc.status; doc.status = input.decision; doc.reviewerId = actor._id; doc.decisionComment = input.comment || ''; doc.version += 1; await doc.save({ session }); await record(session, 'ecr', doc, actor, 'decided', from, { decision: input.decision }); return doc; });
}
async function implementEcr(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'evidence', 'comment']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 || !text(input.evidence, 3000) || !text(input.comment || '', 3000, false)) throw fail('ECR_IMPLEMENTATION_INVALID');
  const old = await loadAggregate(Ecr, id, 'ecr', 'ECR_NOT_FOUND');
  await permit(actor, 'update', old.organizationId, old.siteId);
  if ([String(old.createdBy), String(old.reviewerId)].includes(String(actor._id))) throw fail('ECR_IMPLEMENTATION_SEPARATION_OF_DUTIES', 403);
  return withTransaction(async session => {
    const doc = await Ecr.findOne({ _id: id, version: input.expectedVersion, status: 'approved' }).session(session);
    if (!doc) throw fail('ECR_NOT_APPROVED_FOR_IMPLEMENTATION', 409);
    const from = doc.status; doc.status = 'implemented'; doc.implementedBy = actor._id; doc.implementedAt = new Date();
    doc.implementationEvidence = input.evidence.trim(); doc.implementationComment = input.comment || ''; doc.version += 1;
    await doc.save({ session }); await record(session, 'ecr', doc, actor, 'implemented', from, { evidence: doc.implementationEvidence, comment: doc.implementationComment }); return doc;
  });
}
async function verifyEcr(id, input, actor) {
  onlyKeys(input, ['expectedVersion', 'evidence', 'comment']);
  if (!validId(id) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 || !text(input.evidence, 3000) || !text(input.comment || '', 3000, false)) throw fail('ECR_VERIFICATION_INVALID');
  const old = await loadAggregate(Ecr, id, 'ecr', 'ECR_NOT_FOUND');
  await permit(actor, 'approve', old.organizationId, old.siteId);
  if ([String(old.createdBy), String(old.reviewerId), String(old.implementedBy)].includes(String(actor._id))) throw fail('ECR_VERIFICATION_SEPARATION_OF_DUTIES', 403);
  return withTransaction(async session => {
    const doc = await Ecr.findOne({ _id: id, version: input.expectedVersion, status: 'implemented' }).session(session);
    if (!doc) throw fail('ECR_NOT_IMPLEMENTED', 409);
    const from = doc.status; doc.status = 'verified'; doc.verifiedBy = actor._id; doc.verifiedAt = new Date();
    doc.verificationEvidence = input.evidence.trim(); doc.verificationComment = input.comment || ''; doc.version += 1;
    await doc.save({ session }); await record(session, 'ecr', doc, actor, 'verified', from, { evidence: doc.verificationEvidence, comment: doc.verificationComment }); return doc;
  });
}
async function history(id, type, { actor } = {}) {
  if (!validId(id) || !['apqp', 'ppap', 'ecr'].includes(type)) throw fail('APQP_HISTORY_INPUT_INVALID');
  const event = await Event.findOne({ aggregateId: id, aggregateType: type }).select('organizationId siteId').lean(); if (!event) throw fail('APQP_HISTORY_NOT_FOUND', 404);
  await permit(actor, 'read', event.organizationId, event.siteId);
  return Event.find({ aggregateId: id, aggregateType: type }).sort({ version: 1, createdAt: 1 }).populate('actorId', 'email').lean();
}
module.exports = { createProject, listProjects, updateProject, reviewGate, createPpap, listPpap, verifyPpapDocument, submitPpap, reviewPpap, createEcr, listEcr, submitEcr, decideEcr, implementEcr, verifyEcr, history };
