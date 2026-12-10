import test from 'node:test';
import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';
import request from 'supertest';
import { createPool } from 'mysql2/promise';
import { createApp } from '../../src/app.js';
import { createBlotter } from '../../src/services/blotters.js';

const testDatabase = process.env.TEST_DB_NAME;
if (!testDatabase || !/_test$/i.test(testDatabase)) throw new Error('TEST_DB_NAME must explicitly name an isolated database ending in _test.');
if (!['127.0.0.1', 'localhost', '::1'].includes(process.env.TEST_DB_HOST || '127.0.0.1')) throw new Error('TEST_DB_HOST must be loopback; shared or remote databases are forbidden.');
setMaxListeners(30);
if (process.env.DB_NAME && process.env.DB_NAME !== testDatabase) throw new Error('DB_NAME must match TEST_DB_NAME.');
if (process.env.DB_HOST && process.env.DB_HOST !== (process.env.TEST_DB_HOST || '127.0.0.1')) throw new Error('DB_HOST must match TEST_DB_HOST.');
process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.TEST_DB_PORT || '3307';
process.env.DB_NAME = testDatabase;
process.env.DB_USER = process.env.TEST_DB_USER || 'ebarangaymo';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || 'local-demo-only';

const base = {
  incident_type: 'noise_disturbance', incident_datetime: '2025-10-05T16:30:00.000Z',
  sitio: 'Synthetic Purok 1', landmark: null, complainant_name: 'Synthetic Complainant',
  complainant_contact: null, complainant_sitio: null, complainant_resident_status: 'unknown',
  respondent_unknown: true, respondent_name: null, respondent_contact: null, respondent_sitio: null,
  respondent_resident_status: 'unknown', narrative: 'Synthetic integration test incident.', status: 'pending_lupon'
};
const origin = process.env.APP_ORIGIN || 'http://127.0.0.1:5173';
const credentials = {
  a: { username: 'demo_a', password: process.env.DEMO_PASSWORD || 'DemoOnly!2026' },
  b: { username: 'demo_b', password: process.env.DEMO_PASSWORD || 'DemoOnly!2026' }
};

async function signedIn(agent, username, password) {
  const csrf = await agent.get('/api/auth/csrf');
  if (csrf.status !== 200) throw new Error(`csrf bootstrap failed: ${csrf.status} ${JSON.stringify(csrf.body)}`);
  const login = await agent.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', csrf.body.data.csrf_token).send({ username, password });
  if (login.status !== 200) throw new Error(`login ${username} failed: ${JSON.stringify(login.body)}`);
  return login.body.data.csrf_token;
}

