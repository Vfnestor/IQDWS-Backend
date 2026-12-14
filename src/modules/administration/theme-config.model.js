'use strict';

const mongoose = require('mongoose');

const themeConfigSchema = new mongoose.Schema({
  scope: { type: String, required: true, unique: true, enum: ['global'] },
  brandName: { type: String, required: true, trim: true, maxlength: 80, default: 'IQDWS' },
  primaryColor: { type: String, required: true, match: /^#[0-9A-Fa-f]{6}$/, default: '#174A78' },
  accentColor: { type: String, required: true, match: /^#[0-9A-Fa-f]{6}$/, default: '#0F766E' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.ThemeConfig || mongoose.model('ThemeConfig', themeConfigSchema);
