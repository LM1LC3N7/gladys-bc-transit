// -----------------------------------------------------------------------------
// The stop BC Transit renumbered, in a new table (scripts/update-stops.mjs).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPERATORS } from '../src/network.js';
import { updateStops, zipOf } from './helpers/updateStops.js';

test('update-stops keeps the old number of a renumbered stop, read by the new one', async () => {
  const archive = zipOf({
    'stops.txt': [
      'stop_id,stop_code,stop_name,stop_lat,stop_lon',
      '140335,140335,Hollywood,49.89104,-119.3981',
    ],
    'routes.txt': ['route_id,route_short_name', '14-KEL,14'],
    'trips.txt': ['route_id,trip_id,direction_id,trip_headsign', '14-KEL,T,0,North'],
    'stop_times.txt': ['trip_id,stop_id', 'T,140335'],
  });
  const { stops, retired } = await updateStops(
    [['140322', 'Hollywood', 49.89136, -119.39789, ['140322'], ['140322'], 0, [47]]],
    Object.fromEntries(OPERATORS.map(({ id }) => [`${id}.zip`, archive])),
    ['.'],
  );
  assert.deepEqual(retired, ['140322']);
  assert.deepEqual(
    stops.map(([code, , , , ids, query]) => [code, ids, query]),
    [
      ['140322', ['140322', '140335'], ['140335']],
      ['140335', ['140335'], ['140335']],
    ],
  );
});
