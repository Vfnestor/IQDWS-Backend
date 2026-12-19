'use strict';
const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  aggregateId: { type: mongoose.Schema.Types.ObjectId, ref: 'FmeaRisk', required: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  eventType: { type: String, required: true, immutable: true },
  fromStatus: { type: String, default: null, immutable: true },
  toStatus: { type: String, default: null, immutable: true },
  version: { type: Number, required: true, immutable: true },
  changes: { type: mongoose.Schema.Types.Mixed, default: {}, immutable: true },
  occurredAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false });

schema.index({ aggregateId: 1, version: 1 }, { unique: true });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  schema.pre(op, function rejectMutation() {
    throw Object.assign(new Error('FMEA_EVENT_IMMUTABLE'), { code: 'FMEA_EVENT_IMMUTABLE' });
  });
}
schema.pre('save', function rejectExistingSave() {
  if (!this.isNew) throw Object.assign(new Error('FMEA_EVENT_IMMUTABLE'), { code: 'FMEA_EVENT_IMMUTABLE' });
});
module.exports = mongoose.models.FmeaEvent || mongoose.model('FmeaEvent', schema);
