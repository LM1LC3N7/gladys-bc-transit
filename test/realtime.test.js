// -----------------------------------------------------------------------------
// The operator's real-time client: departures, the shared feed cache, the
// stop table mapping, the refusals.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config.js';
import {
  clearRealtimeCache,
  departuresFromFeed,
  fetchDepartures,
  getTripUpdates,
  NoRealtimeError,
  StaleFeedError,
  realtimeErrorFor,
  RealtimeApiError,
  redact,
  setPolledStops,
  STALE_FEED_MAX_MS,
  STALE_FEED_SECONDS,
  FEED_REBUILD_MS,
} from '../src/api/realtime.js';
import { GtfsRealtimeDecodeError } from '../src/api/gtfsRealtime.js';
import { NETWORK } from '../src/network.js';
import { directionHeadsign } from '../src/api/stops.js';
import { encodeFeed } from './helpers/gtfsRealtimeEncoder.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';

const NOW_MS = 1_760_100_000_000;
const NOW = NOW_MS / 1000;
const FEED = new URL(NETWORK.realtime.tripUpdatesUrl(48)).pathname;

// 101632 is Langford Exch (Jacklin Rd) Bay E, served by the 17 and the 2; 101625 is
// Langford Exch (Jacklin Rd) Bay D, served by the 3. No key: the feeds
// are open.
const config = normalizeConfig({ stops: '101632, 101632@2, 101625' });

function feed() {
  return encodeFeed({
    timestamp: NOW,
    entities: [
      {
        tripUpdate: {
          trip: { tripId: 'late', routeId: '17-VIC' },
          stopTimeUpdates: [{ stopId: '101632', departure: { time: NOW + 600, delay: 400 } }],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'soon', routeId: '2-VIC' },
          stopTimeUpdates: [
            { stopId: '101632', arrival: { time: NOW + 125 } },
            { stopId: '99999', arrival: { time: NOW + 300 } },
          ],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'nine', routeId: '3-VIC' },
          stopTimeUpdates: [{ stopId: '101625', arrival: { time: NOW + 60 } }],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'cancelled', routeId: '17-VIC', scheduleRelationship: 3 },
          stopTimeUpdates: [{ stopId: '101632', arrival: { time: NOW + 200 } }],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'skips', routeId: '17-VIC' },
          stopTimeUpdates: [
            { stopId: '101632', scheduleRelationship: 1, arrival: { time: NOW + 90 } },
          ],
        },
      },
      {
        tripUpdate: {
          trip: { tripId: 'gone', routeId: '17-VIC' },
          stopTimeUpdates: [{ stopId: '101632', arrival: { time: NOW - 120 } }],
        },
      },
    ],
  });
}

beforeEach(() => clearRealtimeCache());
afterEach(() => restoreFetch());

test('departures are mapped from stop codes, named, sorted and filtered', async () => {
  stubFetch({ [FEED]: feed() });
  const [stop, stopRoute411, other] = config.watched.stops;

  const board = await fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    board.map((departure) => [departure.tripId, departure.route, departure.minutes]),
    [
      ['soon', '2', 2],
      ['late', '17', 10],
    ],
  );
  assert.equal(board[1].delaySeconds, 400);
  assert.equal(board[0].realtime, true);

  // The route filter keeps the 2 and drops the 17 calling at the same stop.
  const filtered = await fetchDepartures(config, stopRoute411, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    filtered.map((departure) => departure.tripId),
    ['soon'],
  );

  // The route label drops the system of the route_id.
  const nine = await fetchDepartures(config, other, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    nine.map((departure) => [departure.route, departure.minutes]),
    [['3', 1]],
  );
});

test('one read of the open feed serves every stop', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  for (const stop of config.watched.stops) {
    await fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS });
  }
  await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS + 30_000,
    mono: NOW_MS + 30_000,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, NETWORK.realtime.tripUpdatesUrl(48));
  assert.match(calls[0].headers['User-Agent'], /^gladys-bc-transit\//);

  // A new interval reads again; so does a forced fresh read.
  await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS + 60_000,
    mono: NOW_MS + 60_000,
  });
  await getTripUpdates(config, { now: NOW_MS + 61_000, mono: NOW_MS + 61_000, fresh: true });
  assert.equal(calls.length, 3);
});

