'use strict';

const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9_]{2,63}$/ },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 500 },
  permissions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Permission' }],
  scopeTypes: [{ type: String, enum: ['global', 'organization', 'site'] }],
  version: { type: Number, default: 1, min: 1 },
  status: { type: String, enum: ['active', 'disabled'], default: 'active' },
  isSystem: { type: Boolean, default: false }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.Role || mongoose.model('Role', roleSchema);
