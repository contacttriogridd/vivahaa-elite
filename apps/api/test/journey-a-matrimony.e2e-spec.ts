/**
 * Journey A: a member registers, verifies email, completes and submits a profile, is approved by a
 * moderator, finds a match, sends an interest, and messages once the interest is accepted.
 */
import { activeMember, completeProfile, createStaff, createTestApp, registerCustomer, verifyEmail, type Api, type TestApp } from './helpers';

describe('Journey A: matrimony', () => {
  let t: TestApp;
  let moderator: Api;

  beforeAll(async () => {
    t = await createTestApp();
    moderator = await createStaff(t, 'STAFF', ['PROFILE_MODERATION']);
  });
  afterAll(() => t.close());

  it('needs a verified email before a profile can be submitted, then waits for moderation', async () => {
    const g = await registerCustomer(t, { gender: 'MALE' });
    expect(g.user.role).toBe('CUSTOMER');

    await expect(completeProfile(g.api, 'MALE')).rejects.toThrow(/submit failed 403/);

    await verifyEmail(t, g.api, g.email);
    const s = await g.api.post('/profiles/me/submit');
    expect([200, 201]).toContain(s.status);
    const me = await g.api.get('/profiles/me');
    expect(me.body.status).toBe('PENDING_REVIEW');

    // Not discoverable and cannot browse until approved.
    const search = await g.api.get('/matches/search');
    expect(search.status).toBe(403);
    expect(search.body.code).toBe('PROFILE_NOT_ACTIVE');

    const queue = await moderator.get('/admin/moderation/profiles?status=PENDING_REVIEW');
    expect(queue.body.items.map((p: { id: string }) => p.id)).toContain(me.body.id);
  });

  it('runs search, privacy-safe profile view, interest, acceptance and messaging end to end', async () => {
    const groom = await activeMember(t, moderator, 'MALE');
    const bride = await activeMember(t, moderator, 'FEMALE');

    // Search finds the bride; results carry no contact details.
    const search = await groom.api.get('/matches/search?pageSize=48');
    expect(search.status).toBe(200);
    const codes = search.body.items.map((c: { profileCode: string }) => c.profileCode);
    expect(codes).toContain(bride.profile.profileCode);
    const raw = JSON.stringify(search.body);
    expect(raw).not.toContain(bride.email);

    // Full profile view: age, never date of birth; no email, mobile or family phone numbers.
    const view = await groom.api.get(`/profiles/${bride.profile.profileCode}`);
    expect(view.status).toBe(200);
    const viewRaw = JSON.stringify(view.body);
    expect(viewRaw).not.toContain(bride.email);
    expect(viewRaw).not.toContain('9876543210');
    expect(viewRaw).not.toContain('1997-03-12');

    // Explainable compatibility, with its disclaimer.
    const comp = await groom.api.get(`/matches/${bride.profile.id}/compatibility`);
    expect(comp.status).toBe(200);
    expect(typeof comp.body.score === 'number' || comp.body.score === null).toBe(true);
    expect(comp.body.disclaimer).toBeTruthy();

    // Messaging is gated on an accepted interest for free members.
    const early = await groom.api.post('/conversations', { profileId: bride.profile.id });
    expect(early.status).toBe(403);

    const sent = await groom.api.post('/interests', { toProfileId: bride.profile.id, message: 'Our families would like to connect.' });
    expect(sent.status).toBe(201);
    const dup = await groom.api.post('/interests', { toProfileId: bride.profile.id });
    expect(dup.status).toBe(409);

    const received = await bride.api.get('/interests/received');
    const interest = received.body.items.find((i: { id: string; profile?: { profileCode: string } }) => JSON.stringify(i).includes(groom.profile.profileCode));
    expect(interest).toBeTruthy();
    const accepted = await bride.api.post(`/interests/${interest.id}/accept`);
    expect([200, 201]).toContain(accepted.status);

    const conv = await groom.api.post('/conversations', { profileId: bride.profile.id });
    expect([200, 201]).toContain(conv.status);
    const msg = await groom.api.post(`/conversations/${conv.body.id}/messages`, { body: 'Vanakkam! Shall our parents speak this weekend?' });
    expect([200, 201]).toContain(msg.status);
    const thread = await bride.api.get(`/conversations/${conv.body.id}/messages`);
    expect(JSON.stringify(thread.body)).toContain('Shall our parents speak');

    // Contact details stay out of free-text messages' neighbours: no staff endpoint exposes conversations.
    const staffRead = await moderator.get(`/admin/conversations/${conv.body.id}`);
    expect(staffRead.status).toBe(404);
  });

  it('blocking hides both members from each other and stops messaging', async () => {
    const a = await activeMember(t, moderator, 'MALE');
    const b = await activeMember(t, moderator, 'FEMALE');
    const block = await b.api.post(`/blocks/${a.profile.id}`);
    expect([200, 201]).toContain(block.status);

    const view = await a.api.get(`/profiles/${b.profile.profileCode}`);
    expect([403, 404]).toContain(view.status);
    const search = await a.api.get('/matches/search?pageSize=48');
    expect(search.body.items.map((c: { profileCode: string }) => c.profileCode)).not.toContain(b.profile.profileCode);
    const interest = await a.api.post('/interests', { toProfileId: b.profile.id });
    expect(interest.status).toBeGreaterThanOrEqual(400);
  });

  it('rejects phone numbers and emails typed into free-text profile fields', async () => {
    const m = await registerCustomer(t, { gender: 'FEMALE' });
    const r = await m.api.put('/profiles/me/sections/lifestyle', { foodPreference: 'VEGETARIAN', aboutMe: 'Call me on 98765 43210 anytime' });
    expect(r.status).toBe(400);
    expect(r.body.fieldErrors?.aboutMe).toBeTruthy();
  });
});
