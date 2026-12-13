'use strict';

function sameId(left, right) {
  if (left == null || right == null) return left == null && right == null;
  return String(left) === String(right);
}

function hasActiveEquivalentAssignment(assignments, candidate) {
  return (assignments || []).some(item =>
    item.status === 'active' &&
    sameId(item.roleId?._id || item.roleId, candidate.roleId) &&
    item.scopeType === candidate.scopeType &&
    sameId(item.organizationId, candidate.organizationId) &&
    sameId(item.siteId, candidate.siteId)
  );
}

module.exports = { hasActiveEquivalentAssignment };
