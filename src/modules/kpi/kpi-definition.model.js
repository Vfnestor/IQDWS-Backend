'use strict';
const mongoose = require('mongoose');
const kpiDefinitionSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9_.-]{2,79}$/ },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 500 },
  unit: { type: String, required: true, maxlength: 24 },
  direction: { type: String, enum: ['higher_is_better', 'lower_is_better', 'informational'], required: true },
  formula: { type: mongoose.Schema.Types.Mixed, required: true },
  source: { type: String, required: true, maxlength: 160 },
  owner: { type: String, required: true, maxlength: 120 },
  version: { type: Number, required: true, default: 1, min: 1 },
  status: { type: String, enum: ['draft', 'active', 'retired'], default: 'draft' }
}, { timestamps: true, versionKey: false });
module.exports = mongoose.models.KpiDefinition || mongoose.model('KpiDefinition', kpiDefinitionSchema);
