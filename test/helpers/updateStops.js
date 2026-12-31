// -----------------------------------------------------------------------------
// The smallest GTFS archives scripts/update-stops.mjs reads: a ZIP of stored
// files, and the script run on them in a folder of its own.
// -----------------------------------------------------------------------------

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const SCRIPT = fileURLToPath(new URL('../../scripts/update-stops.mjs', import.meta.url));

/**
 * @param {Record<string, string[]>} files name → lines
 * @returns {Buffer}
 */
export function zipOf(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [file, lines] of Object.entries(files)) {
    const [name, data] = [Buffer.from(file), Buffer.from(lines.join('\n'))];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(Buffer.concat(centrals).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/**
 * `npm run update-stops -- <args>` over a table in place.
 * @param {unknown[][]} known the stops of the table in place
 * @param {Record<string, Buffer>} archives by file name
 * @param {string[]} args the arguments of the script, relative to its folder
 * @returns {Promise<{ stops: unknown[][], retired: string[] }>} the new table
 */
export async function updateStops(known, archives, args) {
  const dir = mkdtempSync(join(tmpdir(), 'update-stops-'));
  try {
    mkdirSync(join(dir, 'gtfs'));
    writeFileSync(join(dir, 'gtfs/stops.json'), JSON.stringify({ stops: known, retired: [] }));
    for (const [name, zip] of Object.entries(archives)) writeFileSync(join(dir, name), zip);
    await promisify(execFile)(process.execPath, [SCRIPT, ...args], { cwd: dir });
    return JSON.parse(readFileSync(join(dir, 'gtfs/stops.json'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
