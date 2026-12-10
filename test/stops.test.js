// -----------------------------------------------------------------------------
// The stop table (gtfs/) and the script that generates it.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  directionHeadsign,
  fold,
  normalizeRoute,
  routeLabel,
  searchStops,
  servedBy,
  stopByCode,
  stopOperators,
  stopsNear,
} from '../src/api/stops.js';
import {
  buildHeadsigns,
  buildRoutes,
  mergeStops,
  buildStops,
  parseCsv,
  routeLabel as gtfsRouteLabel,
  zipEntries,
} from '../scripts/update-stops.mjs';
import { readFileSync } from 'node:fs';
import { NETWORK, OPERATORS, operatorById } from '../src/network.js';

test('a stop code gives its name, its position, its GTFS stop_ids and its systems', () => {
  const stop = stopByCode('100002');
  assert.equal(stop.name, 'Legislature Exch');
  assert.deepEqual(stop.ids, ['100002']);
  assert.deepEqual(stop.query, ['100002']);
  assert.equal(stop.scheduleOnly, false);
  assert.deepEqual(stop.operators, [48]);
  // A stop shared by two systems lists both, the bigger first.
  assert.deepEqual(stopOperators('100032'), [48, 10]);
  assert.deepEqual(stopOperators('103079'), [47]);
  assert.deepEqual(stopOperators('000001'), []);
  // Codes are six digits, never padded.
  assert.equal(stopByCode(' 100000 '), stopByCode('100000'));
  assert.equal(stopByCode('100000').name, 'UVic Exch Bay D');
  assert.equal(stopByCode('00100002'), null);
  assert.equal(stopByCode('1000a2'), null);
  assert.equal(stopByCode('__proto__'), null);
});

test('every stop code of the table is six digits and has a known system', () => {
  const raw = JSON.parse(readFileSync(new URL('../gtfs/stops.json', import.meta.url), 'utf8'));
  const systems = new Set();
  for (const stop of raw.stops) {
    assert.match(stop[0], /^\d{6}$/);
    assert.equal(stop.length, 8);
    assert.ok(stop[7].length >= 1);
    for (const id of stop[7]) {
      assert.ok(operatorById(id), `operator ${id}`);
      systems.add(id);
    }
  }
  // Every system of src/network.js has its stops in the table.
  assert.equal(systems.size, OPERATORS.length);
});

test('route ids become the labels riders use; directions are named', () => {
  assert.equal(routeLabel('95-VIC'), '95');
  assert.equal(routeLabel('97-KEL'), '97');
  assert.equal(routeLabel('17'), null);
  assert.equal(routeLabel('nope'), null);
  assert.equal(routeLabel('constructor'), null);
  assert.equal(normalizeRoute(' 017 '), '17');
  assert.equal(normalizeRoute('0'), '0');
  assert.equal(normalizeRoute('45a'), '45A');
  // The headsign most trips of a direction carry.
  assert.match(directionHeadsign('95-VIC', 0), /Downtown|Langford/);
  assert.notEqual(directionHeadsign('95-VIC', 0), directionHeadsign('95-VIC', 1));
  assert.equal(directionHeadsign('95-VIC', undefined), '');
  assert.equal(directionHeadsign('95-VIC', 2), '');
  assert.equal(directionHeadsign('nope', 0), '');
  assert.equal(directionHeadsign('__proto__', 0), '');
  assert.equal(directionHeadsign(undefined, 0), '');
});

test('the stops near a point come closest first, within the radius, in the systems asked', () => {
  // UVic Exch Bay D.
  const near = stopsNear({ lat: 48.46638, lon: -123.30899 }, 350);
  assert.ok(near.length > 1);
  assert.ok(near.every((stop) => stop.distance <= 350));
  assert.deepEqual(
    near.map((stop) => stop.distance),
    [...near.map((stop) => stop.distance)].sort((a, b) => a - b),
  );
  assert.equal(near[0].code, '100000');
  // Another system chosen: nothing of Victoria.
  assert.deepEqual(stopsNear({ lat: 48.46638, lon: -123.30899 }, 350, { operators: [47] }), []);
  assert.equal(
    stopsNear({ lat: 48.46638, lon: -123.30899 }, 350, { operators: [47, 48] }).length,
    near.length,
  );
});

test('the search matches every word of the query, or the code itself, in the systems asked', () => {
  // Two stops of a crossing share a name, not a code.
  const codes = searchStops('douglas fort', { limit: 20 }).map((stop) => stop.code);
  assert.ok(codes.includes('100032') && codes.includes('100034'), codes.join());
  assert.equal(searchStops('100032')[0].code, '100032');
  assert.deepEqual(searchStops('   '), []);
  assert.equal(fold('Côte-des-Neiges'), 'cote des neiges');
  assert.ok(searchStops('orchard park exchange').length > 0);
  assert.deepEqual(searchStops('orchard park exchange', { operators: [48] }), []);
  // A code typed whole is found in any system.
  assert.equal(searchStops('103079', { operators: [48] })[0].code, '103079');
  assert.equal(servedBy(stopByCode('100032'), []), true);
  assert.equal(servedBy(stopByCode('100032'), [10]), true);
  assert.equal(servedBy(stopByCode('100032'), [47]), false);
});

