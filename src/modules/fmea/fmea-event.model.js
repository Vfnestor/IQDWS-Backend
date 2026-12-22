'use strict';
const mongoose = require('mongoose');

const immutableError = () => Object.assign(new Error('FMEA_EVENT_IMMUTABLE'), {
  code: 'FMEA_EVENT_IMMUTABLE', status: 409
});

const schema = new mongoose.Schema({
  aggregateId: { type: mongoose.Schema.Types.ObjectId, ref: 'FmeaRisk', required: true, immutable: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, immutable: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, immutable: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  eventType: { type: String, required: true, immutable: true },
  fromStatus: { type: String, default: null, immutable: true },
  toStatus: { type: String, default: null, immutable: true },
  version: { type: Number, required: true, immutable: true },
  changes: { type: mongoose.Schema.Types.Mixed, default: {}, immutable: true },
  occurredAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false, strict: 'throw' });

schema.index({ aggregateId:  1, version: 1 }, { unique: true });

// Events are append-only. Reject query mutations, replacements and bulk writes.
for (const operation of [
  'updateOne', 'updateMany', 'findOneAndUpdate',
  'deleteOne', 'deleteMany', 'findOneAndDelete',
  'replaceOne', 'findOneAndReplace'
]) {
  schema.pre(operation, function rejectMutation() { throw immutableError(); });
}
schema.pre('bulkWrite', function rejectBulkMutation() { throw immutableError(); });
schema.pre('save', function rejectExistingSave() {
  if (!this.isNew) throw immutableError();
});

module.exports = mongoose.models.FmeaEvent || mongoose.model('FmeaEvent', schema);
