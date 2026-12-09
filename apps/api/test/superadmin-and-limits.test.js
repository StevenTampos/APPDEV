import test from 'node:test';
import assert from 'node:assert/strict';
import { createFailureLimiter } from '../src/rate-limit.js';
import { requireSuperadmin, requireTenant } from '../src/http.js';
import { validateAdminUpdate, validateNewAdmin } from '../src/validation.js';

test('failure limiter blocks only after repeated failures and resets on success or expiry', () => {
  let now = 0;
  const limiter = createFailureLimiter({ limit: 3, clock: () => now });
  const key = '1.2.3.4|demo_a';
  limiter.fail(key); limiter.fail(key);
  assert.equal(limiter.blocked(key), false);
  limiter.fail(key);
  assert.equal(limiter.blocked(key), true);
  assert.equal(limiter.blocked('1.2.3.4|someone_else'), false, 'other usernames on the same IP stay open');
  limiter.clear(key);
  assert.equal(limiter.blocked(key), false, 'a successful login clears the count');
  limiter.fail(key); limiter.fail(key); limiter.fail(key);
  now += 15 * 60 * 1000;
  assert.equal(limiter.blocked(key), false, 'the window expires');
});

function run(middleware, user) {
  let result;
  middleware({ session: user === undefined ? {} : { user } }, {}, (error) => { result = error; });
  return result;
}

test('tenant and superadmin guards separate the two kinds of accounts', () => {
  const staff = { id: 1, role: 'staff', barangay_id: 5 };
  const superadmin = { id: 2, role: 'superadmin', barangay_id: null };
  assert.equal(run(requireTenant, undefined).status, 401);
  assert.equal(run(requireTenant, staff), undefined);
  assert.equal(run(requireTenant, superadmin).status, 403);
  assert.equal(run(requireSuperadmin, undefined).status, 401);
  assert.equal(run(requireSuperadmin, { ...staff, role: 'admin' }).status, 403);
  assert.equal(run(requireSuperadmin, superadmin), undefined);
});

test('new admin needs a barangay and valid account fields, and cannot pick a role', () => {
  const good = { barangay_id: 7, username: ' New.Admin ', display_name: ' New Admin ', password: 'correct-horse-1' };
  assert.deepEqual(validateNewAdmin(good), { ok: true, value: { barangay_id: 7, username: 'new.admin', display_name: 'New Admin', role: 'admin', password: 'correct-horse-1' } });
  const bad = validateNewAdmin({ ...good, barangay_id: '7', role: 'superadmin', password: 'short' });
  assert.equal(bad.ok, false);
  assert.ok(bad.fields.barangay_id);
  assert.ok(bad.fields.role);
  assert.ok(bad.fields.password);
});

test('admin update allows only name and archive state', () => {
  assert.equal(validateAdminUpdate({ is_active: false }).ok, true);
  assert.equal(validateAdminUpdate({ display_name: 'Renamed' }).ok, true);
  assert.equal(validateAdminUpdate({ role: 'staff' }).ok, false);
  assert.equal(validateAdminUpdate({ barangay_id: 3 }).ok, false);
});
