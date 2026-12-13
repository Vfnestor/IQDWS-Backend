'use strict';

const { authenticateAccessToken } = require('../services/auth.service');
const { evaluatePrincipal } = require('../modules/identity/policy.engine');

async function authenticate(request, response, next) {
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(request.get('authorization') || '');
  if (!match) return response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } });
  try {
    request.auth = await authenticateAccessToken(match[1]);
    return next();
  } catch {
    return response.status(401).json({ error: { code: 'INVALID_SESSION', message: 'Authentication required' } });
  }
}

function requirePasswordChange(request, response, next) {
  if (request.auth?.user?.passwordChangeRequired) {
    return response.status(403).json({ error: { code: 'PASSWORD_CHANGE_REQUIRED', message: 'Change your password before continuing' } });
  }
  return next();
}

function authorize(resource, action, resolveContext = request => ({
  organizationId: request.params.organizationId || request.body?.organizationId || request.auth.user.organizationId,
  siteId: request.params.siteId || request.body?.siteId
})) {
  return async (request, response, next) => {
    try {
      const context = resolveContext(request);
      const resolvedAction = typeof action === 'function' ? action(request) : action;
      if (!resolvedAction) return response.status(400).json({ error: { code: 'INVALID_ACTION', message: 'Invalid authorization action' } });
      const allowed = await evaluatePrincipal(request.auth?.user, resource, resolvedAction, context);
      if (!allowed) return response.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permission or scope' } });
      return next();
    } catch (error) { return next(error); }
  };
}

module.exports = { authenticate, authorize, requirePasswordChange };
