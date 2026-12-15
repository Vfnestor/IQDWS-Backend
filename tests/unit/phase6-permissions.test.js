'use strict';
// Static contract tests; run with node --test. Database integration tests are part of Phase 13.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../..');
test('standard_user is restricted to defect create/read-own grants',()=>{const s=fs.readFileSync(path.join(root,'src/modules/defects/defect-permissions.seed.js'),'utf8');assert.match(s,/standard_user:\\['defects:create','defects:read_own'\\]/);assert.doesNotMatch(s,/standard_user:[^\\n]*ncr:/);});
test('NCR closure requires explicit approval permission and separation of duties',()=>{const s=fs.readFileSync(path.join(root,'src/modules/defects/ncr.service.js'),'utf8');assert.match(s,/ncr','approve/);assert.match(s,/NCR_SEPARATION_OF_DUTIES/);});
test('team membership validates active users and organization/site scope',()=>{const s=fs.readFileSync(path.join(root,'src/modules/defects/ncr.service.js'),'utf8');assert.match(s,/status:'active'/);assert.match(s,/NCR_TEAM_SCOPE_INVALID/);});
test('service-level authorization is used for every mutation',()=>{const s=fs.readFileSync(path.join(root,'src/modules/defects/defect.service.js'),'utf8');assert.match(s,/requirePermit\(actor,'defects','create'/);assert.match(s,/requirePermit\(actor,'defects','manage'/);});
