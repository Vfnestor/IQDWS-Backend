'use strict';
const mongoose = require('mongoose');
const gateSchema = new mongoose.Schema({
  code: { type: String, required: true, enum: ['planning','product_design','process_design','validation','launch'] },
  status: { type: String, enum: ['not_started','in_progress','passed','blocked'], default: 'not_started' },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  dueDate: { type: Date, default: null },
  evidence: { type: String, default: '', maxlength: 3000 },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null }
}, { _id: false });
const schema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, immutable: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, immutable: true, index: true },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, immutable: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 180 },
  productCode: { type: String, required: true, trim: true, maxlength: 80 },
  customer: { type: String, default: '', trim: true, maxlength: 180 },
  targetLaunchDate: { type: Date, default: null },
  status: { type: String, enum: ['draft','active','on_hold','completed','cancelled'], default: 'draft', index: true },
  gates: { type: [gateSchema], default: () => ['planning','product_design','process_design','validation','launch'].map(code => ({ code })) },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  version: { type: Number, default: 1, min: 1 }
}, { timestamps: true, versionKey: false });
schema.index({ organizationId: 1, siteId: 1, status: 1, updatedAt: -1 });
module.exports = mongoose.models.ApqpProject || mongoose.model('ApqpProject', schema);