test('a stop the configuration does not list (a suggestion) is decoded too', async () => {
  stubFetch({ [FEED]: feed() });
  const typedNothing = normalizeConfig();
  const suggested = { id: '101632', routes: [], name: null };
  setPolledStops([suggested]);
  const board = await fetchDepartures(typedNothing, suggested, { now: NOW_MS, mono: NOW_MS });
  assert.equal(board.length, 2);
});

test('a departure just past its time stays on the board for a few seconds', () => {
  const board = departuresFromFeed(
    {
      stopTimes: [
        {
          stopId: '101632',
          routeId: '17-VIC',
          tripScheduleRelationship: 0,
          scheduleRelationship: 0,
          arrival: { time: NOW - 20 },
        },
      ],
    },
    { id: '101632', routes: [] },
    NOW,
  );
  assert.equal(board[0].minutes, 0);
});

test('a feed served cut short or empty: the last good read stands in a while', async () => {
  const whole = feed();
  let served = whole;
  stubFetch({ [FEED]: () => served });
  const [stop] = config.watched.stops;
  assert.equal((await fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS })).length, 2);

  // The portal serves the file cut short, then empty, while rewriting it.
  served = { status: 200, body: whole.subarray(0, 40) };
  assert.equal(
    (await fetchDepartures(config, stop, { now: NOW_MS + 60_000, mono: NOW_MS + 60_000 })).length,
    2,
  );
  served = new Uint8Array(0);
  assert.equal(
    (await fetchDepartures(config, stop, { now: NOW_MS + 120_000, mono: NOW_MS + 120_000 })).length,
    2,
  );

  // Too old to stand in: the failure shows.
  await assert.rejects(
    fetchDepartures(config, stop, {
      now: NOW_MS + STALE_FEED_MAX_MS + 1000,
      mono: NOW_MS + STALE_FEED_MAX_MS + 1000,
    }),
    GtfsRealtimeDecodeError,
  );
  // Without a good read before, it shows at once.
  clearRealtimeCache();
  await assert.rejects(
    fetchDepartures(config, stop, { now: NOW_MS, mono: NOW_MS }),
    GtfsRealtimeDecodeError,
  );
});

test('a trip Transitous has not listed gets the only direction of its route', () => {
  const board = departuresFromFeed(
    {
      stopTimes: [
        {
          stopId: '101625',
          routeId: '001',
          tripId: 'unlisted',
          tripScheduleRelationship: 0,
          scheduleRelationship: 0,
          arrival: { time: NOW + 120 },
        },
      ],
    },
    { id: '101625', routes: [] },
    NOW,
  );
  // Nothing described yet: no direction rather than a wrong one.
  assert.equal(board[0].headsign, '');
});

test('an open feed failing is not about a key', async () => {
  stubFetch({ [FEED]: { status: 403, body: 'Forbidden: key' } });
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    (err) => {
      assert.equal(err.status, 403);
      assert.equal(err.userMessage, undefined);
      return true;
    },
  );
  assert.equal(realtimeErrorFor(503, 'Service Unavailable', 'x').userMessage, undefined);
});

test('a network error is reported, and a key would be redacted', async () => {
  globalThis.fetch = async (url, options) => {
    throw new Error(`connect ECONNREFUSED ${url} ${JSON.stringify(options.headers)}`);
  };
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    (err) => err instanceof RealtimeApiError && /unreachable/.test(err.message),
  );
  assert.equal(redact('a k3y b k3y', 'k3y'), 'a *** b ***');
  assert.equal(redact('text', ''), 'text');
});

test('a trip on a detour, listed twice, is one departure with its route', async () => {
  stubFetch({
    [FEED]: encodeFeed({
      timestamp: NOW,
      entities: [
        {
          // The detour first: named by the trip it modifies, without a route.
          tripUpdate: {
            trip: { affectedTripId: 'T9' },
            stopTimeUpdates: [{ stopId: '101632', arrival: { time: NOW + 300 } }],
          },
        },
        {
          tripUpdate: {
            trip: { tripId: 'T9', routeId: '17-VIC' },
            stopTimeUpdates: [{ stopId: '101632', arrival: { time: NOW + 300 } }],
          },
        },
      ],
    }),
  });
  const board = await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS,
    mono: NOW_MS,
  });
  assert.deepEqual(
    board.map((departure) => [departure.tripId, departure.route]),
    [['T9', '17']],
  );
});

