'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { User, Session } = require('../models/identity.models');

const ACCESS_TTL = process.env.ACCESS_TOKEN_TTL || '10m';
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
const ISSUER = process.env.JWT_ISSUER || 'iqdws-api';
const AUDIENCE = process.env.JWT_AUDIENCE || 'iqdws-clients';
const SECRET = process.env.JWT_SECRET;
const DUMMY_HASH_PROMISE = bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);

function hashToken(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}
function createRefreshSecret() {
  return crypto.randomBytes(48).toString('base64url');
}
function makeRefreshToken(sessionId, secret) {
  return `${sessionId}.${secret}`;
}
function parseRefreshToken(token) {
  if (typeof token !== 'string' || token.length > 256) return null;
  const splitAt = token.indexOf('.');
  if (splitAt < 1 || splitAt === token.length - 1) return null;
  return { sessionId: token.slice(0, splitAt), secret: token.slice(splitAt + 1) };
}
function publicUser(user) {
  return { id: String(user._id), email: user.email, role: user.role, passwordChangeRequired: user.passwordChangeRequired };
}
function issueAccessToken(user, sessionId) {
  return jwt.sign({ role: user.role, sid: String(sessionId) }, SECRET, {
    algorithm: 'HS256', subject: String(user._id), issuer: ISSUER,
    audience: AUDIENCE, expiresIn: ACCESS_TTL
  });
}
async function createSession(user, metadata) {
  const sessionId = new (require('mongoose').Types.ObjectId)();
  const secret = createRefreshSecret();
  const expiresAt = new Date(Date.now() + REFRESH_DAYS * 86400000);
  await Session.create({
    _id: sessionId, userId: user._id, familyId: crypto.randomUUID(),
    tokenHash: hashToken(secret), expiresAt,
    userAgent: metadata.userAgent || '', ipAddress: metadata.ipAddress || ''
  });
  return { accessToken: issueAccessToken(user, sessionId), refreshToken: makeRefreshToken(sessionId, secret), user: publicUser(user) };
}

async function login(emailInput, password, metadata = {}) {
  const email = String(emailInput || '').trim().toLowerCase();
  const user = await User.findOne({ email }).select('+passwordHash');
  const genericError = Object.assign(new Error('INVALID_CREDENTIALS'), { code: 'INVALID_CREDENTIALS', status: 401 });
  if (!user || user.status !== 'active') {
    await bcrypt.compare(String(password || ''), await DUMMY_HASH_PROMISE);
    throw genericError;
  }
  if (user.lockUntil && user.lockUntil > new Date()) {
    throw Object.assign(new Error('ACCOUNT_TEMPORARILY_LOCKED'), { code: 'ACCOUNT_TEMPORARILY_LOCKED', status: 423 });
  }

  const valid = await bcrypt.compare(String(password || ''), user.passwordHash);
  if (!valid) {
    const updated = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedLoginAttempts: 1 } }, { new: true });
    if (updated && updated.failedLoginAttempts >= 10) {
      await User.updateOne({ _id: user._id }, { $set: { lockUntil: new Date(Date.now() + 15 * 60 * 1000), failedLoginAttempts: 0 } });
    }
    throw genericError;
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  await user.save();
  return createSession(user, metadata);
}

