'use strict';

const mongoose = require('mongoose');

const siteSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  code: { type: String, required: true, uppercase: true, trim: true, maxlength: 32 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  type: { type: String, enum: ['plant', 'factory', 'line', 'workstation', 'office', 'warehouse'], required: true },
  parentSiteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', default: null },
  status: { type: String, enum: ['active', 'disabled'], default: 'active', index: true }
}, { timestamps: true, versionKey: false });

siteSchema.index({ organizationId: 1, code: 1 }, { unique: true });

module.exports = mongoose.models.Site || mongoose.model('Site', siteSchema);