test('a wall clock set back an hour neither keeps the feed fresh nor reads it early', async () => {
  const calls = stubFetch({ [FEED]: feed() });
  const stop = config.watched.stops[0];
  await fetchDepartures(config, stop, { now: NOW_MS, mono: 1_000 });
  // An hour back on the wall clock, a minute later on the monotonic one: read.
  await fetchDepartures(config, stop, { now: NOW_MS - 3_600_000, mono: 61_000 });
  assert.equal(calls.length, 2);
  // Nine minutes forward on the wall clock (under the stale header age),
  // 10 s later: not read again.
  await fetchDepartures(config, stop, { now: NOW_MS + 9 * 60_000, mono: 71_000 });
  assert.equal(calls.length, 2);
});

test('the feed is read every 30 s at the minimum interval, never sooner than 27 s', async () => {
  const fast = normalizeConfig({ stops: '101632', departures_poll_frequency: 30 });
  const calls = stubFetch({ [FEED]: feed() });
  await getTripUpdates(fast, { now: NOW_MS, mono: 0 });
  // 26 s later: the operator has not rebuilt its feed yet.
  await getTripUpdates(fast, { now: NOW_MS + 26_000, mono: 26_000 });
  assert.equal(calls.length, 1);
  assert.equal(FEED_REBUILD_MS, 30_000);
  // The next tick lands a few ms before 30 s: within the tenth of tolerance,
  // it reads the feed (the 30 s setting is kept, never 60 s).
  await getTripUpdates(fast, { now: NOW_MS + 29_960, mono: 29_960 });
  assert.equal(calls.length, 2);
});

// --- Several systems -----------------------------------------------------------

const VICTORIA = NETWORK.realtime.tripUpdatesUrl(48);
const COWICHAN = NETWORK.realtime.tripUpdatesUrl(10);
const KELOWNA = NETWORK.realtime.tripUpdatesUrl(47);

/** A feed of one trip at one stop. */
const oneTrip = (stopId, routeId, minutes, extra = {}) =>
  encodeFeed({
    timestamp: NOW,
    entities: [
      {
        tripUpdate: {
          trip: { tripId: `${routeId}-${stopId}`, routeId, ...extra },
          stopTimeUpdates: [{ stopId, departure: { time: NOW + minutes * 60 } }],
        },
      },
    ],
  });

test('each stop reads the feeds of its own systems only, and one failing fails its stops only', async () => {
  const calls = stubFetch({
    [VICTORIA]: oneTrip('101632', '17-VIC', 4),
    [KELOWNA]: { status: 503, body: '<html>down</html>' },
  });
  const both = normalizeConfig({ stops: '101632, 103079' });
  const [victoria, kelowna] = both.watched.stops;
  const board = await fetchDepartures(both, victoria, { now: NOW_MS, mono: NOW_MS });
  assert.deepEqual(
    board.map((departure) => [departure.route, departure.minutes]),
    [['17', 4]],
  );
  assert.deepEqual(
    calls.map((call) => call.url),
    [VICTORIA],
  );
  await assert.rejects(
    fetchDepartures(both, kelowna, { now: NOW_MS, mono: NOW_MS }),
    (err) => err instanceof RealtimeApiError && /HTTP 503/.test(err.message),
  );
  // Victoria still reads from its cache, untouched by the Kelowna failure.
  await fetchDepartures(both, victoria, { now: NOW_MS + 1_000, mono: NOW_MS + 1_000 });
  assert.equal(calls.length, 2);
});

