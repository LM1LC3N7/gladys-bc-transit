// -----------------------------------------------------------------------------
// Devices: discovery payloads, polling, publication, manifest actions.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from './helpers/fakeGladys.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';
import { alertsFeed, lineAlert, stopTimesPayload } from './helpers/fixtures.js';
import { encodeFeed } from './helpers/gtfsRealtimeEncoder.js';
import { GLADYS_POLL_FREQUENCIES_MS, normalizeConfig } from '../src/config.js';
import {
  ACTIONS,
  buildBlueprints,
  buildDiscoveredDevices,
  findSelectedBlueprint,
  DeviceSelectionError,
  pollDevice,
  refreshDeviceNow,
} from '../src/devices/index.js';
import { FALLBACK_HORIZON_MINUTES, NO_DEPARTURE_MINUTES, namePrefix } from '../src/devices/stop.js';
import { createBikeStationBlueprint } from '../src/devices/bikeStation.js';
import { assertCoreDevice } from './helpers/coreFeature.js';
import { clearPollSchedule } from '../src/devices/pollSchedule.js';
import { clearStateCache } from '../src/devices/stateCache.js';
import { clearPublishReports } from '../src/devices/publish.js';
import { clearReadings } from '../src/devices/readings.js';
import { clearSceneMemory } from '../src/scenes/triggers.js';
import { clearRealtimeCache, NoRealtimeError } from '../src/api/realtime.js';
import { clearFallbackCache, clearTransitousCache } from '../src/api/transitous.js';
import { clearSuggestions } from '../src/devices/suggestions.js';
import { NETWORK } from '../src/network.js';

const TRIP_UPDATES = new URL(NETWORK.realtime.tripUpdatesUrl(48)).pathname;
const ALERTS = new URL(NETWORK.realtime.alertsUrl(48)).pathname;

// No key: the feeds are open.
const config = normalizeConfig({
  stops: '101632, 100002@95:Express to work',
  max_departures: 2,
  language: 'fr',
});

function tripFeed(nowSeconds) {
  return encodeFeed({
    timestamp: nowSeconds,
    entities: [
      {
        tripUpdate: {
          trip: { tripId: 'T1', routeId: '17-VIC' },
          stopTimeUpdates: [{ stopId: '101632', departure: { time: nowSeconds + 185 } }],
        },
      },
    ],
  });
}

const express = {
  stopId: '100002',
  routeId: '95-VIC',
  shortName: '95',
  headsign: 'Blink - to Downtown',
};

function routes(extra = {}) {
  return {
    [TRIP_UPDATES]: tripFeed(Math.floor(Date.now() / 1000)),
    [ALERTS]: alertsFeed([]),
    '/v5/stoptimes': stopTimesPayload(Date.now(), [{ minutes: 5.5, ...express }]),
    ...extra,
  };
}

beforeEach(() => {
  clearPollSchedule();
  clearStateCache();
  clearPublishReports();
  clearReadings();
  clearSceneMemory();
  clearRealtimeCache();
  clearTransitousCache();
  clearSuggestions();
});
afterEach(() => restoreFetch());

test('one device per watched stop, plus the lines, and no bike device', () => {
  const gladys = createFakeGladys();
  const devices = buildDiscoveredDevices(
    gladys,
    normalizeConfig({ ...config, bike_stations: '1' }),
  );
  assert.deepEqual(
    devices.map((device) => device.name),
    ['BC – Lignes rapides', 'Victoria – Langford Exch (Jacklin Rd) Bay E', 'Express to work'],
  );
  assert.deepEqual(
    devices.map((device) => device.external_id),
    ['transit-lines:network', 'transit-stop:101632', 'transit-stop:100002@95'],
  );
});

test('every discovery payload is one the core accepts', () => {
  const gladys = createFakeGladys();
  for (const device of buildDiscoveredDevices(gladys, config)) {
    assert.ok(GLADYS_POLL_FREQUENCIES_MS.includes(device.poll_frequency), device.name);
    assert.equal(device.should_poll, true, `${device.name} must be scheduled by the core`);
    const ids = new Set();
    for (const feature of device.features) {
      // t_device_feature.min / max are NOT NULL in the core.
      assert.equal(typeof feature.min, 'number', `${feature.name} needs a min`);
      assert.equal(typeof feature.max, 'number', `${feature.name} needs a max`);
      assert.equal(feature.read_only, true);
      assert.ok(!ids.has(feature.external_id), `duplicate feature ${feature.external_id}`);
      ids.add(feature.external_id);
    }
  }
  // 2 departures x (minutes + route) + summary.
  assert.equal(buildDiscoveredDevices(gladys, config)[1].features.length, 5);
});