test('the route labels of the BC feeds: the short name', () => {
  assert.equal(
    gtfsRouteLabel({ route_id: '95-VIC', route_short_name: '95', route_long_name: 'Langford' }),
    '95',
  );
  assert.equal(
    gtfsRouteLabel({ route_id: '1A-TSK', route_short_name: '1A', route_long_name: 'Kitimat' }),
    '1A',
  );
});

test('the direction names: the headsign most trips carry, per route and direction', () => {
  assert.deepEqual(
    buildHeadsigns([
      { route_id: '21-VIC', direction_id: '0', trip_headsign: 'Interurban to Camosun only' },
      { route_id: '21-VIC', direction_id: '0', trip_headsign: 'Interurban to VI Tech Park' },
      { route_id: '21-VIC', direction_id: '0', trip_headsign: 'Interurban to Camosun only' },
      { route_id: '21-VIC', direction_id: '1', trip_headsign: 'Downtown' },
      { route_id: '2-KEL', direction_id: '', trip_headsign: 'North End Shuttle' },
      { route_id: '3-KEL', direction_id: '1', trip_headsign: '' },
    ]),
    {
      '2-KEL': ['North End Shuttle', ''],
      '21-VIC': ['Interurban to Camosun only', 'Downtown'],
    },
  );
});

test('the stop tables of the systems merge: a shared stop lists both, the bigger first', () => {
  const victoria = [['100032', 'Douglas St at Fort St', 48.4, -123.3, ['100032'], ['100032']]];
  const cowichan = [
    ['100032', 'Douglas at Fort', 48.4, -123.3, ['100032'], ['100032']],
    ['108070', 'Duncan', 48.7, -123.7, ['108070'], ['108070'], 1],
  ];
  assert.deepEqual(
    mergeStops([
      { id: 48, stops: victoria },
      { id: 10, stops: cowichan },
    ]),
    [
      ['100032', 'Douglas St at Fort St', 48.4, -123.3, ['100032'], ['100032'], 0, [48, 10]],
      ['108070', 'Duncan', 48.7, -123.7, ['108070'], ['108070'], 1, [10]],
    ],
  );
});

test('the CSV parser handles quotes, commas in fields and a byte order mark', () => {
  const rows = parseCsv('﻿stop_id,stop_name\r\n1,"Main St, ""North"""\n2,Plain\n');
  assert.deepEqual(rows, [
    { stop_id: '1', stop_name: 'Main St, "North"' },
    { stop_id: '2', stop_name: 'Plain' },
  ]);
});

test('the stop table groups the platforms of a station under its code', () => {
  const rows = parseCsv(
    [
      'stop_id,stop_code,stop_name,stop_lat,stop_lon,location_type,parent_station',
      'S,3009,RIDEAU,45.4262,-75.6917,1,',
      'A,3009,RIDEAU A,45.4261,-75.6916,0,S',
      'B,3009,RIDEAU B,45.4263,-75.6918,0,S',
      'E,,RIDEAU ENTRANCE,45.4263,-75.6918,2,S',
      'X,0513,WOODROFFE / STRANDHERD,45.27,-75.75,0,',
      'Y,0513,STRANDHERD / WOODROFFE,45.27,-75.75,0,',
      'Z,,NO CODE,45,-75,0,',
    ].join('\n'),
  );
  const stops = buildStops(rows, (row) => row.stop_name);
  assert.deepEqual(stops, [
    ['0513', 'WOODROFFE / STRANDHERD', 45.27, -75.75, ['X', 'Y'], ['X', 'Y']],
    ['3009', 'RIDEAU', 45.4262, -75.6917, ['S', 'A', 'B'], ['S']],
  ]);
  assert.equal(gtfsRouteLabel({ route_id: '1', route_short_name: '099' }), '99');
  // A network versioning its route_ids (ETS): the short name maps too.
  assert.deepEqual(
    buildRoutes([
      { route_id: '201-20786', route_short_name: '201' },
      { route_id: '201-20801', route_short_name: '201' },
      { route_id: '7', route_short_name: '7' },
    ]),
    { 7: '7', 201: '201', '201-20786': '201', '201-20801': '201' },
  );
  assert.equal(
    gtfsRouteLabel({ route_id: '2', route_short_name: '', route_long_name: 'Expo Line' }),
    'Expo Line',
  );
});

test('the ZIP reader finds a deflated file in an archive', () => {
  const name = Buffer.from('stops.txt');
  const content = Buffer.from('stop_id\n1\n');
  const data = deflateRawSync(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const centralOffset = local.length + name.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  const zip = Buffer.concat([local, name, data, central, name, end]);
  const entries = zipEntries(zip);
  assert.equal(entries.get('stops.txt')().toString(), 'stop_id\n1\n');
  assert.throws(() => zipEntries(Buffer.alloc(40)), /Not a ZIP/);
});

test('the Open Data Terms of Use travel with the data and every text', () => {
  const url = NETWORK.gtfs.termsUrl;
  assert.equal(url, 'https://www.bctransit.com/open-data/terms-of-use/');
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  for (const path of ['README.md', 'docs/en.md', 'docs/fr.md', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(read(path).includes(url), `${path} lacks the terms URL`);
  }
  for (const path of ['gtfs/stops.json', 'gtfs/routes.json']) {
    assert.equal(JSON.parse(read(path)).terms, url, `${path} lacks the terms field`);
  }
  assert.ok(read('scripts/update-stops.mjs').includes('NETWORK.gtfs.termsUrl'));
});
