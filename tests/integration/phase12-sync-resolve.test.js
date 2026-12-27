'use strict';
// Real MongoDB rollback test. Runs only when MONGODB_TEST_URI points to a replica set.
// It works in its own throwaway database and drops only that database.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const uri = process.env.MONGODB_TEST_URI;

test('sync resolution against a MongoDB replica set', { skip: uri ? false : 'MONGODB_TEST_URI is not set' }, async t => {
  const mongoose = require('mongoose');
  const Operation = require('../../src/modules/sync/sync-operation.model');
  const Audit = require('../../src/modules/administration/admin-audit.model');
  const { createSyncService } = require('../../src/modules/sync/sync.service');
  await mongoose.connect(uri, { dbName: `iqdws_test_${crypto.randomBytes(6).toString('hex')}`, serverSelectionTimeoutMS: 10000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Operation.init();
  await Audit.init();

  const service = createSyncService({ Model: Operation, Audit });
  const input = { decision: 'applied', note: 'verified in database' };
  const createUnknown = () => Operation.create({
    userId: new mongoose.Types.ObjectId(), idempotencyKey: crypto.randomUUID(), method: 'POST',
    route: '/api/v1/defects', requestHash: 'x'.repeat(64), status: 'unknown'
  });

  await t.test('audit validation failure rolls the status change back', async () => {
    const row = await createUnknown();
    // An invalid actor id makes the real AdminAudit insert fail after the update.
    await assert.rejects(service.resolve(String(row._id), input, { _id: 'not-an-object-id' }),
      error => error.name === 'ValidationError' && error.status !== 503);
    const stored = await Operation.findById(row._id).lean();
    assert.equal(stored.status, 'unknown');
    assert.equal(stored.resolution, null);
    assert.equal(await Audit.countDocuments({ resourceId: String(row._id) }), 0);
  });

  await t.test('success writes both once; a second resolution is rejected', async () => {
    const row = await createUnknown();
    const actor = { _id: new mongoose.Types.ObjectId() };
    await service.resolve(String(row._id), input, actor);
    assert.equal((await Operation.findById(row._id).lean()).status, 'succeeded');
    await assert.rejects(service.resolve(String(row._id), input, actor), { code: 'SYNC_NOT_RESOLVABLE', status: 409 });
    assert.equal(await Audit.countDocuments({ resourceId: String(row._id) }), 1);
  });

  await t.test('concurrent resolutions produce one winner and one audit record', async () => {
    const row = await createUnknown();
    const attempt = () => service.resolve(String(row._id), input, { _id: new mongoose.Types.ObjectId() });
    const results = await Promise.allSettled([attempt(), attempt()]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.find(result => result.status === 'rejected').reason.code, 'SYNC_NOT_RESOLVABLE');
    assert.equal(await Audit.countDocuments({ resourceId: String(row._id) }), 1);
  });
});
