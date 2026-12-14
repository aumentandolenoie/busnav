const test = require('node:test');
const assert = require('node:assert');
const D = require('../deviazioni.js');

const data = {
  version: 1, updatedAt: '2026-11-25T15:00:00+00:00',
  communications: [
    { number: 656, date: '2026-11-23', status: 'sostituita', replacedBy: 665,
      windows: [{ from: '2026-11-24T20:30', to: '2026-11-25T05:30' }], detours: [] },
    { number: 665, date: '2026-11-25', status: 'valida', replaces: [656], title: 'Chiusura raccordo Marco Polo',
      windows: [{ from: '2026-11-25T20:30', to: '2026-11-26T05:30' }, { from: '2026-11-26T20:30', to: '2026-11-27T05:30' },
        { from: '2026-11-27T20:30', to: '2026-11-28T05:30' }],
      detours: [{ route: 665135, base: 135 }, { route: 665132, base: 132 }] },
  ],
  routes: [
    // Padova → Aeroporto: detoured stretch from 31 to 43 km of 44 km.
    { id: 665135, base: 135, communication: 665, leaveAtM: 31000, rejoinAtM: 43000, baseLengthM: 44000, points: [] },
    // Aeroporto → Padova: detoured stretch in the first 13 km.
    { id: 665132, base: 132, communication: 665, leaveAtM: 300, rejoinAtM: 13000, baseLengthM: 45600, points: [] },
    // A route of a replaced communication is never used.
    { id: 656135, base: 135, communication: 656, leaveAtM: 0, rejoinAtM: 44000, baseLengthM: 44000, points: [] },
  ],
};
const at = (d, hm) => new Date(2026, 10, d, ...hm.split(':').map(Number));

test('trip on the detoured stretch inside a window uses the detour', () => {
  const f = D.forTrip(data, 135, at(25, '20:30'), at(25, '21:30'));
  assert.equal(f.route.id, 665135);
  assert.equal(f.communication.number, 665);
});

test('detour only when the bus reaches the closure inside the window (±5 min)', () => {
  // Padova → Aeroporto, 45 min: the detour starts 31/44 of the way, about 32 min after departure.
  assert.equal(D.forTrip(data, 135, at(25, '19:42'), at(25, '20:27')), null); // there at 20:14
  assert.equal(D.forTrip(data, 135, at(25, '19:30'), at(25, '20:15')), null); // P008, there at 20:02
  assert.equal(D.forTrip(data, 135, at(25, '19:55'), at(25, '20:40')).route.id, 665135); // there at 20:27
  // Aeroporto → Padova: the detour starts right after departure.
  assert.equal(D.forTrip(data, 132, at(25, '19:50'), at(25, '20:35')), null);
  assert.equal(D.forTrip(data, 132, at(25, '20:30'), at(25, '21:15')).route.id, 665132);
});

test('a trip ending before the window keeps the normal route', () => {
  assert.equal(D.forTrip(data, 135, at(25, '18:30'), at(25, '19:30')), null);
});

test('airport trip at 05:20 is on the stretch before 05:30, at 05:40 it is not', () => {
  assert.equal(D.forTrip(data, 132, at(26, '05:20'), at(26, '06:20')).route.id, 665132);
  assert.equal(D.forTrip(data, 132, at(26, '05:45'), at(26, '06:45')), null);
});

test('replaced communication is never active, even inside its own window', () => {
  // 24 Nov night: only the cancelled n.656 covered it.
  assert.equal(D.forTrip(data, 135, at(24, '21:00'), at(24, '22:00')), null);
});

test('other GPX are untouched', () => {
  assert.equal(D.forTrip(data, 133, at(25, '21:00'), at(25, '22:00')), null);
});

test('manual trip from now, with the timetable duration', () => {
  assert.equal(D.forNow(data, 135, at(26, '22:00'), 45).route.id, 665135);
  assert.equal(D.forNow(data, 135, at(26, '12:00'), 45), null);
  assert.equal(D.forNow(data, 135, at(25, '19:42'), 45), null);
  assert.equal(D.forNow(data, 132, at(25, '19:42'), 45), null);
  assert.equal(D.forNow(data, 132, at(25, '20:28'), 45).route.id, 665132);
});

test('shift rows after midnight belong to the next day', () => {
  const t = D.legTimes(new Date(2026, 10, 25), '00:10', '01:05', '19:30');
  assert.equal(t.start.getDate(), 26);
  assert.equal(t.start.getHours(), 0);
  const u = D.legTimes(new Date(2026, 10, 25), '23:50', '00:45', '19:30');
  assert.equal(u.start.getDate(), 25);
  assert.equal(u.end.getDate(), 26);
});

