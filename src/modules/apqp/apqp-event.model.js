'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  aggregateType: { type: String, enum: ['apqp', 'ppap', 'ecr'], required: true, immutable: true },
  aggregateId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true, index: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, immutable: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, immutable: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  action: { type: String, required: true, immutable: true },
  fromStatus: { type: String, default: null, immutable: true },
  toStatus: { type: String, default: null, immutable: true },
  version: { type: Number, required: true, immutable: true },
  details: { type: mongoose.Schema.Types.Mixed, default: {}, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false, strict: 'throw' });
schema.index({ aggregateType: 1, aggregateId: 1, version: 1 }, { unique: true });
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne', 'findOneAndReplace', 'bulkWrite']) schema.pre(operation, function () { throw Object.assign(new Error('APQP_EVENT_IMMUTABLE'), { code: 'APQP_EVENT_IMMUTABLE', status: 409 }); });
schema.pre('save', function () { if (!this.isNew) throw Object.assign(new Error('APQP_EVENT_IMMUTABLE'), { code: 'APQP_EVENT_IMMUTABLE', status: 409 }); });
module.exports = mongoose.models.ApqpEvent || mongoose.model('ApqpEvent', schema);
