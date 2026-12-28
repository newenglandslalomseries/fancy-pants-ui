// Data validation for race results.
//
// The Raw Results sheet (one row per station punch) is the source of truth.
// The Results sheet (one row per run) is computed from it by spreadsheet
// formulas. validateRace() inspects both and returns a flat list of issues;
// all error reporting in the Results app is driven from that list.

import { parseToNumeric, MIN_TIME_SAMPLE, MAX_TIME_SAMPLE } from './results.js';

// --- Raw Results sheet columns ---
export const RAW_TIMESTAMP = 'Timestamp';
export const RAW_BIB = 'Bib #';
export const RAW_RUN = 'Run #';
export const RAW_STATION = 'Station';
export const RAW_TIME = 'Converted Time';

// --- Results sheet columns ---
export const RES_BIB = 'Bib #';
export const RES_RUN = 'Run #';
export const RES_NAME = 'Name';
export const RES_CLASS = 'Class';
export const RES_TIME = 'Raw Time';

export const EXPECTED_STATIONS = ['Station A', 'Station B', 'Station C', 'Station D', 'Finish'];
export const MAX_RUNS = 2;
export const DNF_TIME = 999;

export const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

// Canonical station name: "a", "station a", "Station A" -> "Station A".
export function normalizeStation(name) {
    const clean = (name ?? '').toString().trim();
    const letter = clean.match(/^(?:station\s+)?([a-d])$/i);
    if (letter) return `Station ${letter[1].toUpperCase()}`;
    if (/^finish$/i.test(clean)) return 'Finish';
    return clean;
}

const str = (v) => (v ?? '').toString().trim();
const isPositiveInt = (v) => /^[1-9]\d*$/.test(v);
const isDnfTime = (t) => t !== null && Math.abs(t - DNF_TIME) < 0.001;

