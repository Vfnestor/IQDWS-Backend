'use strict';
const mongoose = require('mongoose');

const fmeaSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, immutable: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  process: { type: String, required: true, trim: true, maxlength: 120 },
  operation: { type: String, required: true, trim: true, maxlength: 160 },
  failureMode: { type: String, required: true, trim: true, maxlength: 500 },
  effect: { type: String, required: true, trim: true, maxlength: 1000 },
  cause: { type: String, required: true, trim: true, maxlength: 1000 },
  controlsPrevention: { type: String, default: '', trim: true, maxlength: 1000 },
  controlsDetection: { type: String, default: '', trim: true, maxlength: 1000 },
  severity: { type: Number, required: true, min: 1, max: 10 },
  occurrence: { type: Number, required: true, min: 1, max: 10 },
  detection: { type: Number, required: true, min: 1, max: 10 },
  rpn: { type: Number, required: true, min: 1, max: 1000 },
  recommendedAction: { type: String, default: '', trim: true, maxlength: 2000 },
  actionOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  dueDate: { type: Date, default: null },
  status: {
    type: String,
    enum: ['draft', 'in_review', 'action_planned', 'implemented', 'verified', 'approved'],
    default: 'draft',
    index: true
  },
  residualSeverity: { type: Number, min: 1, max: 10, default: null },
  residualOccurrence: { type: Number, min: 1, max: 10, default: null },
  residualDetection: { type: Number, min: 1, max: 10, default: null },
  residualRpn: { type: Number, min: 1, max: 1000, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });

fmeaSchema.index({ organizationId: 1, siteId: 1, process: 1, status: 1 });
module.exports = mongoose.models.FmeaRisk || mongoose.model('FmeaRisk', fmeaSchema);