test('every feature of every device kind has a numeric min and max and the other core fields', () => {
  const gladys = createFakeGladys();
  let features = 0;
  for (const language of ['en', 'fr']) {
    for (let max = 1; max <= 5; max += 1) {
      const cfg = normalizeConfig({ ...config, max_departures: max, language });
      for (const device of buildDiscoveredDevices(gladys, cfg)) {
        features += assertCoreDevice(device, `${device.name} ${max} ${language}`);
      }
    }
    // The bike share is unused here, its code is shared with the sister repositories.
    const bikes = createBikeStationBlueprint({ id: '7', name: 'Station' });
    features += assertCoreDevice(
      bikes.buildDevice(gladys, normalizeConfig({ ...config, language })),
      'bikes',
    );
  }
  // Per language: the lines device (the Victoria line only: status + message)
  // five times, two stops of 2 x max + 1 features for max = 1..5, and the bike
  // station.
  const bikeFeatures = createBikeStationBlueprint({ id: '7', name: 'Station' }).buildDevice(
    gladys,
    config,
  ).features.length;
  assert.equal(features, 2 * (5 * 2 + 2 * (3 + 5 + 7 + 9 + 11) + bikeFeatures));
});

test('feature names follow the configured language', () => {
  const gladys = createFakeGladys();
  const [, stop] = buildDiscoveredDevices(gladys, normalizeConfig({ ...config, language: 'en' }));
  assert.equal(stop.features[0].name, 'Next departure');
  const [, arret] = buildDiscoveredDevices(gladys, config);
  assert.equal(arret.features[0].name, 'Prochain passage');
});

test('polling a stop publishes the board, and the sentinel for missing departures', async () => {
  stubFetch(routes());
  const gladys = createFakeGladys();
  await pollDevice(gladys, { external_id: 'transit-stop:101632' }, config);

  const byFeature = Object.fromEntries(
    gladys.published.map((state) => [state.featureExternalId, state.state ?? state.text]),
  );
  assert.equal(byFeature['transit-stop:101632:departure_1'], 3);
  assert.equal(byFeature['transit-stop:101632:departure_1_route'], '17');
  assert.equal(byFeature['transit-stop:101632:departure_2'], NO_DEPARTURE_MINUTES);
  assert.equal(byFeature['transit-stop:101632:departure_2_route'], '');
  assert.equal(byFeature['transit-stop:101632:departures'], '17 3 min');
});

test('polling the lines publishes a status and a message per line', async () => {
  stubFetch(routes({ [ALERTS]: alertsFeed([lineAlert('vic_95')]) }));
  const gladys = createFakeGladys();
  await pollDevice(gladys, { external_id: 'transit-lines:network' }, config);

  const byFeature = Object.fromEntries(
    gladys.published.map((state) => [state.featureExternalId, state.text]),
  );
  // The stops are in Victoria: the Kelowna line is neither read nor shown.
  assert.equal(byFeature['transit-lines:network:line_kel_97_status'], undefined);
  assert.equal(byFeature['transit-lines:network:line_vic_95_status'], 'Perturbé');
  assert.equal(byFeature['transit-lines:network:line_vic_95_message'], '95: detour on Douglas St.');
});

test('the ticks inside the refresh interval do not read the API again', async () => {
  const calls = stubFetch(routes());
  const gladys = createFakeGladys();
  await pollDevice(gladys, { external_id: 'transit-stop:101632' }, config);
  await pollDevice(gladys, { external_id: 'transit-stop:101632' }, config);
  assert.equal(calls.length, 1);

  // A device just created is read right away, whole.
  clearRealtimeCache();
  const before = gladys.published.length;
  await refreshDeviceNow(gladys, { external_id: 'transit-stop:101632' }, config);
  assert.equal(calls.length, 2);
  assert.equal(gladys.published.length - before, 5);
});

test('unchanged values are not published twice', async () => {
  stubFetch(routes());
  const gladys = createFakeGladys();
  await pollDevice(gladys, { external_id: 'transit-stop:100002@95' }, config);
  clearPollSchedule();
  clearRealtimeCache();
  const before = gladys.published.length;
  await pollDevice(gladys, { external_id: 'transit-stop:100002@95' }, config);
  assert.equal(gladys.published.length, before);
});

test('a device removed from the configuration is ignored', async () => {
  const calls = stubFetch({});
  await pollDevice(createFakeGladys(), { external_id: 'transit-stop:00000' }, config);
  assert.equal(calls.length, 0);
});