// Values that identify what a judge actually submitted (used to tell an
// accidental double-submit apart from two conflicting submissions).
function punchSignature(row) {
    return Object.keys(row)
        .filter(k => /^Gate #\d+$/.test(k) || k === RAW_TIME)
        .sort()
        .map(k => `${k}=${str(row[k])}`)
        .join('|');
}

function issue(severity, code, bib, run, message, rows = []) {
    return { severity, code, bib: bib || null, run: run || null, message, rows };
}

// --- 1. Normalize raw punches ---
// Drops blank formula rows (no timestamp, bib or station) and canonicalizes fields.
export function normalizePunches(rawRows) {
    return (rawRows || [])
        .filter(row => str(row[RAW_TIMESTAMP]) || str(row[RAW_BIB]) || str(row[RAW_STATION]))
        .map(row => ({
            bib: str(row[RAW_BIB]),
            run: str(row[RAW_RUN]),
            station: normalizeStation(row[RAW_STATION]),
            time: parseToNumeric(str(row[RAW_TIME])),
            timeText: str(row[RAW_TIME]),
            row
        }));
}

// --- 2. Checks on individual punches ---
function checkPunches(punches, maxRuns) {
    const issues = [];
    punches.forEach(p => {
        const { bib, run, station, row } = p;
        if (!isPositiveInt(bib)) {
            issues.push(issue('error', 'BAD_BIB', null, null,
                `Punch at ${station || 'unknown station'} (${str(row[RAW_TIMESTAMP]) || 'no timestamp'}) has invalid bib "${bib}"`, [row]));
            return;
        }
        if (!isPositiveInt(run)) {
            issues.push(issue('error', 'BAD_RUN_NUMBER', bib, null,
                `Punch at ${station || 'unknown station'} has invalid Run # "${run}"`, [row]));
        }
        if (!EXPECTED_STATIONS.includes(station)) {
            issues.push(issue('error', 'UNKNOWN_STATION', bib, run,
                `Unknown station "${station}"`, [row]));
        }
        const isExtraRun = isPositiveInt(run) && Number(run) > maxRuns;
        if (station === 'Finish' && !isExtraRun) {
            if (p.time === null) {
                issues.push(issue('error', 'BAD_FINISH_TIME', bib, run,
                    p.timeText ? `Finish time "${p.timeText}" cannot be read` : 'Finish punch has no time', [row]));
            } else if (!isDnfTime(p.time) && (p.time < MIN_TIME_SAMPLE || p.time > MAX_TIME_SAMPLE)) {
                issues.push(issue('warning', 'IMPLAUSIBLE_TIME', bib, run,
                    `Finish time ${p.timeText} is outside the plausible range (${MIN_TIME_SAMPLE}–${MAX_TIME_SAMPLE}s)`, [row]));
            }
        }
    });
    return issues;
}

// --- 3. Group valid punches into bib -> run -> punches ---
export function groupRuns(punches) {
    const bibs = new Map();
    punches.forEach(p => {
        if (!isPositiveInt(p.bib) || !isPositiveInt(p.run)) return;
        if (!bibs.has(p.bib)) bibs.set(p.bib, new Map());
        const runs = bibs.get(p.bib);
        if (!runs.has(p.run)) runs.set(p.run, []);
        runs.get(p.run).push(p);
    });
    return bibs;
}

// --- 4. Checks on each run and each bib ---
function checkRuns(bibs, maxRuns) {
    const issues = [];
    bibs.forEach((runs, bib) => {
        runs.forEach((punches, run) => {
            const rows = punches.map(p => p.row);

            if (Number(run) > maxRuns) {
                const present = [...new Set(punches.map(p => p.station).filter(Boolean))];
                const stations = [
                    ...EXPECTED_STATIONS.filter(s => present.includes(s)),
                    ...present.filter(s => !EXPECTED_STATIONS.includes(s))
                ];
                const stationRows = [];
                runs.forEach(runPunches => {
                    runPunches.forEach(p => {
                        if (stations.includes(p.station)) stationRows.push(p.row);
                    });
                });
                issues.push(issue('error', 'DUPLICATE_STATION', bib, run,
                    `Duplicate ${stations.join(', ')} (Run ${run} exceeds maximum of ${maxRuns} runs)`,
                    stationRows.length > 0 ? stationRows : rows));
                return;
            }

            const isDnf = punches.some(p => isDnfTime(p.time));
            const finishTimes = punches.filter(p => p.station === 'Finish' && p.time !== null && !isDnfTime(p.time));
            if (isDnf && finishTimes.length > 0) {
                issues.push(issue('error', 'DNF_WITH_TIME', bib, run,
                    `Run is marked DNF but also has a finish time (${finishTimes.map(p => p.timeText).join(', ')})`, rows));
            }

            if (!isDnf) {
                const present = new Set(punches.map(p => p.station));
                const missing = EXPECTED_STATIONS.filter(s => !present.has(s));
                if (missing.length > 0) {
                    issues.push(issue('error', 'MISSING_STATION', bib, run,
                        `Missing ${missing.join(', ')}`, rows));
                }
            }

            const byStation = new Map();
            punches.forEach(p => {
                if (!EXPECTED_STATIONS.includes(p.station)) return;
                if (!byStation.has(p.station)) byStation.set(p.station, []);
                byStation.get(p.station).push(p);
            });
            byStation.forEach((dups, station) => {
                if (dups.length < 2) return;
                const distinct = new Set(dups.map(p => punchSignature(p.row)));
                if (distinct.size === 1) {
                    issues.push(issue('info', 'EXACT_DUPLICATE', bib, run,
                        `${station} submitted ${dups.length} times with identical values`, dups.map(p => p.row)));
                } else {
                    issues.push(issue('error', 'CONFLICTING_DUPLICATE', bib, run,
                        `${station} submitted ${dups.length} times with different values`, dups.map(p => p.row)));
                }
            });
        });
    });
    return issues;
}

// --- 5. Checks on the Results sheet alone ---
function checkResultsSheet(resultsRows, { checkRunNumbers, maxRuns }) {
    const issues = [];
    const reportedBibs = new Set();

    resultsRows.forEach(row => {
        const bib = str(row[RES_BIB]);
        const run = str(row[RES_RUN]);
        if (!bib) return;

        if ((!str(row[RES_NAME]) || !str(row[RES_CLASS])) && !reportedBibs.has(bib)) {
            reportedBibs.add(bib);
            const missing = [!str(row[RES_NAME]) && 'name', !str(row[RES_CLASS]) && 'class'].filter(Boolean).join(' or ');
            issues.push(issue('error', 'UNREGISTERED_BIB', bib, null,
                `Bib has no ${missing} in the results sheet (not found in registration?)`, [row]));
        }

        if (checkRunNumbers) {
            if (!isPositiveInt(run)) {
                issues.push(issue('error', 'BAD_RUN_NUMBER', bib, null, `Invalid Run # "${run}"`, [row]));
            } else if (Number(run) > maxRuns) {
                issues.push(issue('error', 'TOO_MANY_RUNS', bib, run,
                    `Run ${run} exceeds the maximum of ${maxRuns} runs`, [row]));
            }
        }

        const isExtraRun = isPositiveInt(run) && Number(run) > maxRuns;
        const time = parseToNumeric(row[RES_TIME]);
        if (!isExtraRun && time !== null && !isDnfTime(time) && (time < MIN_TIME_SAMPLE || time > MAX_TIME_SAMPLE)) {
            issues.push(issue('warning', 'EXCLUDED_FROM_STANDINGS', bib, run || null,
                `Raw Time ${str(row[RES_TIME])} is outside ${MIN_TIME_SAMPLE}–${MAX_TIME_SAMPLE}s, so this run is hidden from the results`, [row]));
        }
    });
    return issues;
}

// --- 6. Raw sheet vs. Results sheet ---
function checkCrossSheet(bibs, resultsRows) {
    const issues = [];
    const resultKeys = new Map();
    resultsRows.forEach(row => {
        const bib = str(row[RES_BIB]);
        if (!bib) return;
        resultKeys.set(`${bib}/${str(row[RES_RUN])}`, row);
    });

    const rawKeys = new Set();
    bibs.forEach((runs, bib) => {
        runs.forEach((punches, run) => {
            const key = `${bib}/${run}`;
            rawKeys.add(key);
            if (!resultKeys.has(key)) {
                issues.push(issue('error', 'RUN_NOT_IN_RESULTS', bib, run,
                    'Run has punches in the raw sheet but no row in the results sheet', punches.map(p => p.row)));
            }
        });
    });

    resultKeys.forEach((row, key) => {
        if (!rawKeys.has(key)) {
            const [bib, run] = key.split('/');
            issues.push(issue('error', 'RESULT_WITHOUT_RAW', bib, run,
                'Results sheet has a row for this run but the raw sheet has no punches', [row]));
        }
    });
    return issues;
}

function compareIssues(a, b) {
    const bibA = a.bib === null ? -1 : Number(a.bib);
    const bibB = b.bib === null ? -1 : Number(b.bib);
    if (bibA !== bibB) return bibA - bibB;
    const runA = a.run === null ? 0 : Number(a.run);
    const runB = b.run === null ? 0 : Number(b.run);
    if (runA !== runB) return runA - runB;
    return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
}

// --- Main entry point ---
// rawRows: parsed Raw Results rows, or null if the race has no raw sheet.
// resultsRows: parsed Results rows.
// Returns Issue[]: { severity, code, bib, run, message, rows }.
export function validateRace({ rawRows = null, resultsRows = [], maxRuns = MAX_RUNS } = {}) {
    const issues = [];
    const hasRaw = Array.isArray(rawRows);

    if (hasRaw) {
        const punches = normalizePunches(rawRows);
        const bibs = groupRuns(punches);
        issues.push(...checkPunches(punches, maxRuns));
        issues.push(...checkRuns(bibs, maxRuns));
        issues.push(...checkCrossSheet(bibs, resultsRows));
    }
    issues.push(...checkResultsSheet(resultsRows, { checkRunNumbers: !hasRaw, maxRuns }));

    return issues.sort(compareIssues);
}

export function countBySeverity(issues) {
    const counts = { error: 0, warning: 0, info: 0 };
    issues.forEach(i => { counts[i.severity]++; });
    return counts;
}
