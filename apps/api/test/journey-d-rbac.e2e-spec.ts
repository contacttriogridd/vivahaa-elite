/**
 * Journey D: access control and privacy. Nobody can grant themselves admin rights, staff see only
 * what their permissions allow (and their reads are audited), and private files need signed links.
 */
import request from 'supertest';
import { activeMember, createStaff, createTestApp, mobile, PASSWORD, pngImage, registerCustomer, unique, type Api, type TestApp } from './helpers';

describe('Journey D: roles, permissions and privacy', () => {
  let t: TestApp;
  let superAdmin: Api;
  let moderator: Api;

  beforeAll(async () => {
    t = await createTestApp();
    superAdmin = await createStaff(t, 'SUPER_ADMIN');
    moderator = await createStaff(t, 'STAFF', ['PROFILE_MODERATION']);
  });
  afterAll(() => t.close());

  it('ignores any role sent at registration and keeps members out of admin and business portals', async () => {
    const email = `${unique('sneaky')}@example.test`;
    const api = await t.client();
    const r = await api.post('/auth/register/customer', {
      fullName: 'Sneaky User', email, mobile: mobile(), password: PASSWORD, gender: 'MALE', acceptTerms: true, role: 'SUPER_ADMIN', permissions: ['STAFF_MANAGEMENT'],
    });
    expect(r.status).toBe(201);
    expect(r.body.user.role).toBe('CUSTOMER');
    const row = await t.prisma.user.findUniqueOrThrow({ where: { email }, include: { staffPermissions: true } });
    expect(row.role).toBe('CUSTOMER');
    expect(row.staffPermissions).toHaveLength(0);

    for (const url of ['/admin/overview', '/admin/staff', '/admin/audit', '/admin/reports', '/business/me', '/dealer/overview']) {
      expect([url, (await api.get(url)).status]).toEqual([url, 403]);
    }
    const vendor = await api.post('/auth/register/vendor', {
      businessName: 'Role Test', ownerName: 'X', email: `${unique('v')}@example.test`, phone: mobile(), password: PASSWORD, categorySlugs: ['dj'], city: 'Erode', acceptTerms: true, role: 'SUPER_ADMIN',
    });
    expect(vendor.body.user.role).toBe('VENDOR');
  });

  it('scopes staff to their permissions; only a super admin manages staff', async () => {
    expect((await moderator.get('/admin/moderation/queue')).status).toBe(200);
    for (const url of ['/admin/payments', '/admin/customers', '/admin/audit', '/admin/settings', '/admin/staff', '/admin/reports/payments']) {
      expect([url, (await moderator.get(url)).status]).toEqual([url, 403]);
    }

    // Even a staff member holding every permission cannot create staff.
    const allPerms = await createStaff(t, 'STAFF', ['CUSTOMERS', 'PAYMENTS', 'AUDIT', 'SETTINGS', 'REPORTS', 'SUPPORT']);
    const attempt = await allPerms.post('/admin/staff', { fullName: 'New Hire', email: `${unique('hire')}@example.test`, employeeCode: 'EMP01', permissions: ['PAYMENTS'] });
    expect(attempt.status).toBe(403);

    const hireEmail = `${unique('hire')}@example.test`;
    const created = await superAdmin.post('/admin/staff', { fullName: 'New Hire', email: hireEmail, employeeCode: unique('E').slice(0, 12), permissions: ['SUPPORT'] });
    expect(created.status).toBe(201);
    const hire = await t.prisma.user.findUniqueOrThrow({ where: { email: hireEmail }, include: { staffPermissions: true } });
    expect(hire.role).toBe('STAFF');
    expect(hire.passwordHash).toBeNull(); // sets their own password through "Forgot password"
    expect(hire.staffPermissions.map((p) => p.permission)).toEqual(['SUPPORT']);
    // Setup instructions are queued for email delivery (the sender runs as a background job).
    const queued = await t.prisma.notificationDelivery.findFirst({ where: { channel: 'EMAIL', userId: hire.id } });
    expect(queued).toBeTruthy();

    const me = await t.prisma.user.findFirstOrThrow({ where: { role: 'SUPER_ADMIN' } });
    const self = await superAdmin.put(`/admin/staff/${me.id}/permissions`, { permissions: [], reason: 'Trying to change myself' });
    expect(self.status).toBe(403);
    const changed = await superAdmin.put(`/admin/staff/${hire.id}/permissions`, { permissions: ['SUPPORT', 'CONTENT'], reason: 'Covering content desk' });
    expect(changed.status).toBe(200);
    const log = await superAdmin.get('/admin/audit?pageSize=50');
    expect(log.status).toBe(200);
    expect(JSON.stringify(log.body)).toContain(hire.id);
  });

  it('requires a session and a CSRF token for changes', async () => {
    const anon = await t.client();
    expect((await anon.get('/profiles/me')).status).toBe(401);
    expect((await anon.post('/support/tickets', { category: 'OTHER', subject: 'Hi', message: 'Anonymous message here' })).status).toBe(401);

    const m = await registerCustomer(t, { gender: 'FEMALE' });
    const noCsrf = await m.api.agent.post('/api/v1/support/tickets').send({ category: 'OTHER', subject: 'Help', message: 'Missing CSRF header test' });
    expect(noCsrf.status).toBe(403);
    const wrongCsrf = await m.api.agent.post('/api/v1/support/tickets').set('x-csrf-token', 'forged').send({ category: 'OTHER', subject: 'Help', message: 'Wrong CSRF header test' });
    expect(wrongCsrf.status).toBe(403);
    const ok = await m.api.post('/support/tickets', { category: 'OTHER', subject: 'Help', message: 'With the CSRF header this works' });
    expect(ok.status).toBe(201);

    // Another member cannot read or reply to it.
    const other = await registerCustomer(t, { gender: 'MALE' });
    expect((await other.api.get(`/support/tickets/${ok.body.id}`)).status).toBe(404);
    expect((await other.api.post(`/support/tickets/${ok.body.id}/messages`, { body: 'Intrusion' })).status).toBe(404);
  });

  it('serves private photos only through signed links, and only approved photos to other members', async () => {
    const bride = await activeMember(t, moderator, 'FEMALE');
    const groom = await activeMember(t, moderator, 'MALE');
    const up = await bride.api.upload('/profiles/me/photos', await pngImage(), 'me.png');
    expect(up.status).toBe(201);
    expect(up.body.moderationStatus).toBe('PENDING');
    const signed: string = up.body.url;
    expect(signed).toMatch(/^\/api\/v1\/files\/[^/?]+\?exp=\d+&sig=/);
    const fileId = signed.split('/').pop()!.split('?')[0];

    const http = request(t.app.getHttpServer());
    expect((await http.get(`/api/v1/files/public/${fileId}`)).status).toBe(404);
    expect((await http.get(signed)).status).toBe(200);
    expect((await http.get(signed.replace(/sig=[^&]+/, 'sig=0000'))).status).toBe(403);
    expect((await http.get(`/api/v1/files/${fileId}`)).status).toBe(403);
    const stored = await t.prisma.storedFile.findUniqueOrThrow({ where: { id: fileId } });
    expect(stored.visibility).not.toBe('PUBLIC');

    // Pending photos are never shown to other members.
    const before = await groom.api.get(`/profiles/${bride.profile.profileCode}`);
    expect(JSON.stringify(before.body)).not.toContain(fileId);
    const approve = await moderator.post(`/admin/moderation/photos/${up.body.id}/decision`, { decision: 'APPROVE' });
    expect([200, 201]).toContain(approve.status);

    // Default photo visibility is MEMBERS: paid members, or after an accepted interest. A free viewer sees a lock.
    const locked = await groom.api.get(`/profiles/${bride.profile.profileCode}`);
    expect(locked.body.profile.photosLocked).toBe(true);
    expect(locked.body.profile.photoCount).toBe(1);
    expect(JSON.stringify(locked.body)).not.toContain(fileId);

    const sent = await groom.api.post('/interests', { toProfileId: bride.profile.id });
    expect(sent.status).toBe(201);
    expect([200, 201]).toContain((await bride.api.post(`/interests/${sent.body.id}/accept`)).status);
    const after = await groom.api.get(`/profiles/${bride.profile.profileCode}`);
    expect(after.body.profile.photosLocked).toBe(false);
    const raw = JSON.stringify(after.body.profile.photos);
    expect(raw).toContain(fileId);
    expect(raw).toContain('sig=');
    expect(raw).not.toContain('/files/public/');
  });

  it('audits staff reads of member records and cuts off a suspended member at once', async () => {
    const support = await createStaff(t, 'STAFF', ['CUSTOMERS']);
    const m = await registerCustomer(t, { gender: 'MALE' });
    const view = await support.get(`/admin/customers/${m.user.id}`);
    expect(view.status).toBe(200);
    expect(JSON.stringify(view.body)).not.toContain('passwordHash');
    const audit = await t.prisma.adminAuditLog.findFirst({ where: { action: 'VIEWED_CUSTOMER', entityId: m.user.id } });
    expect(audit).toBeTruthy();

    expect((await m.api.get('/profiles/me')).status).toBe(200);
    const s = await support.post(`/admin/customers/${m.user.id}/suspend`, { reason: 'Reported for harassment' });
    expect([200, 201]).toContain(s.status);
    expect((await m.api.get('/profiles/me')).status).toBe(401);
    const login = await (await t.client()).post('/auth/login', { email: m.email, password: PASSWORD });
    expect(login.status).toBeGreaterThanOrEqual(400);
  });

  it('exports a member’s own data without secrets or other people’s contact details', async () => {
    const a = await activeMember(t, moderator, 'MALE');
    const b = await activeMember(t, moderator, 'FEMALE');
    await a.api.post('/interests', { toProfileId: b.profile.id });
    const r = await a.api.get('/account/data-export');
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('attachment');
    const text = r.text;
    expect(text).toContain(a.email);
    expect(text).not.toMatch(/passwordHash|tokenHash|codeHash/);
    expect(text).not.toContain(b.email);
    expect(text).toContain(b.profile.profileCode);
  });
});