test('a stop shared by two systems merges both feeds; one failing fails the stop', async () => {
  stubFetch({
    [VICTORIA]: oneTrip('100032', '95-VIC', 6),
    [COWICHAN]: oneTrip('100032', '66-COW', 3),
  });
  const config = normalizeConfig({ stops: '100032' });
  const board = await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS,
    mono: NOW_MS,
  });
  assert.deepEqual(
    board.map((departure) => departure.route),
    ['66', '95'],
  );
  clearRealtimeCache();
  stubFetch({ [VICTORIA]: oneTrip('100032', '95-VIC', 6), [COWICHAN]: { status: 404, body: '' } });
  // Half a board would read as "no 66 coming": the error, not the board.
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    /HTTP 404/,
  );
});

test('a system publishing no trip at all is never "no departure"', async () => {
  // The server's answer for a system without any trip: a header, 15 bytes.
  stubFetch({ [KELOWNA]: encodeFeed({ timestamp: NOW }) });
  const config = normalizeConfig({ stops: '103079' });
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    (err) =>
      err instanceof NoRealtimeError &&
      err instanceof RealtimeApiError &&
      /Kelowna: no service or an empty real-time feed/.test(err.userMessage.en) &&
      /Kelowna : pas de service ou flux temps réel vide/.test(err.userMessage.fr),
  );
  // A trip somewhere else in the system: the stop has no departure, truly.
  clearRealtimeCache();
  stubFetch({ [KELOWNA]: oneTrip('103022', '97-KEL', 5) });
  assert.deepEqual(
    await fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    [],
  );
  // A stop of two systems, one of them empty: the other one's board.
  clearRealtimeCache();
  stubFetch({
    [VICTORIA]: encodeFeed({ timestamp: NOW }),
    [COWICHAN]: oneTrip('100032', '66-COW', 3),
  });
  const shared = normalizeConfig({ stops: '100032' });
  const board = await fetchDepartures(shared, shared.watched.stops[0], {
    now: NOW_MS,
    mono: NOW_MS,
  });
  assert.deepEqual(
    board.map((departure) => departure.route),
    ['66'],
  );
});

test('a feed without its header timestamp is refused, never "no trip"', async () => {
  stubFetch({ [KELOWNA]: encodeFeed({ entities: [] }) });
  const config = normalizeConfig({ stops: '103079' });
  await assert.rejects(
    fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: NOW_MS }),
    /header timestamp/,
  );
});

test('the direction of a trip, when Transitous does not know it, is the one of the table', async () => {
  stubFetch({
    [KELOWNA]: encodeFeed({
      timestamp: NOW,
      entities: [
        {
          tripUpdate: {
            trip: { tripId: 'K1', routeId: '97-KEL', directionId: 1 },
            stopTimeUpdates: [{ stopId: '103079', departure: { time: NOW + 120 } }],
          },
        },
      ],
    }),
  });
  const config = normalizeConfig({ stops: '103079' });
  const [departure] = await fetchDepartures(config, config.watched.stops[0], {
    now: NOW_MS,
    mono: NOW_MS,
  });
  assert.equal(departure.route, '97');
  assert.equal(departure.headsign, directionHeadsign('97-KEL', 1));
  assert.ok(departure.headsign.length > 0);
});

test('a feed gone (404, 410) or not a feed (HTML) is read once per cycle, never once per stop', async () => {
  const period = config.departures_poll_frequency * 1000;
  const answers = [
    { status: 404, body: 'Not Found' },
    { status: 410, body: 'Gone' },
    { status: 200, body: '<!doctype html><html><body>Maintenance</body></html>' },
    { status: 200, body: '' },
  ];
  for (const answer of answers) {
    clearRealtimeCache();
    const calls = stubFetch({ [FEED]: answer });
    for (let cycle = 0; cycle < 3; cycle += 1) {
      // The refresh loop polls the three stops one after the other.
      for (const [index, stop] of config.watched.stops.entries()) {
        const mono = 1_000 + cycle * period + index * 200;
        await assert.rejects(
          fetchDepartures(config, stop, { now: NOW_MS + mono, mono }),
          `${answer.status} ${answer.body}`,
        );
      }
      assert.equal(calls.length, cycle + 1, `${answer.status} ${answer.body}: cycle ${cycle}`);
    }
  }
  // After a good read, the last good feed stands in: still one read per cycle.
  clearRealtimeCache();
  stubFetch({ [FEED]: feed() });
  await fetchDepartures(config, config.watched.stops[0], { now: NOW_MS, mono: 0 });
  restoreFetch();
  const calls = stubFetch({ [FEED]: { status: 200, body: '<html>oops</html>' } });
  for (let cycle = 1; cycle <= 2; cycle += 1) {
    for (const [index, stop] of config.watched.stops.entries()) {
      const mono = cycle * period + index * 200;
      const board = await fetchDepartures(config, stop, { now: NOW_MS, mono });
      assert.ok(board.length > 0);
    }
    assert.equal(calls.length, cycle);
  }
});

