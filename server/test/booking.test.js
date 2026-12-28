const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createTestPool } = require('./helpers/testPool');
const { seedDatabase } = require('../src/db/seed');
const { createApp } = require('../src/app');

async function jsonFetch(url, options = {}) {
  const { headers = {}, ...restOptions } = options;
  const res = await fetch(url, {
    ...restOptions,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Appointment Booking & Management System API (PostgreSQL)', () => {
  let testDb;
  let server;
  let baseUrl;

  beforeEach(async () => {
    testDb = await createTestPool();
    await seedDatabase(testDb.pool);
    const { app } = createApp({ pool: testDb.pool, serveClient: false, clientOrigin: true });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    await testDb.close();
  });

  async function login(email, password = 'Password123!') {
    const { status, data } = await jsonFetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    assert.equal(status, 200);
    return data;
  }

  it('enforces role-based authorization across customer, provider, and admin endpoints', async () => {
    const adminReject = await jsonFetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sneaky Admin',
        email: 'sneaky@test.dev',
        password: 'Password123!',
        role: 'admin',
      }),
    });
    assert.equal(adminReject.status, 403);

    const customer = await login('customer@appointflow.dev');
    const provider = await login('maya@appointflow.dev');
    const admin = await login('admin@appointflow.dev');

    // Customer cannot access provider service creation or admin overview
    const custService = await jsonFetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customer.token}` },
      body: JSON.stringify({ name: 'Hack', durationMinutes: 30, priceCents: 1000 }),
    });
    assert.equal(custService.status, 403);

    const provAdmin = await jsonFetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${provider.token}` },
    });
    assert.equal(provAdmin.status, 403);

    const adminOk = await jsonFetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    assert.equal(adminOk.status, 200);
    assert.ok(adminOk.data.overview.users.total_users >= 5);
  });

  it('prevents concurrent double booking of the same slot using PostgreSQL transactions & constraints', async () => {
    const cust1 = await login('customer@appointflow.dev');
    const cust2 = await login('priya@appointflow.dev');

    const providersRes = await jsonFetch(`${baseUrl}/api/providers`);
    const maya = providersRes.data.providers.find((p) => p.email === 'maya@appointflow.dev');
    assert.ok(maya);

    const detailRes = await jsonFetch(`${baseUrl}/api/providers/${maya.id}`);
    const serviceId = detailRes.data.services[0].id;
    const slotId = detailRes.data.availableSlots[0].id;

    // Simulate two customers attempting to book the exact same slot simultaneously
    const [r1, r2] = await Promise.all([
      jsonFetch(`${baseUrl}/api/appointments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cust1.token}` },
        body: JSON.stringify({ slotId, serviceId, notes: 'Customer 1' }),
      }),
      jsonFetch(`${baseUrl}/api/appointments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cust2.token}` },
        body: JSON.stringify({ slotId, serviceId, notes: 'Customer 2' }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
  });

  it('supports booking, status tracking, rescheduling, cancellation, history, and email logs', async () => {
    const cust = await login('customer@appointflow.dev');
    const prov = await login('maya@appointflow.dev');

    const providersRes = await jsonFetch(`${baseUrl}/api/providers`);
    const maya = providersRes.data.providers.find((p) => p.email === 'maya@appointflow.dev');
    const detailRes = await jsonFetch(`${baseUrl}/api/providers/${maya.id}`);

    const serviceId = detailRes.data.services[0].id;
    const slotA = detailRes.data.availableSlots[0];
    const slotB = detailRes.data.availableSlots[1];

    // 1. Book slot A
    const bookRes = await jsonFetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cust.token}` },
      body: JSON.stringify({ slotId: slotA.id, serviceId, notes: 'Initial request' }),
    });
    assert.equal(bookRes.status, 201);
    const apptId = bookRes.data.appointment.id;

    // 2. Provider confirms
    const confirmRes = await jsonFetch(`${baseUrl}/api/appointments/${apptId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${prov.token}` },
      body: JSON.stringify({ status: 'confirmed' }),
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.appointment.status, 'confirmed');

    // 3. Customer reschedules to slot B
    const reschedRes = await jsonFetch(`${baseUrl}/api/appointments/${apptId}/reschedule`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${cust.token}` },
      body: JSON.stringify({ newSlotId: slotB.id }),
    });
    assert.equal(reschedRes.status, 200);
    assert.equal(reschedRes.data.appointment.slotId, slotB.id);

    // Slot A should now be available again
    const afterSlots = await jsonFetch(`${baseUrl}/api/slots?providerId=${maya.id}`);
    assert.ok(afterSlots.data.slots.some((s) => s.id === slotA.id));
    assert.ok(!afterSlots.data.slots.some((s) => s.id === slotB.id));

    // 4. Customer cancels
    const cancelRes = await jsonFetch(`${baseUrl}/api/appointments/${apptId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${cust.token}` },
      body: JSON.stringify({ status: 'cancelled', reason: 'Schedule conflict' }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.appointment.status, 'cancelled');

    // 5. History timeline captures all transitions
    const historyRes = await jsonFetch(`${baseUrl}/api/appointments/${apptId}/history`, {
      headers: { Authorization: `Bearer ${cust.token}` },
    });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.data.history.length, 4);
    assert.deepEqual(
      historyRes.data.history.map((h) => h.action),
      ['created', 'status_updated', 'rescheduled', 'status_updated']
    );

    // 6. Email notification logs exist for customer
    const notifRes = await jsonFetch(`${baseUrl}/api/notifications/mine`, {
      headers: { Authorization: `Bearer ${cust.token}` },
    });
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.data.notifications.length >= 4);
  });

  it('allows providers to manage services and bulk-generate recurring slots', async () => {
    const prov = await login('marcus@appointflow.dev');

    const svcRes = await jsonFetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${prov.token}` },
      body: JSON.stringify({
        name: 'Pitch Deck Clinic',
        description: 'Review investor deck slides.',
        category: 'Coaching',
        durationMinutes: 45,
        priceCents: 12000,
      }),
    });
    assert.equal(svcRes.status, 201);
    assert.equal(svcRes.data.service.name, 'Pitch Deck Clinic');

    const futureDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const bulkRes = await jsonFetch(`${baseUrl}/api/slots/bulk`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${prov.token}` },
      body: JSON.stringify({
        startDate: futureDate,
        endDate: futureDate,
        dailyStartHour: 10,
        dailyEndHour: 12,
        slotDurationMinutes: 60,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      }),
    });
    assert.equal(bulkRes.status, 201);
    assert.equal(bulkRes.data.createdCount, 2);
  });
});
