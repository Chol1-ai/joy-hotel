const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');

let gallery = [];
const mockAdminData = {
  async loadRooms() { return []; },
  async saveRooms() { return []; },
  async loadGallery() { return gallery.map((item) => ({ ...item })); },
  async saveGallery(items) {
    gallery = items.map((item) => ({ ...item }));
    return gallery;
  },
  async loadNotifications() { return []; },
  async saveNotifications() { return []; },
};

function installMock(modulePath, exports) {
  const original = require.cache[modulePath];
  const mocked = new Module(modulePath, module);
  mocked.filename = modulePath;
  mocked.loaded = true;
  mocked.exports = exports;
  require.cache[modulePath] = mocked;
  return original;
}

const bookingPath = require.resolve('../models/Booking');
const contactPath = require.resolve('../models/Contact');
const adminDataPath = require.resolve('../lib/adminData');
const originalBooking = installMock(bookingPath, {});
const originalContact = installMock(contactPath, {});
const originalAdminData = installMock(adminDataPath, mockAdminData);
const adminRoutePath = require.resolve('../routes/admin');
const originalUsername = process.env.ADMIN_USERNAME;
const originalPassword = process.env.ADMIN_PASSWORD;
process.env.ADMIN_USERNAME = 'test-admin';
process.env.ADMIN_PASSWORD = 'test-password';
delete require.cache[adminRoutePath];
const adminRouter = require('../routes/admin');
if (originalUsername === undefined) delete process.env.ADMIN_USERNAME;
else process.env.ADMIN_USERNAME = originalUsername;
if (originalPassword === undefined) delete process.env.ADMIN_PASSWORD;
else process.env.ADMIN_PASSWORD = originalPassword;

test('gallery creation, update, and deletion require admin auth and persist async data', async () => {
  gallery = [{ id: 'poolside-at-sunset', title: 'Poolside at sunset', category: 'facilities' }];

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRouter);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/admin`;
    const login = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'test-admin', password: 'test-password' }),
    });
    const cookie = login.headers.get('set-cookie').split(';')[0];

    const unauthorized = await fetch(`${baseUrl}/gallery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Garden', category: 'facilities', imageUrl: '/images/garden.jpg' }),
    });
    assert.equal(unauthorized.status, 401);

    const invalid = await fetch(`${baseUrl}/gallery`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Garden', category: 'unknown', imageUrl: '//example.com/garden.jpg' }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(gallery.length, 1);

    const created = await fetch(`${baseUrl}/gallery`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Poolside at sunset',
        category: 'facilities',
        imageUrl: '/images/pool.jpg',
        description: 'Relax beside the pool.',
      }),
    });
    assert.equal(created.status, 201);
    const { item } = await created.json();
    assert.equal(item.id, 'poolside-at-sunset-2');
    assert.equal(gallery.length, 2);

    const updated = await fetch(`${baseUrl}/gallery/${item.id}`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'spa', description: 'Updated description.' }),
    });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).item.category, 'spa');
    assert.equal(gallery[1].description, 'Updated description.');

    const deleted = await fetch(`${baseUrl}/gallery/${item.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(deleted.status, 200);
    assert.equal(gallery.length, 1);
    assert.equal(gallery[0].id, 'poolside-at-sunset');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    delete require.cache[adminRoutePath];
    if (originalBooking) require.cache[bookingPath] = originalBooking;
    else delete require.cache[bookingPath];
    if (originalContact) require.cache[contactPath] = originalContact;
    else delete require.cache[contactPath];
    if (originalAdminData) require.cache[adminDataPath] = originalAdminData;
    else delete require.cache[adminDataPath];
  }
});
