'use strict';

const mongoose = require('mongoose');

const organizationSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 32 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  tenantKey: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 64 },
  status: { type: String, enum: ['active', 'disabled'], default: 'active', index: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.Organization || mongoose.model('Organization', organizationSchema);
