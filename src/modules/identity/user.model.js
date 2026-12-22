'use strict';

const mongoose = require('mongoose');

const roleAssignmentSchema = new mongoose.Schema({
  roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', required: true },
  scopeType: { type: String, enum: ['global', 'organization', 'site'], required: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
  siteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', default: null },
  status: { type: String, enum: ['active', 'revoked'], default: 'active' },
  grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  grantedAt: { type: Date, default: Date.now }
}, { _id: true });

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'system_admin'], required: true, default: 'user' },
  status: { type: String, enum: ['active', 'disabled'], default: 'active', index: true },
  passwordChangeRequired: { type: Boolean, default: false },
  failedLoginAttempts: { type: Number, default: 0, min: 0 },
  lockUntil: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
  siteIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Site' }],
  roleAssignments: { type: [roleAssignmentSchema], default: [] },
  // null = legacy role-derived module access; [] = explicitly no Desktop modules.
  moduleAccess: { type: [String], default: null, validate: { validator: values => values == null || values.every(v => /^[a-z][a-z0-9_-]{1,39}$/.test(v)), message: 'MODULE_ACCESS_INVALID' } }
}, { timestamps: true, versionKey: false });

userSchema.index({ organizationId: 1, email: 1 }, { unique: false });
userSchema.index({ 'roleAssignments.roleId': 1, 'roleAssignments.status': 1 });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
