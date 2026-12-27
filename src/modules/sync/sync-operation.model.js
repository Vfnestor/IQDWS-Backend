'use strict';
const mongoose = require('mongoose');

const { ObjectId, Mixed } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
  userId: { type: ObjectId, ref: 'User', required: true, immutable: true },
  idempotencyKey: { type: String, required: true, immutable: true, maxlength: 36 },
  method: { type: String, required: true, immutable: true, maxlength: 10 },
  route: { type: String, required: true, immutable: true, maxlength: 300 },
  requestHash: { type: String, required: true, immutable: true, maxlength: 64 },
  status: { type: String, enum: ['processing', 'succeeded', 'failed', 'unknown'], default: 'processing' },
  responseStatus: { type: Number, default: null },
  responseBody: { type: Mixed, default: null },
  errorCode: { type: String, default: null, maxlength: 100 },
  organizationId: { type: ObjectId, ref: 'Organization', default: null },
  siteId: { type: String, default: null, maxlength: 24 },
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null },
  resolution: { type: Mixed, default: null }
}, { timestamps: true, versionKey: false });

// Records are intentionally kept without TTL: expiring a key would allow a very old
// offline queue to execute the same operation twice.
schema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.models.SyncOperation || mongoose.model('SyncOperation', schema);
