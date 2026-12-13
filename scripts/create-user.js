'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { User } = require('../src/models/identity.models');

async function main() {
  const { MONGODB_URI, BOOTSTRAP_USER_EMAIL, BOOTSTRAP_USER_PASSWORD } = process.env;
  const role = process.env.BOOTSTRAP_USER_ROLE || 'user';
  if (!MONGODB_URI || !BOOTSTRAP_USER_EMAIL || !BOOTSTRAP_USER_PASSWORD) throw new Error('Set MONGODB_URI, BOOTSTRAP_USER_EMAIL and BOOTSTRAP_USER_PASSWORD for this one-time operation.');
  if (!['user', 'system_admin'].includes(role)) throw new Error('BOOTSTRAP_USER_ROLE must be user or system_admin.');
  if (BOOTSTRAP_USER_PASSWORD.length < 12 || BOOTSTRAP_USER_PASSWORD.length > 128) throw new Error('Password must contain 12 to 128 characters.');
  await mongoose.connect(MONGODB_URI);
  const email = BOOTSTRAP_USER_EMAIL.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('BOOTSTRAP_USER_EMAIL is invalid.');
  const existing = await User.findOne({ email });
  if (existing) throw new Error('A user with this email already exists.');
  if (role === 'system_admin' && await User.exists({ role: 'system_admin', status: 'active' })) throw new Error('An active system administrator already exists; use the approved user-management workflow.');
  const passwordHash = await bcrypt.hash(BOOTSTRAP_USER_PASSWORD, 12);
  await User.create({ email, passwordHash, role, status: 'active', passwordChangeRequired: false });
  console.log(`Created ${role} account: ${email}. Remove bootstrap credentials from the environment now.`);
}
main().catch(error => { console.error(`Bootstrap failed: ${error.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
