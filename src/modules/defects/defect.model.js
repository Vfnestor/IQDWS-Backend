'use strict';
const mongoose = require('mongoose');
const defectSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, immutable: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, enum: ['process', 'product', 'material', 'equipment', 'documentation', 'other'], required: true },
  severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], required: true },
  status: { type: String, enum: ['open', 'under_review', 'contained', 'ncr_open', 'closed'], default: 'open', index: true },
  productionLine: { type: String, trim: true, maxlength: 80, default: '' },
  productCode: { type: String, trim: true, maxlength: 80, default: '' },
  lotNumber: { type: String, trim: true, maxlength: 80, default: '' },
  quantityAffected: { type: Number, min: 0, default: 0 },
  containment: { type: String, trim: true, maxlength: 3000, default: '' },
  containmentAt: { type: Date, default: null },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  closedAt: { type: Date, default: null },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });
defectSchema.index({ organizationId: 1, siteId: 1, createdAt: -1 });
defectSchema.index({ siteId: 1, status: 1, severity: 1 });
module.exports = mongoose.models.Defect || mongoose.model('Defect', defectSchema);
