// -----------------------------------------------------------------------------
// The rapid line status, from the GTFS-Realtime service alerts of each system.
// -----------------------------------------------------------------------------

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  classifyAlert,
  fetchLineStatus,
  boundMessage,
  isActive,
  MAX_MESSAGE,
  LINE_STATUS,
  parseAlerts,
  pickText,
} from '../src/api/lines.js';
import { clearRealtimeCache, setPolledStops } from '../src/api/realtime.js';
import { currentLines } from '../src/api/lines.js';
import { decodeAlerts } from '../src/api/gtfsRealtime.js';
import { normalizeConfig } from '../src/config.js';
import { NETWORK } from '../src/network.js';
import { alertsFeed, lineAlert, routeOf } from './helpers/fixtures.js';
import { restoreFetch, stubFetch } from './helpers/stubFetch.js';

const NOW_MS = 1_760_100_000_000;
const NOW = NOW_MS / 1000;
const VICTORIA_ALERTS = NETWORK.realtime.alertsUrl(48);
const KELOWNA_ALERTS = NETWORK.realtime.alertsUrl(47);
const NANAIMO_ALERTS = NETWORK.realtime.alertsUrl(41);
/** Every system with a rapid line. */
const ALL = normalizeConfig({ operators: ['48', '47', '41'] });
const EVERY_FEED = (feed) => ({
  [VICTORIA_ALERTS]: feed,
  [KELOWNA_ALERTS]: feed,
  [NANAIMO_ALERTS]: feed,
});

const feedAt = (alerts) => alertsFeed(alerts, NOW);
const statuses = (status) => Object.fromEntries(status.lines.map((line) => [line.id, line.status]));
const read = (alerts, language = 'en') =>
  parseAlerts(decodeAlerts(alertsFeed(alerts)), { language, now: NOW_MS });

beforeEach(() => clearRealtimeCache());
afterEach(() => restoreFetch());

test('no alert: every line runs normally', () => {
  const status = read([]);
  assert.ok(status.lines.every((line) => line.status === LINE_STATUS.NORMAL && !line.message));
  assert.deepEqual(
    status.lines.map((line) => line.id),
    NETWORK.lines.map((line) => line.id),
  );
});

test('a line alert disrupts its line only, with its message', () => {
  const status = read([lineAlert('vic_95')], 'fr');
  assert.equal(statuses(status)['vic_95'], LINE_STATUS.DISRUPTED);
  assert.equal(statuses(status)['kel_97'], LINE_STATUS.NORMAL);
  // No French text: the English one rather than nothing.
  assert.equal(
    status.lines.find((line) => line.id === 'vic_95').message,
    '95: detour on Douglas St.',
  );
});

test('accessibility and future alerts leave the line running', () => {
  const status = read([
    // An elevator: an accessibility issue.
    lineAlert('kel_97', 'Elevator out of service', { effect: 11 }),
    // Next weekend's closure, announced today.
    lineAlert('vic_95', 'Weekend closure', {
      activePeriods: [{ start: NOW + 86_400 * 5, end: NOW + 86_400 * 6 }],
    }),
  ]);
  assert.ok(status.lines.every((line) => line.status === LINE_STATUS.NORMAL));
});

test('an alert naming a stop of the route is a notice, never a disruption', () => {
  // Most alerts name a stop: a stop closed, a stop some trips do not serve.
  const closed = lineAlert('nan_1', 'Terminal Ave at Comox Rd will be closed.', {
    effect: 1, // NO_SERVICE, at that stop
    severity: 4,
    informedEntities: [{ routeId: routeOf('nan_1'), stopId: '110471' }],
  });
  const status = read([closed]);
  assert.equal(statuses(status)['nan_1'], LINE_STATUS.NOTICE);
  assert.equal(
    status.lines.find((line) => line.id === 'nan_1').message,
    'Terminal Ave at Comox Rd will be closed.',
  );
  assert.equal(statuses(status)['vic_95'], LINE_STATUS.NORMAL);
  // A route-wide alert of the same line still wins over the stop notice.
  const both = read([closed, lineAlert('nan_1', 'No service on route 1.')]);
  assert.equal(statuses(both)['nan_1'], LINE_STATUS.DISRUPTED);
  assert.equal(both.lines.find((line) => line.id === 'nan_1').message, 'No service on route 1.');
  // The sisters' rule, kept in the code: a stop alert leaves the line alone.
  const sisters = parseAlerts(decodeAlerts(alertsFeed([closed])), {
    language: 'en',
    now: NOW_MS,
    stopAlertsAsNotices: false,
  });
  assert.equal(statuses(sisters)['nan_1'], LINE_STATUS.NORMAL);
});