test('a TripUpdates header frozen over 10 minutes is no real time, never live predictions', async () => {
  const frozen = (age) =>
    encodeFeed({
      timestamp: NOW - age,
      entities: [
        {
          tripUpdate: {
            trip: { tripId: 'frozen', routeId: '17-VIC' },
            stopTimeUpdates: [{ stopId: '101632', departure: { time: NOW + 300 } }],
          },
        },
      ],
    });
  const stop = config.watched.stops[0];
  stubFetch({ [FEED]: frozen(STALE_FEED_SECONDS + 60) });
  // A stalled server, not a night without service: its own error, no `noService`.
  await assert.rejects(
    fetchDepartures(config, stop, { now: NOW_MS, mono: 0 }),
    (err) =>
      err instanceof StaleFeedError &&
      err instanceof NoRealtimeError &&
      err.noService === false &&
      /has not been updated for 11 min/.test(err.userMessage.en) &&
      /plus mis à jour depuis 11 min/.test(err.userMessage.fr),
  );
  // Under the limit: served.
  clearRealtimeCache();
  stubFetch({ [FEED]: frozen(STALE_FEED_SECONDS - 60) });
  const board = await fetchDepartures(config, stop, { now: NOW_MS, mono: 0 });
  assert.deepEqual(
    board.map((departure) => departure.tripId),
    ['frozen'],
  );
});

test('the failure of one system is kept for that system only: a healthy one keeps reading', async () => {
  // Two Kelowna stops (47, feed gone) and two Victoria stops (48, healthy),
  // two cycles: one request per system and per cycle, Victoria's boards live.
  const both = normalizeConfig({ stops: '102728, 102853, 100000, 100002' });
  const calls = stubFetch({
    [KELOWNA]: { status: 404, body: '' },
    [VICTORIA]: encodeFeed({
      timestamp: NOW,
      entities: [
        {
          tripUpdate: {
            trip: { tripId: 'a', routeId: '95-VIC' },
            stopTimeUpdates: [
              { stopId: '100000', departure: { time: NOW + 600 } },
              { stopId: '100002', departure: { time: NOW + 900 } },
            ],
          },
        },
      ],
    }),
  });
  for (const cycle of [0, 1]) {
    const mono = cycle * 60_000;
    for (const stop of both.watched.stops) {
      const read = fetchDepartures(both, stop, { now: NOW_MS + mono, mono });
      if (['102728', '102853'].includes(stop.id)) {
        await assert.rejects(read, /HTTP 404/);
      } else {
        assert.equal((await read).length, 1, `${stop.id} cycle ${cycle}`);
      }
    }
  }
  const per = (url) => calls.filter((call) => call.url === url).length;
  assert.equal(per(KELOWNA), 2);
  assert.equal(per(VICTORIA), 2);
});

test('a stop shared with a frozen feed: only the feed that moves counts', async () => {
  // 100003 is served by Victoria (48) and Cowichan Valley (10).
  const frozen = encodeFeed({
    timestamp: NOW - STALE_FEED_SECONDS - 60,
    entities: [
      {
        tripUpdate: {
          trip: { tripId: 'old', routeId: '66-COW' },
          stopTimeUpdates: [{ stopId: '100003', departure: { time: NOW + 300 } }],
        },
      },
    ],
  });
  stubFetch({ [VICTORIA]: oneTrip('100003', '95-VIC', 6), [COWICHAN]: frozen });
  const shared = normalizeConfig({ stops: '100003' });
  const board = await fetchDepartures(shared, shared.watched.stops[0], {
    now: NOW_MS,
    mono: NOW_MS,
  });
  assert.deepEqual(
    board.map((departure) => departure.route),
    ['95'],
  );
});
