'use strict';

const mongoose = require('mongoose');
const Organization = require('./organization.model');
const Site = require('./site.model');
const { assertCanManageOrganization } = require('../identity/scope-guard');

async function createOrganization(input) {
  const code = String(input.code || '').trim().toUpperCase();
  const name = String(input.name || '').trim();
  const tenantKey = String(input.tenantKey || '').trim().toLowerCase();
  if (!/^[A-Z0-9_-]{2,32}$/.test(code) || !name || name.length > 160 ||
      !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(tenantKey)) {
    throw Object.assign(new Error('INVALID_ORGANIZATION'), { status: 400, code: 'INVALID_ORGANIZATION' });
  }
  return Organization.create({ code, name, tenantKey });
}

/**
 * Creating a Site is an organization-level operation. A site-scoped grant must
 * never authorize creation of another Site, even if the caller supplies an
 * arbitrary siteId in the request body to satisfy the route policy check.
 */
async function createSite(input, actor) {
  if (!mongoose.isValidObjectId(input.organizationId)) {
    throw Object.assign(new Error('ORGANIZATION_REQUIRED'), { status: 400, code: 'ORGANIZATION_REQUIRED' });
  }
  const organization = await Organization.findOne({ _id: input.organizationId, status: 'active' });
  if (!organization) throw Object.assign(new Error('ORGANIZATION_NOT_FOUND'), { status: 404, code: 'ORGANIZATION_NOT_FOUND' });

  // Fail closed: only system/global or organization-scoped administrators may create Sites.
  assertCanManageOrganization(actor, organization._id);

  if (input.parentSiteId) {
    if (!mongoose.isValidObjectId(input.parentSiteId)) {
      throw Object.assign(new Error('PARENT_SITE_SCOPE_INVALID'), { status: 400, code: 'PARENT_SITE_SCOPE_INVALID' });
    }
    const parent = await Site.findOne({ _id: input.parentSiteId, organizationId: organization._id, status: 'active' });
    if (!parent) throw Object.assign(new Error('PARENT_SITE_SCOPE_INVALID'), { status: 400, code: 'PARENT_SITE_SCOPE_INVALID' });
  }
  const allowedTypes = ['plant', 'factory', 'line', 'workstation', 'office', 'warehouse'];
  const code = String(input.code || '').trim();
  const name = String(input.name || '').trim();
  if (!allowedTypes.includes(input.type) || !code || code.length > 32 || !name || name.length > 160) {
    throw Object.assign(new Error('INVALID_SITE'), { status: 400, code: 'INVALID_SITE' });
  }
  return Site.create({
    organizationId: organization._id, code, name,
    type: input.type, parentSiteId: input.parentSiteId || null
  });
}

async function listSites(organizationId) {
  if (!mongoose.isValidObjectId(organizationId)) {
    throw Object.assign(new Error('ORGANIZATION_REQUIRED'), { status: 400, code: 'ORGANIZATION_REQUIRED' });
  }
  return Site.find({ organizationId, status: 'active' }).sort({ code: 1 }).lean();
}

module.exports = { createOrganization, createSite, listSites };