test('a detour is a notice, the worst status wins, messages of that status only', () => {
  const status = read([
    lineAlert('nan_1', 'Buses run on a modified schedule.', { effect: 6 }),
    lineAlert('kel_97', 'Detour on Harvey Ave.', { effect: 4 }),
    lineAlert('kel_97', 'No service between Orchard Park and UBCO.'),
  ]);
  assert.equal(statuses(status)['nan_1'], LINE_STATUS.NOTICE);
  const rapid = status.lines.find((line) => line.id === 'kel_97');
  assert.equal(rapid.status, LINE_STATUS.DISRUPTED);
  assert.equal(rapid.message, 'No service between Orchard Park and UBCO.');
});

test('helpers: texts, periods, effects', () => {
  const texts = [
    { text: 'Hello', language: 'en-CA' },
    { text: 'Bonjour', language: 'fr' },
  ];
  assert.equal(pickText(texts, 'fr'), 'Bonjour');
  assert.equal(pickText(texts, 'en'), 'Hello');
  assert.equal(pickText([{ text: 'Only' }], 'fr'), 'Only');
  assert.equal(pickText(undefined, 'fr'), '');
  assert.equal(isActive({ activePeriods: [] }, NOW), true);
  assert.equal(isActive({ activePeriods: [{ start: NOW - 10 }] }, NOW), true);
  assert.equal(isActive({ activePeriods: [{ end: NOW - 10 }] }, NOW), false);
  assert.equal(classifyAlert({ effect: 3 }), LINE_STATUS.DISRUPTED);
  assert.equal(classifyAlert({ effect: 7, severity: 4 }), LINE_STATUS.DISRUPTED);
  assert.equal(classifyAlert({ effect: 7 }), LINE_STATUS.NOTICE);
});

test('a generic title, or none, gives way to the description, on one line', async () => {
  const described = (lineId, title, description, stopId) =>
    lineAlert(lineId, title, {
      effect: 4, // DETOUR: a notice
      informedEntities: [{ routeId: routeOf(lineId), ...(stopId ? { stopId } : {}) }],
      headerText: title === null ? [] : [{ text: title, language: 'en' }],
      descriptionText: description === null ? [] : [{ text: description, language: 'en' }],
    });
  stubFetch({
    [VICTORIA_ALERTS]: feedAt([
      described('vic_95', 'STOP CLOSURE', 'All routes servicing the stop\r\n will use Bay C'),
    ]),
    [KELOWNA_ALERTS]: feedAt([
      // No title at all: the description.
      described('kel_97', null, 'Route 97 at Okanagan College: the stop is closed.', '103028'),
    ]),
    [NANAIMO_ALERTS]: feedAt([
      // A real title is kept; a generic title without description too, tidied.
      described('nan_1', 'Route 1 departure time changed', 'Long text.'),
      described('nan_1', 'SERVICE NOTICE', null),
    ]),
  });
  const status = await fetchLineStatus(ALL, { now: NOW_MS });
  const message = (id) => status.lines.find((line) => line.id === id).message;
  assert.equal(message('vic_95'), 'All routes servicing the stop will use Bay C');
  assert.equal(message('kel_97'), 'Route 97 at Okanagan College: the stop is closed.');
  assert.equal(message('nan_1'), 'Route 1 departure time changed · Service Notice');
  assert.equal(statuses(status)['kel_97'], LINE_STATUS.NOTICE);
});

