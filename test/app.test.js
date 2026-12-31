// -----------------------------------------------------------------------------
// src/app.js: the wiring of the SDK events, run against a fake Gladys
// (review r1, I3, m2, m3): getConfig() failing in `connected` then the
// recovery, `disconnected` cancelling the pending try, the pauses read at
// start and saved at shutdown, no read before the configuration, and no read
// out of its interval for a configuration saved again unchanged or a device
// renamed.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createFakeGladys } from './helpers/fakeGladys.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';
import { alertsFeed } from './helpers/fixtures.js';
import { encodeFeed } from './helpers/gtfsRealtimeEncoder.js';
import {
  REFRESH_CONCURRENCY,
  refreshCreatedDevices,
  stopRefreshLoop,
} from '../src/devices/refreshLoop.js';
import { normalizeConfig } from '../src/config.js';
import { clearPollSchedule } from '../src/devices/pollSchedule.js';
import { clearStateCache } from '../src/devices/stateCache.js';
import { clearReadings } from '../src/devices/readings.js';
import { clearOutages, setOutageListener } from '../src/devices/outage.js';
import { clearSceneMemory, publishSceneEvents } from '../src/scenes/triggers.js';
import { clearRealtimeCache } from '../src/api/realtime.js';
import { clearSuggestions } from '../src/devices/suggestions.js';
import { NETWORK } from '../src/network.js';

const TRIPS = new URL(NETWORK.realtime.tripUpdatesUrl(48)).pathname;
const ALERTS = new URL(NETWORK.realtime.alertsUrl(48)).pathname;
const STOP_ID = 'transit-stop:101632';
const RAW_CONFIG = { stops: '101632', nearby_stops: 0, language: 'fr' };
const silent = {
  info() {},
  warn: (...a) => console.log('W', ...a),
  error: (...a) => console.log('E', ...a),
  debug() {},
};

/** A fake Gladys that keeps the handlers the app registers. */
function wiredGladys({ getConfig } = {}) {
  const gladys = createFakeGladys();
  const handlers = { events: {}, actions: {}, sceneActions: {}, widgets: {} };
  Object.assign(gladys, {
    handlers,
    discovered: [],
    connects: 0,
    getConfigCalls: 0,
    onScanRequest: (fn) => (handlers.scan = fn),
    onPoll: (fn) => (handlers.poll = fn),
    onDeviceCreated: (fn) => (handlers.created = fn),
    onDeviceUpdated: (fn) => (handlers.updated = fn),
    onAction: (key, fn) => (handlers.actions[key] = fn),
    onSceneAction: (key, fn) => (handlers.sceneActions[key] = fn),
    onWidgetGet: (key, fn) => (handlers.widgets[key] = fn),
    onConfigUpdated: (fn) => (handlers.configUpdated = fn),
    on: (event, fn) => (handlers.events[event] = fn),
    handleShutdown: (fn) => (handlers.shutdown = fn),
    async connect() {
      gladys.connects += 1;
    },
    async getConfig() {
      gladys.getConfigCalls += 1;
      return getConfig ? getConfig(gladys.getConfigCalls) : RAW_CONFIG;
    },
    async publishDiscoveredDevices(devices) {
      gladys.discovered.push(devices);
    },
  });
  gladys.devices = [
    {
      external_id: STOP_ID,
      name: 'Bus stop',
      params: [
        { name: 'stop_code', value: '101632' },
        { name: 'routes', value: '' },
      ],
    },
  ];
  return gladys;
}

/** Timers that only fire when told. */
function manualTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimeout(fn, ms) {
      const id = next++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      pending.delete(id);
    },
    async fireAll() {
      const due = [...pending.values()];
      pending.clear();
      for (const { fn } of due) await fn();
    },
  };
}

function feeds() {
  const now = Math.floor(Date.now() / 1000);
  return stubFetch({
    [TRIPS]: encodeFeed({
      timestamp: now,
      entities: [
        {
          tripUpdate: {
            trip: { tripId: 'T1', routeId: '17-VIC' },
            stopTimeUpdates: [{ stopId: '101632', departure: { time: now + 330 } }],
          },
        },
      ],
    }),
    [ALERTS]: alertsFeed([]),
  });
}

