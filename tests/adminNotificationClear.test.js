const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');

let notifications = [];
const mockAdminData = {
  async loadNotifications() {
    return notifications;
  },
  async saveNotifications(nextNotifications) {
    notifications = nextNotifications;
  },
  async loadRooms() { return []; },
  async saveRooms() {},
  async loadGallery() { return []; },
  async saveGallery() {},
};

const adminDataPath = require.resolve('../lib/adminData');
const originalAdminData = require.cache[adminDataPath];
const mockedAdminData = new Module(adminDataPath, module);
mockedAdminData.filename = adminDataPath;
mockedAdminData.loaded = true;
mockedAdminData.exports = mockAdminData;
require.cache[adminDataPath] = mockedAdminData;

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

test('admin can clear notifications and unauthenticated requests are rejected', async () => {
  notifications = [{ id: 'notice-one' }, { id: 'notice-two' }];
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

    const unauthorized = await fetch(`${baseUrl}/notifications`, { method: 'DELETE' });
    assert.equal(unauthorized.status, 401);
    assert.equal(notifications.length, 2);

    const response = await fetch(`${baseUrl}/notifications`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).deletedCount, 2);
    assert.deepEqual(notifications, []);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    delete require.cache[adminRoutePath];
    if (originalAdminData) require.cache[adminDataPath] = originalAdminData;
    else delete require.cache[adminDataPath];
  }
});
