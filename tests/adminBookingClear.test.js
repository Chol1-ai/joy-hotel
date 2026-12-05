const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');

let bookings = [];
let rooms = [];
const mockBooking = {
  find() {
    return { lean: async () => bookings.map((booking) => ({ ...booking })) };
  },
  async deleteMany(filter) {
    const ids = new Set(filter._id.$in.map(String));
    const before = bookings.length;
    bookings = bookings.filter((booking) => !ids.has(String(booking._id)));
    return { deletedCount: before - bookings.length };
  },
};
const mockAdminData = {
  async loadRooms() {
    return rooms.map((room) => ({ ...room, roomNumbers: [...room.roomNumbers] }));
  },
  async saveRooms(nextRooms) {
    rooms = nextRooms.map((room) => ({ ...room, roomNumbers: [...room.roomNumbers] }));
  },
  async loadGallery() { return []; },
  async saveGallery() { return []; },
  async loadNotifications() { return []; },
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
const originalBooking = installMock(bookingPath, mockBooking);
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

test('clearing bookings restores assigned rooms and requires admin authentication', async () => {
  bookings = [
    { _id: 'booking-one', status: 'confirmed', assignedRoomNumbers: ['Deluxe Room: Room 101'] },
    { _id: 'booking-two', status: 'cancelled', assignedRoomNumbers: ['Deluxe Room: Room 102'] },
  ];
  rooms = [{
    id: 'deluxe',
    name: 'Deluxe Room',
    availableCount: 2,
    roomNumbers: ['103', '104'],
    status: 'available',
  }];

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

    const unauthorized = await fetch(`${baseUrl}/bookings`, { method: 'DELETE' });
    assert.equal(unauthorized.status, 401);
    assert.equal(bookings.length, 2);

    const response = await fetch(`${baseUrl}/bookings`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      message: 'Bookings cleared.',
      deletedCount: 2,
      restoredRoomNumbers: 2,
    });
    assert.equal(bookings.length, 0);
    assert.equal(rooms[0].availableCount, 4);
    assert.deepEqual(rooms[0].roomNumbers, ['103', '104', '101', '102']);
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
