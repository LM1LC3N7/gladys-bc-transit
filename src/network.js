// -----------------------------------------------------------------------------
// The transit systems this integration serves: the buses of British Columbia
// outside Metro Vancouver (Victoria, Kelowna, Nanaimo, Kamloops… 35 feeds),
// all published by one open data server, one feed per "operator id".
//
// Everything that names the systems, their feeds or their lines lives here,
// so the rest of the code reads "the network", "the lines" — and the sister
// integrations (TransLink, OC Transpo, RTC Québec, TTC, Calgary Transit, ETS
// Edmonton, YRT, MiWay, London) differ from this one by this file, their gtfs/
// folder and their texts, not by their logic. What is new here: several
// systems in one integration (`OPERATORS`), each stop knowing its own.
//
// No displayed name carries the operator's brand: its open data terms forbid
// the use of its trade-marks, official marks and domain name. A device reads
// "Victoria – Douglas at Fort", the operator is only named where the terms ask
// for it, as the source of the data.
// -----------------------------------------------------------------------------

/** The open data server: GTFS and GTFS-Realtime, one feed per operator id. */
const SERVER = 'https://bct.tmix.se';

/**
 * The systems, by the operator id of their feeds, as listed on the open data
 * page (https://www.bctransit.com/open-data/, read 2026-12-10). One id may
 * serve several of the systems the page lists (13 is the whole Fraser Valley).
 *
 * - `name`: what riders call the place, the prefix of the device names;
 * - `label`: the choice in the configuration, with the towns it covers;
 * - `transitous`: the Transitous feed of the system (`ca-bc-<name>_<stop_id>`),
 *   null when Transitous does not load it (no timetable fallback, no
 *   directions there). Checked stop by stop on 2026-12-10.
 *
 * The ids are forever: they are the values the configuration stores.
 * @type {{ id: number, name: string, label: string, transitous: string | null }[]}
 */
export const OPERATORS = [
  { id: 48, name: 'Victoria', label: 'Victoria (Capital Region)', transitous: 'Victoria-Transit' },
  { id: 47, name: 'Kelowna', label: 'Kelowna (Central Okanagan)', transitous: null },
  { id: 41, name: 'Nanaimo', label: 'Nanaimo', transitous: 'Nanaimo-Transit' },
  { id: 46, name: 'Kamloops', label: 'Kamloops', transitous: 'Kamloops-Transit' },
  {
    id: 13,
    name: 'Fraser Valley',
    label: 'Fraser Valley (Abbotsford, Mission, Chilliwack, Agassiz-Harrison, Hope)',
    transitous: 'Fraser-Valley-Transit',
  },
  {
    id: 22,
    name: 'Prince George',
    label: 'Prince George and Bulkley-Nechako',
    transitous: 'Prince-George-Transit',
  },
  {
    id: 14,
    name: 'North Okanagan',
    label: 'North Okanagan (Vernon) and Shuswap',
    transitous: 'North-Okanagan-Transit',
  },
  {
    id: 15,
    name: 'South Okanagan',
    label: 'South Okanagan-Similkameen (Penticton)',
    transitous: 'South-Okanagan-Transit',
  },
  { id: 45, name: 'Comox Valley', label: 'Comox Valley', transitous: 'Comox-Valley-Transit' },
  {
    id: 10,
    name: 'Cowichan Valley',
    label: 'Cowichan Valley (Duncan)',
    transitous: 'Cowichan-Valley-Transit',
  },
  {
    id: 12,
    name: 'Campbell River',
    label: 'Campbell River',
    transitous: 'Campbell-River-Transit',
  },
  {
    id: 20,
    name: 'West Kootenay',
    label: 'West Kootenay (Nelson, Castlegar, Trail)',
    transitous: 'West-Kootenay-Transit',
  },
  {
    id: 21,
    name: 'East Kootenay',
    label: 'East Kootenay (Cranbrook, Kimberley, Elk Valley, Columbia Valley)',
    transitous: 'East-Kootenay-Transit',
  },
  { id: 44, name: 'Whistler', label: 'Whistler', transitous: 'Whistler-Transit' },
  { id: 43, name: 'Squamish', label: 'Squamish', transitous: 'Squamish-Transit' },
  {
    id: 18,
    name: 'Sunshine Coast',
    label: 'Sunshine Coast (Sechelt, Gibsons)',
    transitous: 'Sunshine-Coast-Transit',
  },
  { id: 29, name: 'Powell River', label: 'Powell River', transitous: 'Powell-River-Transit' },
  { id: 11, name: 'Port Alberni', label: 'Port Alberni', transitous: 'Port-Alberni-Transit' },
  {
    id: 26,
    name: 'Kitimat-Stikine',
    label: 'Kitimat-Stikine (Terrace, Kitimat, Hazeltons)',
    transitous: null,
  },
  {
    id: 23,
    name: 'Prince Rupert',
    label: 'Prince Rupert and Port Edward',
    transitous: 'Prince-Rupert-Transit',
  },
  { id: 28, name: 'Fort St. John', label: 'Fort St. John', transitous: 'Fort-St-John-Transit' },
  { id: 27, name: 'Dawson Creek', label: 'Dawson Creek', transitous: 'Dawson-Creek-Transit' },
  { id: 32, name: 'Quesnel', label: 'Quesnel', transitous: null },
  { id: 33, name: 'Williams Lake', label: 'Williams Lake', transitous: null },
  { id: 36, name: 'Revelstoke', label: 'Revelstoke', transitous: null },
  { id: 37, name: 'Merritt', label: 'Merritt', transitous: null },
  { id: 16, name: 'Creston Valley', label: 'Creston Valley', transitous: 'Creston-Transit' },
  {
    id: 17,
    name: 'Mount Waddington',
    label: 'Mount Waddington (Port Hardy, Port McNeill)',
    transitous: null,
  },
  { id: 39, name: 'Salt Spring Island', label: 'Salt Spring Island', transitous: null },
  { id: 31, name: 'Smithers', label: 'Smithers', transitous: null },
  { id: 51, name: 'West Coast', label: 'West Coast (Tofino, Ucluelet)', transitous: null },
  { id: 50, name: 'Pemberton Valley', label: 'Pemberton Valley', transitous: null },
  { id: 35, name: 'Clearwater', label: 'Clearwater', transitous: null },
  { id: 34, name: '100 Mile House', label: '100 Mile House', transitous: null },
  {
    id: 38,
    name: 'Ashcroft',
    label: 'Ashcroft, Cache Creek and Clinton',
    transitous: null,
  },
];