test('the status is read from the open alerts feed of each system, without a key', async () => {
  const calls = stubFetch(EVERY_FEED(feedAt([lineAlert('vic_95')])));
  const status = await fetchLineStatus(ALL, { now: NOW_MS });
  assert.equal(statuses(status)['vic_95'], LINE_STATUS.DISRUPTED);
  assert.deepEqual(
    calls.map((call) => call.url).sort(),
    [NANAIMO_ALERTS, KELOWNA_ALERTS, VICTORIA_ALERTS].sort(),
  );
  // Some operators refuse a strict protobuf Accept header (HTTP 406): */* is kept.
  assert.match(calls[0].headers.Accept, /\*\/\*/);
  assert.match(
    calls[0].url,
    /^https:\/\/bct\.tmix\.se\/gtfs-realtime\/alerts\.pb\?operatorIds=\d+$/,
  );
});

test('the lines shown are those of the systems in use, never the others', async () => {
  // Nothing chosen: the systems of the polled stops.
  setPolledStops([{ id: '103079' }]);
  assert.deepEqual(
    currentLines(normalizeConfig()).map((line) => line.id),
    ['kel_97'],
  );
  const calls = stubFetch({ [KELOWNA_ALERTS]: feedAt([]) });
  const status = await fetchLineStatus(normalizeConfig(), { now: NOW_MS });
  assert.deepEqual(
    status.lines.map((line) => line.id),
    ['kel_97'],
  );
  assert.deepEqual(
    calls.map((call) => call.url),
    [KELOWNA_ALERTS],
  );
  // Chosen: those systems only, whatever the stops.
  assert.deepEqual(
    currentLines(normalizeConfig({ operators: ['41', '13'] })).map((line) => line.id),
    ['nan_1'],
  );
  assert.deepEqual(currentLines(normalizeConfig({ operators: ['13'] })), []);
});

test('a system whose alerts fail has its lines unknown, the others are read', async () => {
  stubFetch({
    [VICTORIA_ALERTS]: feedAt([lineAlert('vic_95')]),
    [KELOWNA_ALERTS]: { status: 503, body: 'down' },
    // A stale feed says nothing about now.
    [NANAIMO_ALERTS]: alertsFeed([], NOW - 11 * 60),
  });
  const status = await fetchLineStatus(ALL, { now: NOW_MS });
  assert.deepEqual(statuses(status), {
    vic_95: LINE_STATUS.DISRUPTED,
    kel_97: LINE_STATUS.UNKNOWN,
    nan_1: LINE_STATUS.UNKNOWN,
  });
  // Every system failing: the error, for the outage path of the device.
  stubFetch(EVERY_FEED({ status: 404, body: 'gone' }));
  await assert.rejects(fetchLineStatus(ALL, { now: NOW_MS }), /HTTP 404/);
  // A header and no alert: every line normal (the server's empty feed).
  stubFetch(EVERY_FEED(feedAt([])));
  const calm = await fetchLineStatus(ALL, { now: NOW_MS });
  assert.ok(calm.lines.every((line) => line.status === LINE_STATUS.NORMAL));
});

test('only the generic titles give way, and only when every title is one', () => {
  const tidy = (titles, description = 'What happens.') =>
    NETWORK.realtime.tidyAlerts({
      timestamp: 1,
      alerts: [
        {
          headerText: titles.map((text) => ({ text, language: 'en' })),
          descriptionText: [{ text: description, language: 'en' }],
        },
      ],
    }).alerts[0].headerText[0].text;
  assert.equal(tidy(['STOP CLOSURE']), 'What happens.');
  assert.equal(tidy(['detour']), 'What happens.');
  assert.equal(tidy(['Stop Closures']), 'What happens.');
  assert.equal(tidy([]), 'What happens.');
  // A title saying more is kept, as written.
  assert.equal(tidy(['STOP CLOSURE: Douglas at Fort']), 'STOP CLOSURE: Douglas at Fort');
  assert.equal(tidy(['Detour on Douglas']), 'Detour on Douglas');
  // A mix keeps its titles.
  assert.equal(tidy(['DETOUR', 'Detour on Douglas']), 'DETOUR');
  // A blank description does not replace a title.
  assert.equal(tidy(['DETOUR'], ' \r\n '), 'Detour');
  // A huge text is cut before the regular expressions run.
  assert.ok(tidy(['DETOUR'], 'x '.repeat(100_000)).length <= 2_000);
});

