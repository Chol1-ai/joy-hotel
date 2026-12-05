const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

async function postLogin(username, password, configuredCredentials) {
  const originalUsername = process.env.ADMIN_USERNAME;
  const originalPassword = process.env.ADMIN_PASSWORD;
  const routePath = require.resolve('../routes/admin');
  const server = await new Promise((resolve) => {
    if (configuredCredentials) {
      process.env.ADMIN_USERNAME = configuredCredentials.username;
      process.env.ADMIN_PASSWORD = configuredCredentials.password;
    } else {
      delete process.env.ADMIN_USERNAME;
      delete process.env.ADMIN_PASSWORD;
    }

    delete require.cache[routePath];
    const app = express();
    app.use(express.json());
    app.use('/api/admin', require('../routes/admin'));
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    if (originalUsername === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = originalUsername;
    if (originalPassword === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = originalPassword;
    delete require.cache[routePath];
  }
}

test('admin login is unavailable when server credentials are not configured', async () => {
  const result = await postLogin('anything', 'anything');

  assert.equal(result.status, 503);
  assert.match(result.body.error, /not configured/);
});

test('admin login accepts the configured server credentials', async () => {
  const credentials = { username: 'test-admin', password: 'local-test-password' };
  const result = await postLogin(credentials.username, credentials.password, credentials);

  assert.equal(result.status, 200);
  assert.equal(result.body.message, 'Signed in successfully.');
});