const BY_ID = new Map(OPERATORS.map((operator) => [operator.id, operator]));

/**
 * The system of an operator id, or null for an id the integration does not
 * know (a typo in an old configuration, a system opened since).
 * @param {unknown} id
 */
export function operatorById(id) {
  const value = Number(id);
  return Number.isInteger(value) ? (BY_ID.get(value) ?? null) : null;
}

/**
 * The TripUpdates feed of one operator id.
 * @param {number} id
 */
export function tripUpdatesUrl(id) {
  return `${SERVER}/gtfs-realtime/tripupdates.pb?operatorIds=${id}`;
}

/**
 * The service alerts feed of one operator id.
 * @param {number} id
 */
export function alertsUrl(id) {
  return `${SERVER}/gtfs-realtime/alerts.pb?operatorIds=${id}`;
}

/**
 * The static GTFS of one operator id (a ZIP rebuilt every night).
 * @param {number} id
 */
export function gtfsUrl(id) {
  return `${SERVER}/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=${id}`;
}

/** The longest alert text read before tidying: the message is cut at 500 anyway. */
const MAX_ALERT_TEXT = 2_000;

/**
 * An alert text on one line (some come in lines, CR LF).
 * @param {unknown} text
 */
export function flattenAlertText(text) {
  return String(text ?? '')
    .slice(0, MAX_ALERT_TEXT)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generic titles in the feeds ("STOP CLOSURE" over "All routes servicing the
 * stop at Johnson and Douglas will…"): the news is in the description.
 */
const GENERIC_TITLE = /^(STOP CLOSURE|STOP CLOSURES|DETOUR|SERVICE NOTICE|SERVICE CHANGE|NOTICE)$/i;

/** A title in capitals, tidied: "STOP CLOSURE" → "Stop Closure". */
function tidyCapitals(text) {
  const value = String(text ?? '').trim();
  if (/[a-z]/.test(value)) return value;
  return value
    .toLowerCase()
    .replace(/(^|[\s/(&-])(\p{L})/gu, (_, before, l) => before + l.toUpperCase());
}

export const NETWORK = {
  /**
   * How the messages name the source as a whole: the province, never the
   * operator's brand (its terms exclude its marks).
   */
  operator: 'BC',
  /**
   * The prefix of a stop whose system is unknown (a code missing from the
   * table); a known stop takes its system's name: "Victoria – ".
   */
  stopPrefix: 'BC – ',
  /** The language of the texts when the user did not choose one. */
  defaultLanguage: 'en',
  /** Stop codes are 6 digits, never typed shorter: no padding. */
  stopCodeDigits: null,

  /**
   * The static GTFS the stop table (gtfs/stops.json, gtfs/routes.json) is
   * generated from, by `npm run update-stops`: one archive per operator id,
   * under the operator's Open Data Terms of Use (a limited, revocable licence
   * to use, reproduce and redistribute, the operator named as the source).
   */
  gtfs: {
    url: gtfsUrl,
    termsUrl: 'https://www.bctransit.com/open-data/terms-of-use/',
    stopName: (row) =>
      String(row.stop_name ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    /**
     * The stops BC Transit gave another number, old → new: same name, same direction, 39 m
     * apart, same route 14, checked by hand against the GTFS of 2026-12-31. When in doubt,
     * the old one is only retired (see `keepKeys` in scripts/update-stops.mjs).
     */
    renumbered: { 140322: '140335' },
    keepStop: () => true,
    scheduleOnlyRoutes: [],
    routeLabel: () => null,
  },

  /**
   * The real time, open: no key, no account, one feed per operator id. The
   * TripUpdates carry the stop_ids, trip_ids and route_ids of the static GTFS
   * (2026-12-10: every stop time update of Victoria and Kelowna on a stop of
   * the table). An operator id the server does not know answers a feed with
   * its header and nothing else, 15 bytes: see `NoRealtimeError` in
   * src/api/realtime.js.
   */
  realtime: {
    keyless: true,
    keyLabel: null,
    portal: 'https://www.bctransit.com/open-data/',
    tripUpdatesUrl,
    alertsUrl,
    alertsFormat: 'pb',
    /**
     * Most alerts name a route AND a stop (a stop closed, a stop moved): an
     * alert naming a stop of a watched route is a notice for the route, never
     * a disruption.
     */
    stopAlertsAsNotices: true,
    /** @param {string} url */
    authorize: (url) => ({ url, headers: {} }),
    /**
     * A generic title in capitals gives way to the description, flattened to
     * one line; any other title is kept.
     * @param {{ timestamp: number, alerts: object[] }} feed
     */
    tidyAlerts: (feed) => ({
      ...feed,
      alerts: feed.alerts.map((alert) => {
        const titles = alert.headerText ?? [];
        const generic =
          titles.length > 0 &&
          titles.every((entry) => GENERIC_TITLE.test(String(entry?.text ?? '').trim()));
        const description = (alert.descriptionText ?? [])
          .map((entry) => ({ ...entry, text: flattenAlertText(entry?.text) }))
          .filter((entry) => entry.text);
        if ((generic || titles.length === 0) && description.length > 0) {
          return { ...alert, headerText: description };
        }
        return {
          ...alert,
          headerText: titles.map((entry) => ({
            ...entry,
            text: flattenAlertText(generic ? tidyCapitals(entry?.text) : entry?.text),
          })),
        };
      }),
    }),
  },

  /**
   * The rapid lines whose alerts make the "lines" device: one per system that
   * has one. `routeIds` are the GTFS route_id values; `operator` the system
   * the line belongs to (the device only shows the lines of the systems in
   * use). The `id` keys are forever: Gladys keys the features, the history
   * and the scenes on them.
   */
  lines: [
    {
      id: 'vic_95',
      operator: 48,
      routeIds: ['95-VIC'],
      name: { en: 'Victoria 95', fr: 'Victoria 95' },
    },
    {
      id: 'kel_97',
      operator: 47,
      routeIds: ['97-KEL'],
      name: { en: 'Kelowna 97', fr: 'Kelowna 97' },
    },
    { id: 'nan_1', operator: 41, routeIds: ['1-NAN'], name: { en: 'Nanaimo 1', fr: 'Nanaimo 1' } },
  ],
  /** The device and widget names: "BC – Rapid lines". */
  linesName: { en: 'Rapid lines', fr: 'Lignes rapides' },

  /** No docked bike share. */
  bike: null,

  /** The search example of the "Find a stop" answers: a landmark. */
  examples: { search: 'Douglas' },
};