test('MySQL-backed API isolates tenants and converts a public report exactly once', async (t) => {
  const pool = createPool({
    host: process.env.TEST_DB_HOST || '127.0.0.1', port: Number(process.env.TEST_DB_PORT || 3307),
    database: testDatabase, user: process.env.TEST_DB_USER || 'ebarangaymo',
    password: process.env.TEST_DB_PASSWORD || 'local-demo-only', connectionLimit: 16, timezone: 'Z', dateStrings: true
  });
  const app = createApp({ pool });
  setMaxListeners(30, app);
  t.after(async () => { await app.locals.sessionStore.close(); await pool.end(); });

  const tenantA = request.agent(app);
  const tenantB = request.agent(app);
  const unauthenticatedMe = await request(app).get('/api/auth/me');
  assert.equal(unauthenticatedMe.status, 401, JSON.stringify(unauthenticatedMe.body));
  const publicMetadata = await request(app).get('/api/public/barangays/cebu-city-lahug');
  assert.equal(publicMetadata.status, 200, JSON.stringify(publicMetadata.body));
  assert.equal(publicMetadata.body.data.slug, 'cebu-city-lahug');
  assert.equal(publicMetadata.body.data.city_name, 'Cebu City');
  const unknownAccountAgent = request.agent(app);
  const unknownAccountCsrf = await unknownAccountAgent.get('/api/auth/csrf');
  const unknownAccountLogin = await unknownAccountAgent.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', unknownAccountCsrf.body.data.csrf_token).send({ username: 'synthetic_missing_user', password: 'wrong-password' });
  assert.equal(unknownAccountLogin.status, 401);
  const existingAccountAgent = request.agent(app);
  const existingAccountCsrf = await existingAccountAgent.get('/api/auth/csrf');
  const existingAccountLogin = await existingAccountAgent.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', existingAccountCsrf.body.data.csrf_token).send({ username: 'demo_a', password: 'wrong-password' });
  assert.equal(existingAccountLogin.status, 401);
  assert.deepEqual(unknownAccountLogin.body, existingAccountLogin.body);

  const csrfA = await signedIn(tenantA, credentials.a.username, credentials.a.password);
  const csrfB = await signedIn(tenantB, credentials.b.username, credentials.b.password);
  const meA = await tenantA.get('/api/auth/me');
  assert.equal(meA.status, 200);
  assert.equal(Number.isSafeInteger(meA.body.data.user.id), true);
  const sessionCookie = meA.headers['set-cookie'].find((cookie) => cookie.startsWith('ebm.sid='))?.split(';')[0];
  assert.ok(sessionCookie);
  const restartedApp = createApp({ pool });
  setMaxListeners(30, restartedApp);
  const afterRestart = await request(restartedApp).get('/api/auth/me').set('Cookie', sessionCookie);
  assert.equal(afterRestart.status, 200, JSON.stringify(afterRestart.body));
  assert.equal(afterRestart.body.data.user.id, meA.body.data.user.id);
  await restartedApp.locals.sessionStore.close();
  const [[seededA]] = await pool.execute("SELECT b.id AS barangay_id, b.code AS barangay_code, u.id AS user_id FROM barangays b JOIN users u ON u.barangay_id = b.id WHERE b.slug = 'cebu-city-lahug' AND u.username = 'demo_a'");
  assert.equal(meA.body.data.user.barangay.id, Number(seededA.barangay_id));

  const created = await tenantA.post('/api/blotters').set('Origin', origin).set('X-CSRF-Token', csrfA).send(base);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.case_id.startsWith(`BLOT-${seededA.barangay_code}-`), true);
  assert.equal(created.body.data.created_by, meA.body.data.user.id);
  assert.equal((await tenantB.get(`/api/blotters/${created.body.data.id}`)).status, 404);
  assert.equal((await tenantB.get(`/api/blotters?q=${encodeURIComponent(created.body.data.case_id)}`)).body.meta.total, 0);

  const publicReport = await request(app).post('/api/public/barangays/cebu-city-lahug/reports').set('Origin', origin).send({
    reporter_name: 'Synthetic Resident', reporter_contact: null, incident_type: 'property_dispute',
    incident_datetime: base.incident_datetime, sitio: 'Synthetic Purok 2', landmark: null,
    respondent_name: null, narrative: 'Synthetic resident report.', website: ''
  });
  assert.equal(publicReport.status, 201, JSON.stringify(publicReport.body));
  assert.match(publicReport.body.data.reference, /^RPT-/);
  assert.equal(Object.hasOwn(publicReport.body.data, 'reporter_name'), false);

  const queue = await tenantA.get('/api/resident-reports');
  const report = queue.body.data.find((item) => item.reference === publicReport.body.data.reference);
  assert.ok(report);
  const intake = { ...base, incident_type: 'property_dispute', incident_datetime: new Date('2025-10-05T16:30:00.000Z'), sitio: 'Synthetic Purok 2', narrative: 'Synthetic resident report.', landmark: null, status: 'pending_lupon', complainant_name: 'Synthetic Resident' };
  const alteredApproval = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...intake, narrative: 'Silently replaced narrative.' } });
  assert.equal(alteredApproval.status, 422, JSON.stringify(alteredApproval.body));
  const inventedRespondent = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...intake, respondent_unknown: false, respondent_name: 'Invented Person', respondent_contact: '123456789', respondent_sitio: 'Invented Home Purok', respondent_resident_status: 'resident' } });
  assert.equal(inventedRespondent.status, 422, JSON.stringify(inventedRespondent.body));
  const stillPendingAfterPartyConflict = await tenantA.get(`/api/resident-reports/${report.id}`);
  assert.equal(stillPendingAfterPartyConflict.body.data.status, 'pending_review');
  const addedUnreportedContact = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...intake, complainant_contact: '123456789' } });
  assert.equal(addedUnreportedContact.status, 422, JSON.stringify(addedUnreportedContact.body));
  const addedUnreportedHome = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...intake, complainant_sitio: 'Invented Home Purok' } });
  assert.equal(addedUnreportedHome.status, 422, JSON.stringify(addedUnreportedHome.body));
  const addedUnreportedResidency = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...intake, complainant_resident_status: 'resident' } });
  assert.equal(addedUnreportedResidency.status, 422, JSON.stringify(addedUnreportedResidency.body));
  const stillPending = await tenantA.get(`/api/resident-reports/${report.id}`);
  assert.equal(stillPending.body.data.status, 'pending_review');
  assert.equal(stillPending.body.data.original.narrative, 'Synthetic resident report.');
  const approval = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake });
  assert.equal(approval.status, 201, JSON.stringify(approval.body));
  assert.equal(approval.body.data.report.status, 'approved');
  const repeated = await tenantA.post(`/api/resident-reports/${report.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...intake, complainant_name: 'Ignored Retry' } });
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.data.blotter.id, approval.body.data.blotter.id);
  assert.equal(repeated.body.data.blotter.complainant_name, 'Synthetic Resident');

  const firstUpdate = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ status: 'settled_at_desk', expected_version: 1 });
  assert.equal(firstUpdate.status, 200, JSON.stringify(firstUpdate.body));
  assert.equal(firstUpdate.body.data.created_at, created.body.data.created_at);
  const tenant = { barangay_id: Number(seededA.barangay_id), barangay_code: seededA.barangay_code, city_id: Number(meA.body.data.user.city.id) };
  const auditSnapshot = await pool.execute('SELECT COUNT(*) AS total FROM blotters WHERE barangay_id = ?', [tenant.barangay_id]);
  const beforeFailedCreation = Number(auditSnapshot[0][0].total);
  const intakeYear = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Manila', year: 'numeric' }).format(new Date()));
  const sequenceSnapshot = await pool.execute('SELECT sequence_value FROM case_sequences WHERE barangay_id = ? AND intake_year = ?', [tenant.barangay_id, intakeYear]);
  const sequenceBeforeFailure = Number(sequenceSnapshot[0][0]?.sequence_value || 0);
  let badActor;
  try {
    await createBlotter(pool, { intake: { ...base, narrative: 'Transaction rollback synthetic case.' }, tenant, actorId: 999999999 });
  } catch (error) {
    badActor = error;
  }
  assert.ok(badActor instanceof Error);
  const [afterFailedRows] = await pool.execute('SELECT COUNT(*) AS total FROM blotters WHERE barangay_id = ?', [tenant.barangay_id]);
  assert.equal(Number(afterFailedRows[0].total), beforeFailedCreation);
  const [sequenceAfterRows] = await pool.execute('SELECT sequence_value FROM case_sequences WHERE barangay_id = ? AND intake_year = ?', [tenant.barangay_id, intakeYear]);
  assert.equal(Number(sequenceAfterRows[0]?.sequence_value || 0), sequenceBeforeFailure);

  const stale = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ status: 'referred_to_pnp', expected_version: 1 });
  assert.equal(stale.status, 409);
  const events = await tenantA.get(`/api/blotters/${created.body.data.id}/events`);
  assert.equal(events.status, 200);
  assert.equal(events.body.data.length, 2);
  assert.equal(events.body.data[1].from_status, 'pending_lupon');
  assert.equal(events.body.data[1].to_status, 'settled_at_desk');
  assert.equal(events.body.data[1].actor_id, created.body.data.created_by);
  const reportDay = '2025-10-06';
  const listedOnIncidentDay = await tenantA.get(`/api/blotters?date_from=${reportDay}&date_to=${reportDay}&q=${encodeURIComponent(created.body.data.case_id)}`);
  assert.equal(listedOnIncidentDay.body.meta.total, 1);
  const reopening = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ status: 'pending_lupon', expected_version: 2, reason: 'Synthetic follow-up review.' });
  assert.equal(reopening.status, 200, JSON.stringify(reopening.body));
  const reopenedEvents = await tenantA.get(`/api/blotters/${created.body.data.id}/events`);
  assert.equal(reopenedEvents.body.data[2].reason, 'Synthetic follow-up review.');

  const parallelCreates = await Promise.all(Array.from({ length: 12 }, () => tenantA.post('/api/blotters').set('Origin', origin).set('X-CSRF-Token', csrfA).send(base)));
  for (const response of parallelCreates) assert.equal(response.status, 201, JSON.stringify(response.body));
  const caseIds = parallelCreates.map((response) => response.body.data.case_id);
  assert.equal(new Set(caseIds).size, caseIds.length);

  const draftResponse = await tenantA.post('/api/blotters').set('Origin', origin).set('X-CSRF-Token', csrfA).send({ ...base, status: 'draft' });
  assert.equal(draftResponse.status, 201, JSON.stringify(draftResponse.body));
  assert.equal(draftResponse.body.data.submitted_at, null);
  const activeBeforeDraftSubmit = await tenantA.get('/api/blotters');
  assert.equal(activeBeforeDraftSubmit.body.data.some((row) => row.id === draftResponse.body.data.id), false);
  const draftList = await tenantA.get('/api/blotters?status=draft');
  assert.equal(draftList.body.data.some((row) => row.id === draftResponse.body.data.id), true);
  const draftSubmission = await tenantA.patch(`/api/blotters/${draftResponse.body.data.id}/status`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ status: 'pending_lupon', expected_version: 1 });
  assert.equal(draftSubmission.status, 200, JSON.stringify(draftSubmission.body));
  assert.equal(draftSubmission.body.data.case_id, draftResponse.body.data.case_id);
  assert.equal(draftSubmission.body.data.created_at, draftResponse.body.data.created_at);
  assert.notEqual(draftSubmission.body.data.submitted_at, null);

  const tenantAReportId = report.id;
  assert.equal((await tenantB.get(`/api/resident-reports/${tenantAReportId}`)).status, 404);
  assert.equal((await tenantB.get('/api/resident-reports')).body.data.some((item) => item.id === tenantAReportId), false);
  const forbiddenOrigin = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', 'https://attacker.invalid').set('X-CSRF-Token', csrfA).send({ status: 'pending_lupon', expected_version: 2, reason: 'Synthetic reason' });
  assert.equal(forbiddenOrigin.status, 403);
  const invalidSpoof = await tenantA.post('/api/blotters').set('Origin', origin).set('X-CSRF-Token', csrfA).send({ ...base, city_id: 9999 });
  assert.equal(invalidSpoof.status, 422);
  assert.equal((await tenantA.get('/api/blotters?page=1.5')).status, 422);
  assert.equal((await tenantA.get('/api/blotters?date_from=2025-02-30')).status, 422);

  const raceReportResponse = await request(app).post('/api/public/barangays/cebu-city-lahug/reports').set('Origin', origin).send({
    reporter_name: 'Synthetic Race Resident', incident_type: 'others', incident_datetime: base.incident_datetime,
    sitio: 'Synthetic Purok 3', narrative: 'Synthetic concurrent approval test.', website: ''
  });
  assert.equal(raceReportResponse.status, 201, JSON.stringify(raceReportResponse.body));
  const raceQueue = await tenantA.get('/api/resident-reports');
  const raceReport = raceQueue.body.data.find((item) => item.reference === raceReportResponse.body.data.reference);
  const approvalBody = { intake: { ...base, incident_type: 'others', incident_datetime: new Date('2025-10-05T16:30:00.000Z'), sitio: 'Synthetic Purok 3', narrative: 'Synthetic concurrent approval test.', landmark: null, complainant_name: 'Synthetic Race Resident' } };
  const raceApprovals = await Promise.all([1, 2].map(() => tenantA.post(`/api/resident-reports/${raceReport.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send(approvalBody)));
  assert.deepEqual(raceApprovals.map((response) => response.status).sort(), [200, 201]);
  assert.equal(raceApprovals[0].body.data.blotter.id, raceApprovals[1].body.data.blotter.id);

  const rejectReportResponse = await request(app).post('/api/public/barangays/cebu-city-lahug/reports').set('Origin', origin).send({
    reporter_name: 'Synthetic Rejection Resident', incident_type: 'curfew_violation', incident_datetime: base.incident_datetime,
    sitio: 'Synthetic Purok 4', narrative: 'Synthetic rejection test.', website: ''
  });
  assert.equal(rejectReportResponse.status, 201, JSON.stringify(rejectReportResponse.body));
  const rejectQueue = await tenantA.get('/api/resident-reports');
  const rejectReport = rejectQueue.body.data.find((item) => item.reference === rejectReportResponse.body.data.reference);
  const unconfirmedChange = await tenantA.post(`/api/resident-reports/${rejectReport.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: { ...base, incident_type: 'others', incident_datetime: new Date('2025-10-05T16:30:00.000Z'), sitio: 'Synthetic Purok 4', narrative: 'Altered narrative.', complainant_name: 'Synthetic Rejection Resident' } });
  assert.equal(unconfirmedChange.status, 422);
  const rejection = await tenantA.post(`/api/resident-reports/${rejectReport.id}/reject`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ reason: 'Synthetic rejection reason' });
  assert.equal(rejection.status, 200, JSON.stringify(rejection.body));
  assert.equal(rejection.body.data.status, 'rejected');
  assert.equal(rejection.body.data.rejection_reason, 'Synthetic rejection reason');
  const repeatedRejection = await tenantA.post(`/api/resident-reports/${rejectReport.id}/reject`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ reason: 'Synthetic rejection reason' });
  assert.equal(repeatedRejection.status, 200);
  assert.equal(repeatedRejection.body.data.reviewed_at, rejection.body.data.reviewed_at);

  const noCsrf = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', origin).send({ status: 'pending_lupon', expected_version: 3, reason: 'Synthetic reopening reason' });
  assert.equal(noCsrf.status, 403);
  const unauthenticatedMutation = await request(app).post('/api/blotters').set('Origin', origin).send(base);
  assert.equal(unauthenticatedMutation.status, 401, JSON.stringify(unauthenticatedMutation.body));
  const anonymousLogin = request.agent(app);
  const anonymousCsrf = await anonymousLogin.get('/api/auth/csrf');
  const missingLoginCsrf = await anonymousLogin.post('/api/auth/login').set('Origin', origin).send({ username: credentials.a.username, password: credentials.a.password });
  assert.equal(missingLoginCsrf.status, 403, JSON.stringify(missingLoginCsrf.body));
  const noStaffCsrf = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', origin).send({ status: 'pending_lupon', expected_version: 3, reason: 'Synthetic reopening reason' });
  assert.equal(noStaffCsrf.status, 403, JSON.stringify(noStaffCsrf.body));
  const attackerOrigin = await tenantA.patch(`/api/blotters/${created.body.data.id}/status`).set('Origin', 'https://attacker.invalid').set('X-CSRF-Token', csrfA).send({ status: 'pending_lupon', expected_version: 3 });
  assert.equal(attackerOrigin.status, 403, JSON.stringify(attackerOrigin.body));
  const approvedWithReportedPartyDetails = await request(app).post('/api/public/barangays/cebu-city-lahug/reports').set('Origin', origin).send({
    reporter_name: 'Synthetic Party Details Reporter', reporter_contact: '123456789', incident_type: 'property_dispute',
    incident_datetime: base.incident_datetime, sitio: 'Synthetic Purok 5', landmark: null,
    respondent_name: 'Synthetic Known Respondent', narrative: 'Synthetic report with submitted respondent.', website: ''
  });
  assert.equal(approvedWithReportedPartyDetails.status, 201, JSON.stringify(approvedWithReportedPartyDetails.body));
  const partyDetailsQueue = await tenantA.get('/api/resident-reports');
  const partyDetailsReport = partyDetailsQueue.body.data.find((item) => item.reference === approvedWithReportedPartyDetails.body.data.reference);
  const validPartyIntake = {
    ...base, incident_type: 'property_dispute', incident_datetime: new Date('2025-10-05T16:30:00.000Z'),
    sitio: 'Synthetic Purok 5', complainant_name: 'Synthetic Party Details Reporter',
    complainant_contact: '123456789', respondent_unknown: false, respondent_name: 'Synthetic Known Respondent',
    respondent_contact: null, respondent_sitio: null, narrative: 'Synthetic report with submitted respondent.',
    landmark: null, complainant_resident_status: 'unknown', respondent_resident_status: 'unknown'
  };
  const approvedPartyDetails = await tenantA.post(`/api/resident-reports/${partyDetailsReport.id}/approve`).set('Origin', origin).set('X-CSRF-Token', csrfA).send({ intake: validPartyIntake });
  assert.equal(approvedPartyDetails.status, 201, JSON.stringify(approvedPartyDetails.body));
  assert.equal(approvedPartyDetails.body.data.blotter.complainant_contact, '123456789');
  assert.equal(approvedPartyDetails.body.data.blotter.respondent_name, 'Synthetic Known Respondent');

  const overviewA = await tenantA.get('/api/overview');
  const overviewB = await tenantB.get('/api/overview');
  assert.equal(overviewA.status, 200);
  assert.equal(overviewB.status, 200);
  assert.notEqual(overviewA.body.data.total_blotters, overviewB.body.data.total_blotters);
  assert.equal(csrfB.length > 0, true);
});

async function openIsolatedApp(t) {
  const pool = createPool({
    host: process.env.TEST_DB_HOST || '127.0.0.1', port: Number(process.env.TEST_DB_PORT || 3307),
    database: testDatabase, user: process.env.TEST_DB_USER || 'ebarangaymo',
    password: process.env.TEST_DB_PASSWORD || 'local-demo-only', connectionLimit: 8, timezone: 'Z', dateStrings: true
  });
  const app = createApp({ pool });
  setMaxListeners(30, app);
  t.after(async () => { await app.locals.sessionStore.close(); await pool.end(); });
  return { app };
}

test('administrators manage tenant accounts while staff and other tenants are blocked', async (t) => {
  const { app } = await openIsolatedApp(t);
  const admin = request.agent(app);
  const adminCsrf = await signedIn(admin, credentials.a.username, credentials.a.password);
  const adminId = (await admin.get('/api/auth/me')).body.data.user.id;
  const staff = request.agent(app);
  const staffCsrf = await signedIn(staff, 'demo_a_staff', credentials.a.password);
  const otherAdmin = request.agent(app);
  const otherAdminCsrf = await signedIn(otherAdmin, credentials.b.username, credentials.b.password);
  const password = 'Synthetic-Pass-2026';
  const username = `desk.${Date.now().toString(36)}`;

  assert.equal((await staff.get('/api/accounts')).status, 403);
  assert.equal((await staff.patch('/api/barangay').set('Origin', origin).set('X-CSRF-Token', staffCsrf).send({ name: 'Staff Rename' })).status, 403);

  const created = await admin.post('/api/accounts').set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ username: ` ${username.toUpperCase()} `, display_name: 'Carmela Ybañez', role: 'staff', password });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.username, username);
  assert.equal(created.body.data.role, 'staff');
  assert.equal(Object.hasOwn(created.body.data, 'password_hash'), false);
  const accountId = created.body.data.id;
  const duplicate = await admin.post('/api/accounts').set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ username, display_name: 'Duplicate', role: 'staff', password });
  assert.equal(duplicate.status, 409, JSON.stringify(duplicate.body));

  const listed = await admin.get('/api/accounts');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.some((row) => row.id === accountId && row.is_active === true), true);
  assert.equal(listed.body.data.some((row) => Object.hasOwn(row, 'password_hash')), false);

  const newStaff = request.agent(app);
  await signedIn(newStaff, username, password);
  const newStaffMe = await newStaff.get('/api/auth/me');
  assert.equal(newStaffMe.body.data.user.role, 'staff');

  assert.equal((await otherAdmin.patch(`/api/accounts/${accountId}`).set('Origin', origin).set('X-CSRF-Token', otherAdminCsrf).send({ display_name: 'Cross Tenant' })).status, 404);
  assert.equal((await otherAdmin.post(`/api/accounts/${accountId}/password`).set('Origin', origin).set('X-CSRF-Token', otherAdminCsrf).send({ password: 'Another-Pass-2026' })).status, 404);

  const selfDemotion = await admin.patch(`/api/accounts/${adminId}`).set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ role: 'staff' });
  assert.equal(selfDemotion.status, 422, JSON.stringify(selfDemotion.body));
  assert.match(selfDemotion.body.error.fields.role, /own administrator access/);
  assert.equal((await admin.patch(`/api/accounts/${adminId}`).set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ is_active: false })).status, 422);

  const reset = await admin.post(`/api/accounts/${accountId}/password`).set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ password: 'Reset-Pass-2026' });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.deepEqual(reset.body.data, { password_reset: true });
  assert.equal((await newStaff.get('/api/auth/me')).status, 401, 'a password reset must end the existing session');
  const oldPasswordAttempt = request.agent(app);
  const oldCsrf = await oldPasswordAttempt.get('/api/auth/csrf');
  const rejected = await oldPasswordAttempt.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', oldCsrf.body.data.csrf_token).send({ username, password });
  assert.equal(rejected.status, 401, 'the previous password must no longer work');

  const deactivated = await admin.patch(`/api/accounts/${accountId}`).set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ is_active: false });
  assert.equal(deactivated.status, 200, JSON.stringify(deactivated.body));
  assert.equal(deactivated.body.data.is_active, false);
  const inactive = request.agent(app);
  const inactiveCsrf = await inactive.get('/api/auth/csrf');
  const inactiveLogin = await inactive.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', inactiveCsrf.body.data.csrf_token).send({ username, password: 'Reset-Pass-2026' });
  assert.equal(inactiveLogin.status, 401, 'deactivated accounts cannot sign in');
});

test('barangay profile is readable by staff, editable by administrators, and renames reach the session', async (t) => {
  const { app } = await openIsolatedApp(t);
  const admin = request.agent(app);
  const adminCsrf = await signedIn(admin, credentials.a.username, credentials.a.password);
  const staff = request.agent(app);
  await signedIn(staff, 'demo_a_staff', credentials.a.password);

  const profile = await staff.get('/api/barangay');
  assert.equal(profile.status, 200, JSON.stringify(profile.body));
  assert.equal(profile.body.data.slug, 'cebu-city-lahug');
  assert.equal(profile.body.data.city.name, 'Cebu City');
  assert.equal(profile.body.data.report_url.endsWith('/report/cebu-city-lahug'), true);
  assert.equal(Object.hasOwn(profile.body.data, 'city_id'), false);

  assert.equal((await admin.patch('/api/barangay').set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ code: 'HACK001' })).status, 422);
  assert.equal((await admin.patch('/api/barangay').set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ slug: 'hacked' })).status, 422);

  try {
    const renamed = await admin.patch('/api/barangay').set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ name: 'Lahug Synthetic Test', hall_address: 'Synthetic Hall Road 1', contact_number: '032 555-0100' });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.equal(renamed.body.data.name, 'Lahug Synthetic Test');
    assert.equal(renamed.body.data.hall_address, 'Synthetic Hall Road 1');
    const me = await admin.get('/api/auth/me');
    assert.equal(me.body.data.user.barangay.name, 'Lahug Synthetic Test');
    const publicView = await request(app).get('/api/public/barangays/cebu-city-lahug');
    assert.equal(publicView.body.data.name, 'Lahug Synthetic Test');
    assert.equal(publicView.body.data.contact_number, '032 555-0100');
  } finally {
    await admin.patch('/api/barangay').set('Origin', origin).set('X-CSRF-Token', adminCsrf).send({ name: 'Lahug', hall_address: null, contact_number: null });
  }
});

test('superadmins manage administrators of any barangay and cannot open barangay workspaces', async (t) => {
  const { app } = await openIsolatedApp(t);
  const superadmin = request.agent(app);
  const superCsrf = await signedIn(superadmin, 'demo_super', credentials.a.password);
  const me = await superadmin.get('/api/auth/me');
  assert.equal(me.body.data.user.role, 'superadmin');
  assert.equal(me.body.data.user.barangay, null);
  assert.equal((await superadmin.get('/api/blotters')).status, 403, 'a superadmin has no barangay workspace');
  assert.equal((await superadmin.get('/api/overview')).status, 403);
  assert.equal((await superadmin.get('/api/accounts')).status, 403);

  const admin = request.agent(app);
  await signedIn(admin, credentials.a.username, credentials.a.password);
  assert.equal((await admin.get('/api/superadmin/admins')).status, 403, 'barangay admins cannot use superadmin pages');

  const barangays = await superadmin.get('/api/superadmin/barangays');
  assert.equal(barangays.status, 200);
  const target = barangays.body.data.find((row) => row.slug === 'lapu-lapu-city-agus');
  assert.ok(target, JSON.stringify(barangays.body.data.slice(0, 3)));
  const password = 'Synthetic-Pass-2026';
  const username = `agus.${Date.now().toString(36)}`;
  const created = await superadmin.post('/api/superadmin/admins').set('Origin', origin).set('X-CSRF-Token', superCsrf).send({ barangay_id: target.id, username, display_name: 'Synthetic Agus Admin', password });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.barangay.name, target.name);
  const adminId = created.body.data.id;
  assert.equal((await superadmin.post('/api/superadmin/admins').set('Origin', origin).set('X-CSRF-Token', superCsrf).send({ barangay_id: target.id, username, display_name: 'Dup', password })).status, 409);

  const newAdmin = request.agent(app);
  await signedIn(newAdmin, username, password);
  const newMe = await newAdmin.get('/api/auth/me');
  assert.equal(newMe.body.data.user.role, 'admin');
  assert.equal(newMe.body.data.user.barangay.slug, 'lapu-lapu-city-agus');

  const staffId = (await admin.get('/api/accounts')).body.data.find((row) => row.username === 'demo_a_staff').id;
  assert.equal((await superadmin.patch(`/api/superadmin/admins/${staffId}`).set('Origin', origin).set('X-CSRF-Token', superCsrf).send({ display_name: 'Not an admin' })).status, 404, 'only administrator accounts are managed here');

  const archived = await superadmin.patch(`/api/superadmin/admins/${adminId}`).set('Origin', origin).set('X-CSRF-Token', superCsrf).send({ is_active: false });
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.equal(archived.body.data.is_active, false);
  assert.equal((await newAdmin.get('/api/auth/me')).status, 401, 'archiving ends the admin session');
  const listed = await superadmin.get('/api/superadmin/admins');
  assert.equal(listed.body.data.some((row) => row.id === adminId && row.is_active === false), true, 'archived admins stay listed, never deleted');
  const restored = await superadmin.patch(`/api/superadmin/admins/${adminId}`).set('Origin', origin).set('X-CSRF-Token', superCsrf).send({ is_active: true });
  assert.equal(restored.body.data.is_active, true);
  const reset = await superadmin.post(`/api/superadmin/admins/${adminId}/password`).set('Origin', origin).set('X-CSRF-Token', superCsrf).send({ password: 'Reset-Pass-2026' });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  await signedIn(request.agent(app), username, 'Reset-Pass-2026');
});

test('drafts can be edited with a history entry, and other records cannot', async (t) => {
  const { app } = await openIsolatedApp(t);
  const staff = request.agent(app);
  const csrf = await signedIn(staff, credentials.a.username, credentials.a.password);
  const draft = await staff.post('/api/blotters').set('Origin', origin).set('X-CSRF-Token', csrf).send({ ...base, status: 'draft' });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const { id, case_id: caseId } = draft.body.data;
  const edit = (body) => staff.patch(`/api/blotters/${id}`).set('Origin', origin).set('X-CSRF-Token', csrf).send(body);

  const unchanged = await edit({ intake: { ...base, status: 'draft' }, expected_version: 1 });
  assert.equal(unchanged.status, 200, JSON.stringify(unchanged.body));
  assert.equal(unchanged.body.data.version, 1, 'saving with no changes does not bump the version');

  const edited = await edit({ intake: { ...base, status: 'draft', sitio: 'Synthetic Purok 9', narrative: 'Corrected synthetic narrative.' }, expected_version: 1 });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.data.sitio, 'Synthetic Purok 9');
  assert.equal(edited.body.data.case_id, caseId, 'the case number never changes');
  assert.equal(edited.body.data.version, 2);
  const events = await staff.get(`/api/blotters/${id}/events`);
  const editEvent = events.body.data.find((event) => event.event_type === 'draft_edited');
  assert.ok(editEvent, JSON.stringify(events.body.data));
  assert.match(editEvent.reason, /sitio, narrative/);

  assert.equal((await edit({ intake: { ...base, status: 'draft' }, expected_version: 1 })).status, 409, 'a stale version is rejected');
  assert.equal((await edit({ intake: { ...base, status: 'pending_lupon' }, expected_version: 2 })).status, 422, 'editing cannot submit the draft');

  const submitted = await staff.patch(`/api/blotters/${id}/status`).set('Origin', origin).set('X-CSRF-Token', csrf).send({ status: 'pending_lupon', expected_version: 2 });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  const locked = await edit({ intake: { ...base, status: 'draft', sitio: 'Too late' }, expected_version: 3 });
  assert.equal(locked.status, 409, JSON.stringify(locked.body));

  const other = request.agent(app);
  const otherCsrf = await signedIn(other, credentials.b.username, credentials.b.password);
  assert.equal((await other.patch(`/api/blotters/${id}`).set('Origin', origin).set('X-CSRF-Token', otherCsrf).send({ intake: { ...base, status: 'draft' }, expected_version: 3 })).status, 404);
});

test('failed logins lock only that username, and successful logins never count', async (t) => {
  const { app } = await openIsolatedApp(t);
  for (let attempt = 0; attempt < 12; attempt += 1) await signedIn(request.agent(app), credentials.b.username, credentials.b.password);
  const attacker = request.agent(app);
  const token = (await attacker.get('/api/auth/csrf')).body.data.csrf_token;
  const statuses = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    statuses.push((await attacker.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', token).send({ username: 'demo_a_staff', password: 'wrong-password-1' })).status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses[10], 429);
  await signedIn(request.agent(app), credentials.a.username, credentials.a.password);
});

test('Lupon members are managed by admins and assigned to Pending Lupon cases only', async (t) => {
  const { app } = await openIsolatedApp(t);
  const admin = request.agent(app);
  const adminCsrf = await signedIn(admin, credentials.a.username, credentials.a.password);
  const staff = request.agent(app);
  const staffCsrf = await signedIn(staff, 'demo_a_staff', credentials.a.password);
  const other = request.agent(app);
  const otherCsrf = await signedIn(other, credentials.b.username, credentials.b.password);
  const send = (agent, csrf, method, path, body) => agent[method](`/api${path}`).set('Origin', origin).set('X-CSRF-Token', csrf).send(body);

  assert.equal((await send(staff, staffCsrf, 'post', '/lupon-members', { name: 'Kgd. Staff', schedule: 'Mon' })).status, 403);
  assert.equal((await send(admin, adminCsrf, 'post', '/lupon-members', { name: ' ', schedule: 'Mon' })).status, 422);
  const member = await send(admin, adminCsrf, 'post', '/lupon-members', { name: ' Kgd. Synthetic ', schedule: 'Mon/Wed, 8–12' });
  assert.equal(member.status, 201, JSON.stringify(member.body));
  assert.equal(member.body.data.name, 'Kgd. Synthetic');
  const memberId = member.body.data.id;
  assert.equal((await staff.get('/api/lupon-members')).body.data.some((row) => row.id === memberId), true);
  assert.equal((await other.get('/api/lupon-members')).body.data.some((row) => row.id === memberId), false);
  assert.equal((await send(other, otherCsrf, 'patch', `/lupon-members/${memberId}`, { name: 'Cross Tenant' })).status, 404);

  const created = (await send(staff, staffCsrf, 'post', '/blotters', base)).body.data;
  assert.equal(created.lupon_member, null);
  const path = `/blotters/${created.id}/lupon-member`;
  const assigned = await send(staff, staffCsrf, 'patch', path, { lupon_member_id: memberId, expected_version: 1 });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.deepEqual(assigned.body.data.lupon_member, { id: memberId, name: 'Kgd. Synthetic', schedule: 'Mon/Wed, 8–12', is_active: true });
  assert.equal(assigned.body.data.version, 2);
  const history = (await staff.get(`/api/blotters/${created.id}/events`)).body.data;
  assert.equal(history.at(-1).event_type, 'lupon_assigned');
  assert.match(history.at(-1).reason, /Kgd\. Synthetic/);

  assert.equal((await send(staff, staffCsrf, 'patch', path, { lupon_member_id: null, expected_version: 1 })).status, 409, 'stale version');
  assert.equal((await send(staff, staffCsrf, 'patch', path, { lupon_member_id: 'x', expected_version: 2 })).status, 422);
  const unchanged = await send(staff, staffCsrf, 'patch', path, { lupon_member_id: memberId, expected_version: 2 });
  assert.equal(unchanged.body.data.version, 2, 're-assigning the same member changes nothing');

  const foreign = (await send(other, otherCsrf, 'post', '/lupon-members', { name: 'Kgd. Other Barangay', schedule: 'Fri' })).body.data;
  assert.equal((await send(staff, staffCsrf, 'patch', path, { lupon_member_id: foreign.id, expected_version: 2 })).status, 422, 'another barangay\'s member');
  assert.equal((await send(other, otherCsrf, 'patch', path, { lupon_member_id: foreign.id, expected_version: 2 })).status, 404, 'another barangay\'s case');

  const cleared = await send(staff, staffCsrf, 'patch', path, { lupon_member_id: null, expected_version: 2 });
  assert.equal(cleared.body.data.lupon_member, null);
  const archived = await send(admin, adminCsrf, 'patch', `/lupon-members/${memberId}`, { is_active: false });
  assert.equal(archived.body.data.is_active, false);
  assert.equal((await send(staff, staffCsrf, 'patch', path, { lupon_member_id: memberId, expected_version: 3 })).status, 422, 'archived member');
  await send(admin, adminCsrf, 'patch', `/lupon-members/${memberId}`, { is_active: true });

  await send(staff, staffCsrf, 'patch', path, { lupon_member_id: memberId, expected_version: 3 });
  const settled = await send(staff, staffCsrf, 'patch', `/blotters/${created.id}/status`, { status: 'settled_at_desk', expected_version: 4 });
  assert.equal(settled.body.data.lupon_member.id, memberId, 'the assignment stays on the record');
  assert.equal((await send(staff, staffCsrf, 'patch', path, { lupon_member_id: null, expected_version: 5 })).status, 409, 'not Pending Lupon anymore');
});
