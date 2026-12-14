'use strict';

const mongoose = require('mongoose');

const adminAuditSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  action: { type: String, required: true, immutable: true, maxlength: 100 },
  resource: { type: String, required: true, immutable: true, maxlength: 100 },
  resourceId: { type: String, default: null, immutable: true, maxlength: 128 },
  before: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  after: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  requestId: { type: String, default: null, immutable: true, maxlength: 128 },
  ipAddress: { type: String, default: '', immutable: true, maxlength: 64 }
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

adminAuditSchema.index({ createdAt: -1 });
adminAuditSchema.index({ resource: 1, resourceId: 1, createdAt: -1 });

module.exports = mongoose.models.AdminAudit || mongoose.model('AdminAudit', adminAuditSchema);
