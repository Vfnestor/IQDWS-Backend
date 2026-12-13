'use strict';

const mongoose = require('mongoose');

const permissionSchema = new mongoose.Schema({
  resource: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
  action: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 250 }
}, { timestamps: true, versionKey: false });

permissionSchema.index({ resource: 1, action: 1 }, { unique: true });

module.exports = mongoose.models.Permission || mongoose.model('Permission', permissionSchema);
