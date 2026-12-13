'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const auth = require('../services/auth.service');
const { authenticateAccessToken } = require('../services/auth.service');

async function authenticate(request, response, next) {
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(request.get('authorization') || '');
  if (!match) return response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } });
  try { request.auth = await authenticateAccessToken(match[1]); return next(); }
  catch { return response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Authentication required' } }); }
}

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts' } } });
const refreshLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });

router.post('/login', loginLimiter, async (request, response, next) => {
  try {
    const { email, password } = request.body || {};
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length > 128) {
      return response.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Email and password are required' } });
    }
    return response.status(200).json(await auth.login(email, password, { userAgent: request.get('user-agent'), ipAddress: request.ip }));
  } catch (error) { return next(error); }
});

router.post('/refresh', refreshLimiter, async (request, response, next) => {
  try {
    const { refreshToken } = request.body || {};
    if (typeof refreshToken !== 'string' || refreshToken.length > 256) return response.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Refresh token is required' } });
    return response.status(200).json(await auth.refresh(refreshToken));
  } catch (error) { return next(error); }
});

router.post('/change-password', authenticate, async (request, response, next) => {
  try {
    const { currentPassword, newPassword } = request.body || {};
    const user = await auth.changePassword(request.auth.user._id, currentPassword, newPassword, request.auth.session._id);
    return response.json({ user });
  } catch (error) { return next(error); }
});

router.get('/me', authenticate, (request, response) => response.json({ user: auth.publicUser(request.auth.user) }));
router.post('/logout', authenticate, async (request, response) => {
  await auth.revokeSession(request.auth.user._id, request.auth.session._id);
  return response.status(204).end();
});
router.post('/logout-all', authenticate, async (request, response) => {
  await auth.revokeAllSessions(request.auth.user._id);
  return response.status(204).end();
});

module.exports = router;