test('an Express platform reads the real time, its filter on the route', async () => {
  const now = Math.floor(Date.now() / 1000);
  const calls = stubFetch({
    [TRIP_UPDATES]: encodeFeed({
      timestamp: now,
      entities: [
        {
          tripUpdate: {
            trip: { tripId: 'V1', routeId: '95-VIC' },
            stopTimeUpdates: [{ stopId: '100002', departure: { time: now + 245 } }],
          },
        },
        {
          tripUpdate: {
            trip: { tripId: 'V2', routeId: '93' },
            stopTimeUpdates: [{ stopId: '100002', departure: { time: now + 485 } }],
          },
        },
      ],
    }),
  });
  const gladys = createFakeGladys();
  const platform = normalizeConfig({ stops: '100002@95', watch_lines: false });
  const [blueprint] = buildBlueprints(gladys, platform);
  assert.equal(blueprint.pollIntervalMs(platform), 60_000);
  const board = await blueprint.read(platform);
  // The 93 calls at the same platform: the filter keeps the 90 only.
  assert.deepEqual(
    board.map((departure) => [departure.route, departure.realtime]),
    [['95', true]],
  );
  assert.ok(calls.every((call) => !call.url.includes('/v5/stoptimes')));
});

test('a stop code missing from the stop table says so', async () => {
  const unknown = normalizeConfig({ stops: '000001', watch_lines: false });
  const [blueprint] = buildBlueprints(createFakeGladys(), unknown);
  await assert.rejects(blueprint.read(unknown), (err) =>
    /n’est pas dans la liste des arrêts/.test(err.userMessage.fr),
  );
  // Its name says no system: the generic prefix.
  assert.equal(blueprint.buildDevice(createFakeGladys(), unknown).name, 'BC – stop 000001');
});

test('a widget pointing at nothing gets an explanation', () => {
  const gladys = createFakeGladys();
  assert.throws(
    () => findSelectedBlueprint(gladys, '', config, 'transit-stop'),
    (err) => err instanceof DeviceSelectionError && /Choose a stop/.test(err.userMessage.en),
  );
});

test('an open feed has no key to test: no such button', () => {
  assert.equal(ACTIONS.test_api_key, undefined);
  assert.equal(ACTIONS.search_bike_stations, undefined);
  assert.equal(typeof ACTIONS.search_stops, 'function');
});

test('the lines are not built when they are not watched', () => {
  const blueprints = buildBlueprints(
    createFakeGladys(),
    normalizeConfig({ watch_lines: false, stops: '101632' }),
  );
  assert.deepEqual(
    blueprints.map((blueprint) => blueprint.type),
    ['transit-stop'],
  );
});

test('a created device keeps refreshing once it is neither typed nor suggested', async () => {
  stubFetch(routes());
  const gladys = createFakeGladys();
  const empty = normalizeConfig({ watch_lines: false });
  gladys.devices = [
    {
      external_id: 'transit-stop:101632@17',
      name: 'Bus to work',
      params: [
        { name: 'stop_code', value: '101632' },
        { name: 'routes', value: '17' },
      ],
    },
  ];
  assert.deepEqual(
    buildDiscoveredDevices(gladys, empty).map((device) => device.external_id),
    ['transit-stop:101632@17'],
  );
  // Not in the configuration, yet decoded: its board is not empty.
  await pollDevice(gladys, { external_id: 'transit-stop:101632@17' }, empty);
  const first = gladys.published.find((state) => state.featureExternalId.endsWith(':departure_1'));
  assert.equal(first.state, 3);
});

test('the real time needs no key, is read every minute, and cannot be turned off', async () => {
  const calls = stubFetch(routes());
  const gladys = createFakeGladys();
  const off = normalizeConfig({ stops: '101632', schedule_without_key: false, watch_lines: false });
  const [stop] = buildDiscoveredDevices(gladys, off);
  assert.equal(stop.poll_frequency, 60_000);
  const [blueprint] = buildBlueprints(gladys, off);
  assert.equal(blueprint.pollIntervalMs(off), 60_000);
  const board = await blueprint.read(off);
  assert.equal(board[0].route, '17');
  assert.equal(board[0].realtime, true);
  // Transitous is not asked for the board.
  assert.ok(calls.every((call) => !call.url.includes('/v5/stoptimes')));
});

test('search_stops lists the codes with the directions of their routes', async () => {
  stubFetch({ '/v5/stoptimes': stopTimesPayload(Date.now(), [{ minutes: 3.5 }]) });
  const message = await ACTIONS.search_stops(createFakeGladys(), {
    fields: { query: 'langford exch jacklin bay e' },
    config,
  });
  assert.match(message.fr, /^Collez un code dans « Arrêts »/);
  assert.match(
    message.fr,
    /101632 — Victoria – Langford Exch \(Jacklin Rd\) Bay E \(17 → Downtown\)/,
  );
});

