'use strict';
const mongoose = require('mongoose');
const Workforce = require('./workforce-record.model');
const Event = require('./workforce-event.model');
const Site = require('../organization/site.model');
const { evaluatePrincipal } = require('../identity/policy.engine');

function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }
function validId(value) { return mongoose.isValidObjectId(value); }
async function requirePermit(actor, action, organizationId, siteId) {
  if (actor?.role === 'system_admin' && actor.status === 'active') return;
  if (!await evaluatePrincipal(actor, 'workforce', action, { organizationId, siteId })) throw fail('FORBIDDEN', 403);
}
async function resolveSite(siteId, actor) {
  if (!validId(siteId)) throw fail('WORKFORCE_SITE_INVALID');
  const query = { _id: siteId, status: 'active' };
  if (actor?.role !== 'system_admin') query.organizationId = actor.organizationId;
  const site = await Site.findOne(query).select('_id organizationId').lean();
  if (!site) throw fail('WORKFORCE_SCOPE_FORBIDDEN', 403);
  return site;
}
async function load(id) {
  if (!validId(id)) throw fail('WORKFORCE_EMPLOYEE_ID_INVALID');
  const row = await Workforce.findById(id);
  if (!row) throw fail('WORKFORCE_EMPLOYEE_NOT_FOUND', 404);
  return row;
}
async function audit(session, row, actor, eventType, before, after, version) {
  await Event.create([{
    employeeId: row._id, organizationId: row.organizationId, siteId: row.siteId,
    actorId: actor._id, eventType, version, before, after, occurredAt: new Date()
  }], { session });
}
async function create(input, actor) {
  if (!input || !/^[A-Z0-9_-]{2,40}$/i.test(String(input.employeeCode || '')) ||
      typeof input.fullName !== 'string' || !input.fullName.trim() || input.fullName.length > 160 ||
      typeof input.department !== 'string' || !input.department.trim() || input.department.length > 120 ||
      typeof input.position !== 'string' || !input.position.trim() || input.position.length > 120) {
    throw fail('WORKFORCE_INPUT_INVALID');
  }
  const site = await resolveSite(input.siteId, actor);
  await requirePermit(actor, 'create', site.organizationId, site._id);
  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      [created] = await Workforce.create([{
        organizationId: site.organizationId, siteId: site._id,
        employeeCode: input.employeeCode.trim().toUpperCase(),
        userId: input.userId && validId(input.userId) ? input.userId : null,
        fullName: input.fullName.trim(), department: input.department.trim(),
        position: input.position.trim(), employmentStatus: 'active',
        createdBy: actor._id, updatedBy: actor._id
      }], { session });
      await audit(session, created, actor, 'employee.created', null,
        { employeeCode: created.employeeCode, department: created.department, position: created.position }, 1);
    });
  } catch (error) {
    if (error.code === 11000) throw fail('WORKFORCE_EMPLOYEE_CODE_DUPLICATE', 409);
    throw error;
  } finally { await session.endSession(); }
  return created;
}
async function list({ actor, siteId, status, limit = 50 } = {}) {
  const site = await resolveSite(siteId, actor);
  await requirePermit(actor, 'read', site.organizationId, site._id);
  const query = { organizationId: site.organizationId, siteId: site._id };
  if (status) {
    if (!['active', 'inactive', 'on_leave'].includes(status)) throw fail('WORKFORCE_STATUS_INVALID');
    query.employmentStatus = status;
  }
  return Workforce.find(query).sort({ fullName: 1, _id: 1 })
    .limit(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100))
    .populate('userId', 'email').lean();
}
async function update(id, input, actor) {
  if (!Number.isInteger(input?.expectedVersion) || input.expectedVersion < 1) throw fail('WORKFORCE_VERSION_REQUIRED');
  const row = await load(id);
  await requirePermit(actor, 'update', row.organizationId, row.siteId);
  const allowed = ['fullName', 'department', 'position', 'employmentStatus'];
  for (const key of Object.keys(input)) if (key !== 'expectedVersion' && !allowed.includes(key)) throw fail('WORKFORCE_FIELD_NOT_ALLOWED');
  const set = {};
  for (const key of allowed) if (input[key] !== undefined) {
    if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > (key === 'fullName' ? 160 : 120)) throw fail('WORKFORCE_INPUT_INVALID');
    if (key === 'employmentStatus' && !['active', 'inactive', 'on_leave'].includes(input[key])) throw fail('WORKFORCE_STATUS_INVALID');
    set[key] = input[key].trim();
  }
  if (!Object.keys(set).length) throw fail('WORKFORCE_UPDATE_EMPTY');
  set.updatedBy = actor._id;
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      saved = await Workforce.findOneAndUpdate(
        { _id: row._id, version: input.expectedVersion },
        { $set: set, $inc: { version: 1 } }, { new: true, runValidators: true, session }
      );
      if (!saved) throw fail('WORKFORCE_VERSION_CONFLICT', 409);
      await audit(session, saved, actor, 'employee.updated',
        { fullName: row.fullName, department: row.department, position: row.position, employmentStatus: row.employmentStatus },
        set, saved.version);
    });
  } finally { await session.endSession(); }
  return saved;
}
async function addCompetency(id, input, actor) {
  if (!Number.isInteger(input?.expectedVersion) || !/^[A-Z0-9_-]{2,60}$/i.test(String(input.code || '')) ||
      typeof input.name !== 'string' || !input.name.trim() || !Number.isInteger(input.level) || input.level < 0 || input.level > 5) {
    throw fail('WORKFORCE_COMPETENCY_INVALID');
  }
  const row = await load(id);
  await requirePermit(actor, 'update', row.organizationId, row.siteId);
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      saved = await Workforce.findOneAndUpdate(
        { _id: row._id, version: input.expectedVersion },
        { $push: { competencies: { code: input.code.trim().toUpperCase(), name: input.name.trim(), level: input.level, verifiedBy: actor._id, verifiedAt: new Date() } },
          $set: { updatedBy: actor._id }, $inc: { version: 1 } },
        { new: true, runValidators: true, session }
      );
      if (!saved) throw fail('WORKFORCE_VERSION_CONFLICT', 409);
      await audit(session, saved, actor, 'competency.added', null,
        { code: input.code.trim().toUpperCase(), level: input.level }, saved.version);
    });
  } finally { await session.endSession(); }
  return saved;
}
async function recordTraining(id, input, actor) {
  const completedAt = new Date(input?.completedAt);
  const expiresAt = input?.expiresAt ? new Date(input.expiresAt) : null;
  if (!Number.isInteger(input?.expectedVersion) || !/^[A-Z0-9_-]{2,60}$/i.test(String(input.courseCode || '')) ||
      typeof input.title !== 'string' || !input.title.trim() || input.title.length > 180 ||
      Number.isNaN(completedAt.getTime()) || (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt < completedAt))) {
    throw fail('WORKFORCE_TRAINING_INVALID');
  }
  const row = await load(id);
  await requirePermit(actor, 'update', row.organizationId, row.siteId);
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      saved = await Workforce.findOneAndUpdate(
        { _id: row._id, version: input.expectedVersion },
        { $push: { trainingRecords: { courseCode: input.courseCode.trim().toUpperCase(),
          title: input.title.trim(), provider: String(input.provider || '').trim().slice(0, 160),
          completedAt, expiresAt, effectiveness: 'pending' } },
          $set: { updatedBy: actor._id }, $inc: { version: 1 } },
        { new: true, runValidators: true, session }
      );
      if (!saved) throw fail('WORKFORCE_VERSION_CONFLICT', 409);
      await audit(session, saved, actor, 'training.recorded', null,
        { courseCode: input.courseCode.trim().toUpperCase(), completedAt, expiresAt }, saved.version);
    });
  } finally { await session.endSession(); }
  return saved;
}
async function assessTraining(id, trainingId, input, actor) {
  if (!validId(trainingId) || !Number.isInteger(input?.expectedVersion) ||
      !['effective', 'ineffective'].includes(input.effectiveness)) throw fail('WORKFORCE_ASSESSMENT_INVALID');
  const row = await load(id);
  await requirePermit(actor, 'assess', row.organizationId, row.siteId);
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      const current = await Workforce.findOne({ _id: row._id, version: input.expectedVersion }).session(session);
      if (!current) throw fail('WORKFORCE_VERSION_CONFLICT', 409);
      const training = current.trainingRecords.id(trainingId);
      if (!training) throw fail('WORKFORCE_TRAINING_NOT_FOUND', 404);
      training.effectiveness = input.effectiveness;
      training.assessmentNote = String(input.note || '').trim().slice(0, 1200);
      training.assessedBy = actor._id;
      training.assessedAt = new Date();
      current.updatedBy = actor._id;
      current.version += 1;
      saved = await current.save({ session });
      await audit(session, saved, actor, 'training.assessed', null,
        { trainingId: String(trainingId), effectiveness: input.effectiveness }, saved.version);
    });
  } finally { await session.endSession(); }
  return saved;
}
async function history(id, actor) {
  const row = await load(id);
  await requirePermit(actor, 'read', row.organizationId, row.siteId);
  return Event.find({ employeeId: row._id }).sort({ version: 1, occurredAt: 1 })
    .limit(200).populate('actorId', 'email').lean();
}
module.exports = { create, list, update, addCompetency, recordTraining, assessTraining, history };
