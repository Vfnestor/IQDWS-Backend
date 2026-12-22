'use strict';
const mongoose = require('mongoose');
const documentSchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, maxlength: 40 },
  reference: { type: String, required: true, trim: true, maxlength: 500 },
  verified: { type: Boolean, default: false },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedAt: { type: Date, default: null },
  verificationComment: { type: String, default: '', maxlength: 3000 }
}, { _id: true });
const schema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, immutable: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, immutable: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, immutable: true, index: true },
  apqpProjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'ApqpProject', required: true, immutable: true, index: true },
  productCode: { type: String, required: true, trim: true, maxlength: 80 },
  level: { type: Number, required: true, min: 1, max: 5 },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  documents: { type: [documentSchema], default: [] },
  status: { type: String, enum: ['draft','submitted','under_review','approved','rejected','interim'], default: 'draft', index: true },
  reviewComment: { type: String, default: '', maxlength: 3000 },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });
schema.index({ organizationId: 1, siteId: 1, status: 1, updatedAt: -1 });
module.exports = mongoose.models.PpapSubmission || mongoose.model('PpapSubmission', schema);
