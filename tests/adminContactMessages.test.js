const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');

const contacts = [];
const mockContact = {
  async deleteMany() {
    const deletedCount = contacts.length;
    contacts.length = 0;
    return { deletedCount };
  },
  async findByIdAndDelete(id) {
    const index = contacts.findIndex((contact) => contact._id === id);
    return index < 0 ? null : contacts.splice(index, 1)[0];
  },
};

const contactModulePath = require.resolve('../models/Contact');
const originalContactModule = require.cache[contactModulePath];
const mockContactModule = new Module(contactModulePath, module);
mockContactModule.filename = contactModulePath;
mockContactModule.loaded = true;
mockContactModule.exports = mockContact;
require.cache[contactModulePath] = mockContactModule;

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

async function withAuthenticatedApi(callback) {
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
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    await callback(baseUrl, cookie);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test('admin can delete individual contact messages and clear the remaining messages', async () => {
  contacts.splice(0, contacts.length, { _id: 'contact-one' }, { _id: 'contact-two' });

  await withAuthenticatedApi(async (baseUrl, cookie) => {
    const deleted = await fetch(`${baseUrl}/contacts/contact-one`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(deleted.status, 200);
    assert.equal(contacts.length, 1);

    const cleared = await fetch(`${baseUrl}/contacts`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).deletedCount, 1);
    assert.equal(contacts.length, 0);

    const unauthorized = await fetch(`${baseUrl}/contacts`, { method: 'DELETE' });
    assert.equal(unauthorized.status, 401);
  });

  delete require.cache[adminRoutePath];
  if (originalContactModule) require.cache[contactModulePath] = originalContactModule;
  else delete require.cache[contactModulePath];
});