test('states and list', () => {
  assert.equal(D.state(data.communications[1], at(25, '16:00')), 'programmata');
  assert.equal(D.state(data.communications[1], at(25, '22:00')), 'in-corso');
  assert.equal(D.state(data.communications[1], at(29, '12:00')), 'conclusa');
  assert.equal(D.state(data.communications[0], at(25, '22:00')), 'sostituita');
  const list = D.list(data, at(25, '16:00'));
  assert.deepEqual(list.map(x => x.communication.number), [665, 656]);
  assert.deepEqual(D.list(data, at(28, '06:00')).map(x => x.communication.number), []);
  assert.deepEqual(D.list(data, at(31, '12:00')), []);
});

test('newer copy wins', () => {
  const remote = { ...data, updatedAt: '2026-11-26T08:00:00+00:00' };
  assert.equal(D.newer(data, remote), remote);
  assert.equal(D.newer(remote, data), remote);
  assert.equal(D.newer(null, data), data);
  assert.equal(D.newer(data, { version: 2 }), data);
});

test('a notice without an end date stays valid until it is hidden, with its own label', () => {
  const data = { version: 1, updatedAt: 'x', routes: [{ id: 9001645, base: 645, communication: 9001, leaveAtM: 34000, baseLengthM: 36000 }],
    communications: [{ number: 9001, label: 'Avviso del 5/12', date: '2026-12-05', status: 'valida', windows: [{ from: '2026-12-05T00:00', to: null }] }] };
  const c = data.communications[0];
  assert.equal(D.label(c), 'Avviso del 5/12');
  assert.equal(D.label({ number: 683 }), 'Com. n.683');
  assert.equal(D.state(c, new Date(2026, 11, 4, 12)), 'programmata');
  assert.equal(D.state(c, new Date(2027, 5, 1, 12)), 'in-corso');
  const f = D.forTrip(data, 645, new Date(2027, 1, 3, 7, 0), new Date(2027, 1, 3, 8, 10));
  assert.ok(f && f.route.id === 9001645 && f.window.open);
  assert.match(D.windowText(f.window), /fino a nuovo avviso$/);
  assert.equal(D.list(data, new Date(2027, 5, 1)).length, 1);
});

test('two communications on the same GPX: each checked at its own point, GPX with both', () => {
  const two = {
    version: 1, updatedAt: '2026-12-14T17:00:00+00:00',
    communications: [
      { number: 704, status: 'valida', windows: [{ from: '2026-12-15T08:30', to: '2026-12-17T14:00' }] },
      { number: 9001, label: 'Avviso del 5/12', status: 'valida', windows: [{ from: '2026-12-05T00:00', to: null }] },
    ],
    routes: [
      // Padova → Vicenza, 40 km: piazza Garibaldi in the first km, viale Margherita at 38 km.
      { id: 9001645, base: 645, communication: 9001, leaveAtM: 38000, rejoinAtM: 39000, baseLengthM: 40000, offsetM: 300, points: [] },
      { id: 704645, base: 645, communication: 704, leaveAtM: 500, rejoinAtM: 2000, baseLengthM: 40000, offsetM: 200, points: [] },
      { id: 900006452, base: 645, combined: true, parts: [{ route: 704645, communication: 704 }, { route: 9001645, communication: 9001 }], points: [] },
    ],
  };
  const t = (d, hm) => new Date(2026, 11, d, ...hm.split(':').map(Number));
  const both = D.allForTrip(two, 645, t(16, '10:00'), t(16, '11:10'));
  assert.deepEqual(both.map(f => f.communication.number), [704, 9001]);   // in order along the route
  assert.equal(D.routeWith(two, 645, both).id, 900006452);
  assert.equal(D.routeWith(two, 645, both.slice(1)).id, 9001645);
  assert.equal(D.routeWith(two, 645, []), null);
  // leaving Padova at 13:58 on the 17th: piazza Garibaldi still closed (±5 min), viale Margherita too
  assert.equal(D.allForTrip(two, 645, t(17, '13:58'), t(17, '15:08')).length, 2);
  // from 14:10 only viale Margherita
  assert.deepEqual(D.allForTrip(two, 645, t(17, '14:10'), t(17, '15:20')).map(f => f.communication.number), [9001]);
  // the GPX with both is never picked as a detour of its own
  assert.equal(D.forTrip(two, 645, t(18, '10:00'), t(18, '11:10')).route.id, 9001645);
});