test('the messages of one line are told apart, not run together', () => {
  const status = read([
    lineAlert('vic_95', 'The following stops will be closed: A'),
    lineAlert('vic_95', 'The following stops will be closed: B'),
  ]);
  assert.equal(
    status.lines.find((line) => line.id === 'vic_95').message,
    'The following stops will be closed: A · The following stops will be closed: B',
  );
});

test('the real-time feeds are read in HTTPS, one per operator id', () => {
  assert.equal(
    NETWORK.realtime.alertsUrl(48),
    'https://bct.tmix.se/gtfs-realtime/alerts.pb?operatorIds=48',
  );
  assert.equal(
    NETWORK.realtime.tripUpdatesUrl(47),
    'https://bct.tmix.se/gtfs-realtime/tripupdates.pb?operatorIds=47',
  );
});

test('the message of a line is bounded, cut at a word', () => {
  const long = Array.from({ length: 4000 }, (_, index) => `word${index}`).join(' ');
  const status = read([lineAlert('vic_95', long)]);
  const message = status.lines.find((line) => line.id === 'vic_95').message;
  assert.ok(message.length <= MAX_MESSAGE, `length ${message.length}`);
  assert.ok(message.length > MAX_MESSAGE - 20);
  assert.ok(message.endsWith('…'));
  assert.match(message.slice(0, -1), /word\d+$/);
  assert.equal(boundMessage('short'), 'short');
  assert.equal(boundMessage('x'.repeat(MAX_MESSAGE)), 'x'.repeat(MAX_MESSAGE));
  assert.equal(boundMessage('x'.repeat(MAX_MESSAGE + 1)).length, MAX_MESSAGE);
});

test('the rapid lines are pinned to their literal route_id and system', async () => {
  // Written out, never read from NETWORK.lines: a typo there ("97-VIC", a
  // wrong operator) would leave a line "Normal" forever.
  const PINNED = [
    { id: 'vic_95', routeId: '95-VIC', operator: 48 },
    { id: 'kel_97', routeId: '97-KEL', operator: 47 },
    { id: 'nan_1', routeId: '1-NAN', operator: 41 },
  ];
  // Each one is a route of the GTFS table the module ships.
  const table = JSON.parse(
    readFileSync(fileURLToPath(new URL('../gtfs/routes.json', import.meta.url)), 'utf8'),
  );
  for (const { routeId } of PINNED) {
    assert.ok(Object.hasOwn(table.routes, routeId), `${routeId} in gtfs/routes.json`);
  }
  for (const pinned of PINNED) {
    const alert = {
      effect: 1,
      severity: 3,
      informedEntities: [{ agencyId: '0', routeId: pinned.routeId }],
      headerText: [{ text: `${pinned.routeId}: detour.`, language: 'en' }],
    };
    // The alert only in the feed of its own system, the others empty.
    const feeds = {};
    for (const { operator } of PINNED) {
      feeds[`https://bct.tmix.se/gtfs-realtime/alerts.pb?operatorIds=${operator}`] = feedAt(
        operator === pinned.operator ? [alert] : [],
      );
    }
    stubFetch(feeds);
    const status = await fetchLineStatus(ALL, { now: NOW_MS });
    const expected = Object.fromEntries(
      PINNED.map(({ id }) => [id, id === pinned.id ? LINE_STATUS.DISRUPTED : LINE_STATUS.NORMAL]),
    );
    assert.deepEqual(statuses(status), expected, pinned.routeId);
  }
});
