'use strict';

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'system_admin'], required: true, default: 'user' },
  status: { type: String, enum: ['active', 'disabled'], default: 'active', index: true },
  passwordChangeRequired: { type: Boolean, default: false },
  failedLoginAttempts: { type: Number, default: 0, min: 0 },
  lockUntil: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null }
}, { timestamps: true, versionKey: false });

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  familyId: { type: String, required: true, index: true },
  tokenHash: { type: String, required: true, select: false },
  usedTokenHashes: { type: [String], default: [], select: false },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null, index: true },
  userAgent: { type: String, maxlength: 512, default: '' },
  ipAddress: { type: String, maxlength: 64, default: '' }
}, { timestamps: true, versionKey: false });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

module.exports = {
  User: mongoose.models.User || mongoose.model('User', userSchema),
  Session: mongoose.models.Session || mongoose.model('Session', sessionSchema)
};
