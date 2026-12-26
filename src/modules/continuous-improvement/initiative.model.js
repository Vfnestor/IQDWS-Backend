'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, trim: true, uppercase: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 180 },
  problem: { type: String, required: true, trim: true, maxlength: 4000 },
  proposedSolution: { type: String, required: true, trim: true, maxlength: 4000 },
  category: { type: String, enum: ['quality', 'cost', 'delivery', 'safety', 'productivity', 'environment', 'other'], required: true },
  expectedBenefit: { type: String, required: true, trim: true, maxlength: 1200 },
  estimatedCost: { type: Number, min: 0, default: 0 },
  actualBenefit: { type: String, trim: true, maxlength: 1200, default: '' },
  implementationEvidence: { type: String, trim: true, maxlength: 4000, default: '' },
  status: { type: String, enum: ['submitted', 'under_review', 'approved', 'rejected', 'in_progress', 'implemented', 'verified'], default: 'submitted', index: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  verifiedAt: { type: Date, default: null },
  version: { type: Number, default: 1, min: 1 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, versionKey: false });
schema.index({ organizationId: 1, siteId: 1, createdAt: -1 });
module.exports = mongoose.models.ImprovementInitiative || mongoose.model('ImprovementInitiative', schema);
