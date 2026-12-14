'use strict';
const mongoose = require('mongoose');
const observationSchema = new mongoose.Schema({
  definitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'KpiDefinition', required: true, index: true },
  definitionVersion: { type: Number, required: true, min: 1 },
  scopeType: { type: String, enum: ['global', 'organization', 'site'], required: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', default: null },
  periodStart: { type: Date, required: true }, periodEnd: { type: Date, required: true },
  value: { type: Number, required: true }, baseline: { type: Number, default: null }, target: { type: Number, default: null },
  sourceRef: { type: String, required: true, maxlength: 256 }, sourceSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  calculationVersion: { type: String, required: true, maxlength: 40 }, recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, versionKey: false });
observationSchema.index({ definitionId: 1, scopeType: 1, organizationId: 1, siteId: 1, periodStart: 1, periodEnd: 1 }, { unique: true });
observationSchema.index({ periodEnd: -1, definitionId: 1 });
module.exports = mongoose.models.KpiObservation || mongoose.model('KpiObservation', observationSchema);