test('search_stops still lists the stops when Transitous does not answer', async () => {
  stubFetch({ '/v5/stoptimes': { status: 503, body: '' } });
  const message = await ACTIONS.search_stops(createFakeGladys(), {
    fields: { query: '101632' },
    config,
  });
  assert.match(message.en, /^101632 — Victoria – Langford Exch \(Jacklin Rd\) Bay E$/m);
  const none = await ACTIONS.search_stops(createFakeGladys(), {
    fields: { query: 'zzzz qqqq' },
    config,
  });
  assert.match(none.en, /No stop matches "zzzz qqqq" in the systems in use/);
  // The systems in use bound the search: no Kelowna stop for a Victoria home,
  // but every system once none is in use.
  const kelowna = await ACTIONS.search_stops(createFakeGladys(), {
    fields: { query: 'orchard park exchange' },
    config,
  });
  assert.match(kelowna.en, /^No stop matches/);
  const anywhere = await ACTIONS.search_stops(createFakeGladys(), {
    fields: { query: 'orchard park exchange bay g' },
    config: normalizeConfig({}),
  });
  assert.match(anywhere.en, /103079 — Kelowna – Orchard Park Exchange Bay G/);
});

test('a system publishing no trip: its timetable stands in, marked "~", or nothing is said', async () => {
  const now = Math.floor(Date.now() / 1000);
  const calls = stubFetch({
    [TRIP_UPDATES]: encodeFeed({ timestamp: now }),
    '/v5/stoptimes': stopTimesPayload(Date.now() + 30_000, [{ minutes: 7 }]),
  });
  const gladys = createFakeGladys();
  const victoria = normalizeConfig({ stops: '101632', watch_lines: false, language: 'en' });
  await pollDevice(gladys, { external_id: 'transit-stop:101632' }, victoria);
  const byFeature = Object.fromEntries(
    gladys.published.map((state) => [state.featureExternalId, state.state ?? state.text]),
  );
  assert.equal(byFeature['transit-stop:101632:departures'], '17 ~7 min');
  assert.equal(calls.filter((call) => call.url.includes('/v5/stoptimes')).length, 1);

  // Kelowna: no timetable either (Transitous does not load it): an error,
  // never "no departure", and no request to Transitous.
  const kelowna = normalizeConfig({ stops: '103079', watch_lines: false, language: 'en' });
  const [blueprint] = buildBlueprints(createFakeGladys(), kelowna);
  await assert.rejects(blueprint.read(kelowna), (err) =>
    /Kelowna: no service or an empty real-time feed right now/.test(err.userMessage.en),
  );
  assert.equal(calls.filter((call) => call.url.includes('/v5/stoptimes')).length, 1);
});

test('a timetable departure beyond 12 hours is never published as 999 with "~1013 min"', async () => {
  const now = Math.floor(Date.now() / 1000);
  assert.equal(FALLBACK_HORIZON_MINUTES, 720);
  clearFallbackCache();
  stubFetch({
    [TRIP_UPDATES]: encodeFeed({ timestamp: now }),
    '/v5/stoptimes': stopTimesPayload(Date.now() + 30_000, [{ minutes: 700 }, { minutes: 1013 }]),
  });
  const gladys = createFakeGladys();
  const victoria = normalizeConfig({ stops: '101632', watch_lines: false, language: 'en' });
  await pollDevice(gladys, { external_id: 'transit-stop:101632' }, victoria);
  const byFeature = Object.fromEntries(
    gladys.published.map((state) => [state.featureExternalId, state.state ?? state.text]),
  );
  assert.equal(byFeature['transit-stop:101632:departures'], '17 ~700 min');
  assert.equal(byFeature['transit-stop:101632:departure_1'], 700);
  assert.equal(byFeature['transit-stop:101632:departure_2'], NO_DEPARTURE_MINUTES);
  assert.equal(byFeature['transit-stop:101632:departure_2_route'], '');

  // Only buses beyond 12 hours: nothing is known, never "No upcoming departure"
  // without a "~" (the board stays as it was, then goes unknown).
  clearFallbackCache();
  clearRealtimeCache();
  stubFetch({
    [TRIP_UPDATES]: encodeFeed({ timestamp: now }),
    '/v5/stoptimes': stopTimesPayload(Date.now() + 30_000, [{ minutes: 1013 }]),
  });
  const [blueprint] = buildBlueprints(createFakeGladys(), victoria);
  await assert.rejects(blueprint.read(victoria), NoRealtimeError);
});

test('a stop shared by two systems is named after the bigger one', () => {
  // 100003 is served by Victoria (48) and Cowichan Valley (10).
  assert.equal(namePrefix('100003'), 'Victoria – ');
  assert.equal(namePrefix('101632'), 'Victoria – ');
  assert.equal(namePrefix('103079'), 'Kelowna – ');
});