async function refresh(refreshToken) {
  const parsed = parseRefreshToken(refreshToken);
  if (!parsed || !/^[a-f\d]{24}$/i.test(parsed.sessionId)) {
    throw Object.assign(new Error('INVALID_REFRESH_TOKEN'), { code: 'INVALID_REFRESH_TOKEN', status: 401 });
  }
  const oldHash = hashToken(parsed.secret);
  const session = await Session.findOne({ _id: parsed.sessionId, tokenHash: oldHash, revokedAt: null, expiresAt: { $gt: new Date() } }).select('+tokenHash');
  if (!session) {
    const possibleReplay = await Session.findById(parsed.sessionId).select('+usedTokenHashes');
    if (possibleReplay && !possibleReplay.revokedAt && possibleReplay.expiresAt > new Date() && possibleReplay.usedTokenHashes.includes(oldHash)) {
      await Session.updateMany({ familyId: possibleReplay.familyId, revokedAt: null }, { $set: { revokedAt: new Date() } });
    }
    throw Object.assign(new Error('INVALID_REFRESH_TOKEN'), { code: 'INVALID_REFRESH_TOKEN', status: 401 });
  }

  const user = await User.findById(session.userId);
  if (!user || user.status !== 'active') {
    await Session.updateOne({ _id: session._id }, { $set: { revokedAt: new Date() } });
    throw Object.assign(new Error('ACCOUNT_UNAVAILABLE'), { code: 'ACCOUNT_UNAVAILABLE', status: 401 });
  }

  const nextSecret = createRefreshSecret();
  const nextHash = hashToken(nextSecret);
  const rotated = await Session.findOneAndUpdate(
    { _id: session._id, tokenHash: oldHash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { tokenHash: nextHash, expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400000) }, $push: { usedTokenHashes: { $each: [oldHash], $slice: -20 } } },
    { new: true }
  );
  if (!rotated) {
    await Session.updateMany({ familyId: session.familyId, revokedAt: null }, { $set: { revokedAt: new Date() } });
    throw Object.assign(new Error('REFRESH_REPLAY_DETECTED'), { code: 'INVALID_REFRESH_TOKEN', status: 401 });
  }
  return { accessToken: issueAccessToken(user, session._id), refreshToken: makeRefreshToken(session._id, nextSecret), user: publicUser(user) };
}

async function authenticateAccessToken(token) {
  const claims = jwt.verify(token, SECRET, { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE });
  if (!claims.sub || !claims.sid) throw new Error('INVALID_TOKEN_CLAIMS');
  const [user, session] = await Promise.all([
    User.findById(claims.sub),
    Session.findOne({ _id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } })
  ]);
  if (!user || user.status !== 'active' || !session) throw new Error('SESSION_REVOKED');
  return { user, session, claims };
}

async function changePassword(userId, currentPassword, newPassword, currentSessionId) {
  if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128)
    throw Object.assign(new Error('PASSWORD_POLICY'), { status: 400, code: 'PASSWORD_POLICY' });
  const user = await User.findById(userId).select('+passwordHash');
  if (!user || user.status !== 'active')
    throw Object.assign(new Error('ACCOUNT_UNAVAILABLE'), { status: 401, code: 'ACCOUNT_UNAVAILABLE' });
  if (!await bcrypt.compare(String(currentPassword || ''), user.passwordHash))
    throw Object.assign(new Error('CURRENT_PASSWORD_INVALID'), { status: 400, code: 'CURRENT_PASSWORD_INVALID' });
  if (await bcrypt.compare(newPassword, user.passwordHash))
    throw Object.assign(new Error('PASSWORD_MUST_BE_DIFFERENT'), { status: 400, code: 'PASSWORD_MUST_BE_DIFFERENT' });

  const nextPasswordHash = await bcrypt.hash(newPassword, 12);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const update = await User.updateOne(
        { _id: user._id, status: 'active', passwordHash: user.passwordHash },
        { $set: {
          passwordHash: nextPasswordHash,
          passwordChangeRequired: false,
          failedLoginAttempts: 0,
          lockUntil: null
        } },
        { session }
      );
      if (update.modifiedCount !== 1) {
        throw Object.assign(new Error('PASSWORD_CHANGE_CONFLICT'), {
          status: 409,
          code: 'PASSWORD_CHANGE_CONFLICT'
        });
      }

      await Session.updateMany(
        { userId: user._id, _id: { $ne: currentSessionId }, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  user.passwordChangeRequired = false;
  return publicUser(user);
}

async function revokeSession(userId, sessionId) {
  await Session.updateOne({ _id: sessionId, userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}
async function revokeAllSessions(userId) {
  await Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

module.exports = { login, refresh, authenticateAccessToken, changePassword, revokeSession, revokeAllSessions, publicUser };