/** Wait (bounded) for the background refresh the app starts. */
async function until(predicate, what) {
  for (let i = 0; i < 200; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const pauses = () => {
  const calls = { load: 0, stop: 0 };
  const stopped = Promise.resolve('saved');
  return {
    calls,
    stopped,
    load: async () => {
      calls.load += 1;
    },
    stop: () => {
      calls.stop += 1;
      return stopped;
    },
  };
};

beforeEach(() => {
  clearPollSchedule();
  clearStateCache();
  clearReadings();
  clearSceneMemory();
  clearRealtimeCache();
  clearOutages();
  clearSuggestions();
});
afterEach(() => {
  stopRefreshLoop();
  restoreFetch();
  setOutageListener(null);
});

test('start reads the pauses of the previous run, then connects', async () => {
  const gladys = wiredGladys();
  const store = pauses();
  createApp({ gladys, logger: silent, pauses: store, timers: manualTimers() }).start();
  assert.equal(store.calls.load, 1);
  assert.equal(gladys.connects, 1);
});

test('the shutdown handler hands back the pauses save', async () => {
  const gladys = wiredGladys();
  const store = pauses();
  createApp({ gladys, logger: silent, pauses: store, timers: manualTimers() });
  const result = gladys.handlers.shutdown('SIGTERM');
  assert.equal(store.calls.stop, 1);
  assert.equal(result, store.stopped);
  assert.equal(await result, 'saved');
});

test('getConfig failing on `connected` is tried again, then the app starts', async () => {
  const gladys = wiredGladys({
    getConfig: (call) => {
      if (call === 1) throw new Error('busy');
      return RAW_CONFIG;
    },
  });
  const timers = manualTimers();
  const calls = feeds();
  createApp({ gladys, logger: silent, pauses: pauses(), timers });
  await gladys.handlers.events.connected();
  assert.equal(gladys.discovered.length, 0);
  assert.match(gladys.connectionStatuses.at(-1).message.en, /Waiting for the configuration/);
  assert.equal(gladys.connectionStatuses.at(-1).connected, false);
  assert.equal(timers.pending.size, 1);

  // Nothing read with the default configuration in the meantime.
  await gladys.handlers.poll({ external_id: STOP_ID });
  assert.equal(calls.length, 0);

  await timers.fireAll();
  assert.equal(gladys.getConfigCalls, 2);
  assert.equal(gladys.discovered.length, 1);
  await until(() => calls.some((call) => call.url.includes(TRIPS)), 'the first read');
  assert.equal(gladys.connectionStatuses.at(-1).connected, true);
  assert.match(gladys.connectionStatuses.at(-1).message.fr, /^Prêt/);
});

test('`disconnected` cancels the pending getConfig try', async () => {
  const gladys = wiredGladys({
    getConfig: () => {
      throw new Error('busy');
    },
  });
  const timers = manualTimers();
  createApp({ gladys, logger: silent, pauses: pauses(), timers });
  await gladys.handlers.events.connected();
  assert.equal(timers.pending.size, 1);
  gladys.handlers.events.disconnected();
  assert.equal(timers.pending.size, 0);
  assert.equal(gladys.getConfigCalls, 1);
});

test('the configuration saved again unchanged reads nothing out of its interval', async () => {
  const gladys = wiredGladys();
  const calls = feeds();
  createApp({ gladys, logger: silent, pauses: pauses(), timers: manualTimers() });
  await gladys.handlers.configUpdated(RAW_CONFIG);
  await until(() => gladys.published.length > 0, 'the first read published');
  const afterFirst = calls.length;
  assert.equal(afterFirst, 1);
  await gladys.handlers.configUpdated(RAW_CONFIG);
  await gladys.handlers.configUpdated({ ...RAW_CONFIG });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls.length, afterFirst);
  assert.equal(gladys.discovered.length, 3, 'still published, for the status line');

  // A real change reads again.
  await gladys.handlers.configUpdated({ ...RAW_CONFIG, max_departures: 2 });
  await until(() => calls.length > afterFirst, 'the read after a change');
  // The read ends before the stubs go: a refresh still running would make the
  // next test's first one skip (the overlap guard).
  await until(
    () => gladys.published.some((state) => state.featureExternalId.endsWith(':departure_2')),
    'the read after a change published',
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
});

test('a renamed device is not read out of its interval; a created one is', async () => {
  const gladys = wiredGladys();
  const calls = feeds();
  createApp({ gladys, logger: silent, pauses: pauses(), timers: manualTimers() });
  await gladys.handlers.events.connected();
  await until(() => gladys.published.length > 0, 'the first read published');
  const before = calls.length;
  // Without the feed cache, only the interval can hold the read.
  clearRealtimeCache();
  await gladys.handlers.updated({ external_id: STOP_ID });
  assert.equal(calls.length, before);
  await gladys.handlers.created({ external_id: STOP_ID });
  assert.equal(calls.length, before + 1);
});

test('a refresh tick finding the previous one still running reads nothing', async () => {
  const gladys = wiredGladys();
  const realFetch = globalThis.fetch;
  let sent = 0;
  let answer;
  globalThis.fetch = () => {
    sent += 1;
    return new Promise((resolve) => {
      answer = resolve;
    });
  };
  try {
    const config = normalizeConfig(RAW_CONFIG);
    const first = refreshCreatedDevices(gladys, config);
    await until(() => sent === 1, 'the slow read');
    // The second tick, while the first read hangs (its interval forgotten:
    // only the overlap guard can hold it).
    clearPollSchedule();
    await refreshCreatedDevices(gladys, config);
    assert.equal(sent, 1);
    answer(
      new Response(
        encodeFeed({
          timestamp: Math.floor(Date.now() / 1000),
          entities: [{ tripUpdate: { trip: { tripId: 'T0' } } }],
        }),
        { status: 200 },
      ),
    );
    await first;
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a system whose feed hangs does not hold the stops of another system', async () => {
  const gladys = wiredGladys();
  const stop = (code) => ({
    external_id: `transit-stop:${code}`,
    name: 'Bus stop',
    params: [
      { name: 'stop_code', value: code },
      { name: 'routes', value: '' },
    ],
  });
  // Kelowna first: its feed never answers (until the test lets it go).
  gladys.devices = [stop('103079'), stop('101632')];
  const realFetch = globalThis.fetch;
  const sent = [];
  let release;
  const hung = new Promise((resolve) => {
    release = resolve;
  });
  const feed = () =>
    new Response(encodeFeed({ timestamp: Math.floor(Date.now() / 1000) }), { status: 200 });
  globalThis.fetch = (url) => {
    sent.push(String(url));
    return String(url).includes('operatorIds=47') ? hung.then(feed) : Promise.resolve(feed());
  };
  try {
    assert.ok(REFRESH_CONCURRENCY > 1);
    const config = normalizeConfig({ stops: '103079, 101632', nearby_stops: 0, language: 'fr' });
    const tick = refreshCreatedDevices(gladys, config);
    // Victoria is read while Kelowna still hangs.
    await until(() => sent.some((url) => url.includes('operatorIds=48')), 'the Victoria read');
    release();
    await tick;
  } finally {
    release();
    globalThis.fetch = realFetch;
  }
});

test('a refresh reads at most REFRESH_CONCURRENCY devices at once', async () => {
  // Ten stops of ten systems: ten feeds, none shared.
  const codes = '101587 111751 110750 102666 102689 103606 162000 115000 118000 160000'.split(' ');
  const gladys = createFakeGladys();
  gladys.devices = codes.map((code) => ({
    external_id: `transit-stop:${code}`,
    name: code,
    params: [
      { name: 'stop_code', value: code },
      { name: 'routes', value: '' },
    ],
  }));
  const realFetch = globalThis.fetch;
  let inFlight = 0;
  let peak = 0;
  let sent = 0;
  globalThis.fetch = async () => {
    sent += 1;
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 25));
    inFlight -= 1;
    return new Response(
      encodeFeed({
        timestamp: Math.floor(Date.now() / 1000),
        entities: [{ tripUpdate: { trip: { tripId: 'T0' } } }],
      }),
      { status: 200 },
    );
  };
  try {
    const config = normalizeConfig({ stops: codes.join(','), watch_lines: false });
    await refreshCreatedDevices(gladys, config);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent, 10);
  assert.equal(peak, REFRESH_CONCURRENCY);
});

test('a changed configuration forgets the readings, not the buses already announced', async () => {
  const gladys = wiredGladys();
  feeds();
  createApp({ gladys, logger: silent, pauses: pauses(), timers: manualTimers() });
  await gladys.handlers.configUpdated(RAW_CONFIG);
  const blueprint = { key: 'stop', type: 'transit-stop', deviceExternalId: () => 'stop' };
  const events = [];
  const scenes = { publishSceneEvent: async (key, data) => events.push(data.threshold) };
  const read = (minutes) => {
    const time = Date.now() / 1000 + minutes * 60;
    return publishSceneEvents(scenes, blueprint, 'Stop', [
      { passage: 'A', route: '1', minutes, time },
    ]);
  };
  await read(6);
  await read(4);
  assert.deepEqual(events, ['5']);
  await read(6);
  await gladys.handlers.configUpdated({ ...RAW_CONFIG, max_departures: 2 });
  await read(2);
  assert.deepEqual(events, ['5'], 'nothing to compare the first reading with');
  await read(6);
  await read(4);
  assert.deepEqual(events, ['5']);
});
