'use strict';

const mongoose = require('mongoose');

const menuDefinitionSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, immutable: true, lowercase: true, match: /^[a-z][a-z0-9_-]{1,63}$/ },
  label: { type: String, required: true, trim: true, maxlength: 100 },
  route: { type: String, required: true, trim: true, maxlength: 160 },
  requiredPermission: { type: String, required: true, trim: true, maxlength: 120 },
  sortOrder: { type: Number, required: true, min: 0, max: 10000 },
  enabled: { type: Boolean, default: true }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.MenuDefinition || mongoose.model('MenuDefinition', menuDefinitionSchema);
