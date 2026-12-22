'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, immutable: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, immutable: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, immutable: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 180 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  reason: { type: String, required: true, trim: true, maxlength: 2000 },
  impact: { type: String, required: true, trim: true, maxlength: 3000 },
  affectedItems: [{ type: String, trim: true, maxlength: 100 }],
  changeType: { type: String, enum: ['product','process','material','software','document'], required: true },
  status: { type: String, enum: ['draft','submitted','in_review','approved','rejected','implemented','verified','cancelled'], default: 'draft', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decisionComment: { type: String, default: '', maxlength: 3000 },
  implementedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  implementedAt: { type: Date, default: null },
  implementationEvidence: { type: String, default: '', maxlength: 3000 },
  implementationComment: { type: String, default: '', maxlength: 3000 },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedAt: { type: Date, default: null },
  verificationEvidence: { type: String, default: '', maxlength: 3000 },
  verificationComment: { type: String, default: '', maxlength: 3000 },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });
schema.index({ organizationId: 1, siteId: 1, status: 1, updatedAt: -1 });
module.exports = mongoose.models.EngineeringChange || mongoose.model('EngineeringChange', schema);
