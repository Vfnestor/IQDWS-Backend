'use strict';
const { STALE_MS } = require('../../middlewares/idempotency');

function fail(code, status = 400) { return Object.assign(new Error(code), { code, status }); }

const NO_TRANSACTION_CODES = new Set([20, 303]);
const NO_TRANSACTION_NAMES = new Set(['IllegalOperation', 'CommandNotSupported']);
const NO_TRANSACTION_MESSAGES = /Transaction numbers are only allowed on a replica set member or mongos|Transactions are not supported|Current topology does not support sessions|does not support (sessions|transactions|retryable writes)/i;

// Drivers may wrap the server error, so the known wrapper fields are inspected too.
function isTransactionUnsupported(error, seen = new Set()) {
  if (!error || typeof error !== 'object' || seen.has(error) || error.name === 'ValidationError') return false;
  seen.add(error);
  if (NO_TRANSACTION_CODES.has(error.code) || NO_TRANSACTION_NAMES.has(error.codeName) ||
    NO_TRANSACTION_MESSAGES.test(String(error.message || ''))) return true;
  return [error.cause, error.originalError, error.errorResponse, error.reason]
    .some(nested => isTransactionUnsupported(nested, seen));
}

function createSyncService({ Model, Audit, now = () => new Date() } = {}) {
  const model = () => Model || require('./sync-operation.model');
  const audit = () => Audit || require('../administration/admin-audit.model');
  const staleBefore = () => new Date(now().getTime() - STALE_MS);
  const effective = row => row.status === 'processing' && new Date(row.startedAt) < staleBefore() ? 'unknown' : row.status;

  async function status(userId, key) {
    if (typeof key !== 'string' || !/^[0-9a-f-]{36}$/i.test(key)) throw fail('IDEMPOTENCY_KEY_INVALID');
    const row = await model().findOne({ userId, idempotencyKey: key.toLowerCase() }).lean();
    if (!row) return { status: 'not_found' };
    return { status: effective(row), errorCode: row.errorCode || null, response: row.responseBody || null };
  }

  async function list({ status: filter, limit, before } = {}) {
    const query = {};
    if (filter === 'attention') {
      query.$or = [{ status: { $in: ['failed', 'unknown'] } }, { status: 'processing', startedAt: { $lt: staleBefore() } }];
    } else if (filter) {
      if (!['processing', 'succeeded', 'failed', 'unknown'].includes(filter)) throw fail('SYNC_STATUS_INVALID');
      query.status = filter;
    }
    if (before) {
      const date = new Date(before);
      if (Number.isNaN(date.getTime())) throw fail('SYNC_CURSOR_INVALID');
      query.createdAt = { $lt: date };
    }
    const rows = await model().find(query).sort({ createdAt: -1, _id: -1 })
      .limit(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)).populate('userId', 'email').lean();
    return rows.map(row => ({
      id: String(row._id), user: row.userId?.email || 'unknown', method: row.method, route: row.route,
      status: effective(row), errorCode: row.errorCode || null, siteId: row.siteId || null,
      createdAt: row.createdAt, completedAt: row.completedAt, resolution: row.resolution || null
    }));
  }

  // The administrator states what really happened after checking the business data.
  async function resolve(id, input, actor, request = {}) {
    const note = typeof input?.note === 'string' ? input.note.trim() : '';
    if (!/^[a-f\d]{24}$/i.test(id) || !['applied', 'not_applied'].includes(input?.decision) || note.length < 5 || note.length > 500) {
      throw fail('SYNC_RESOLUTION_INVALID');
    }
    const applied = input.decision === 'applied';
    const Operation = model();
    const AuditModel = audit();
    let session;
    let result;
    try {
      session = await Operation.db.startSession();
      // The driver may run this callback again after a transient error; it must stay repeatable.
      await session.withTransaction(async () => {
        const row = await Operation.findOneAndUpdate(
          { _id: id, $or: [{ status: 'unknown' }, { status: 'processing', startedAt: { $lt: staleBefore() } }] },
          { $set: {
            status: applied ? 'succeeded' : 'failed', responseStatus: applied ? 200 : 409,
            responseBody: applied ? { resolved: {} } : null,
            errorCode: applied ? null : 'RESOLVED_NOT_APPLIED', completedAt: now(),
            resolution: { by: String(actor._id), at: now(), decision: input.decision, note }
          } },
          { new: true, session }
        );
        if (!row) throw fail('SYNC_NOT_RESOLVABLE', 409);
        await AuditModel.create([{
          actorId: actor._id, action: 'sync_operation.resolved', resource: 'sync_operation', resourceId: id,
          after: { decision: input.decision, note }, ipAddress: request.ip || ''
        }], { session });
        result = { id, status: row.status };
      });
    } catch (error) {
      if (isTransactionUnsupported(error)) {
        throw Object.assign(fail('SYNC_TRANSACTIONS_UNAVAILABLE', 503), { cause: error });
      }
      throw error;
    } finally {
      // A cleanup failure must not turn a committed resolution into a reported error.
      if (session) await session.endSession().catch(error => console.error('Sync session cleanup error:', error.name));
    }
    return result;
  }

  return { status, list, resolve };
}

module.exports = { ...createSyncService(), createSyncService };
