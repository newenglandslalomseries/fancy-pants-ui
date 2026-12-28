import { describe, it, expect } from 'vitest';
import { normalizeStation, normalizePunches, groupRuns, validateRace, countBySeverity } from './validation.js';

// --- Helpers ---
let clock = 0;
function punch(bib, run, station, extra = {}) {
    clock++;
    return {
        'Timestamp': `10/18/2026 10:${String(clock % 60).padStart(2, '0')}:00`,
        'Bib #': String(bib),
        'Run #': String(run),
        'Touches': '0',
        'Fifty': '0',
        'Station': station,
        'Converted Time': station === 'Finish' ? '120.00' : '',
        'Gate #1': station === 'Station A' ? 'Clean' : '',
        ...extra
    };
}

function fullRun(bib, run, finishTime = '120.00') {
    return [
        punch(bib, run, 'Station A'),
        punch(bib, run, 'Station B'),
        punch(bib, run, 'Station C'),
        punch(bib, run, 'Station D'),
        punch(bib, run, 'Finish', { 'Converted Time': finishTime })
    ];
}

function result(bib, run, extra = {}) {
    return { 'Bib #': String(bib), 'Run #': String(run), 'Class': 'K-1 Men', 'Name': `Racer ${bib}`, 'Raw Time': '120.00', ...extra };
}

function cleanRace(bibs = [1]) {
    const rawRows = [];
    const resultsRows = [];
    bibs.forEach(b => {
        rawRows.push(...fullRun(b, 1), ...fullRun(b, 2));
        resultsRows.push(result(b, 1), result(b, 2));
    });
    return { rawRows, resultsRows };
}

const codes = (issues) => issues.map(i => i.code);

describe('validation.js', () => {
    describe('normalizeStation', () => {
        it('canonicalizes station names', () => {
            expect(normalizeStation('a')).toBe('Station A');
            expect(normalizeStation(' station d ')).toBe('Station D');
            expect(normalizeStation('Station B')).toBe('Station B');
            expect(normalizeStation('FINISH')).toBe('Finish');
            expect(normalizeStation('Station E')).toBe('Station E');
            expect(normalizeStation(undefined)).toBe('');
        });
    });

    describe('normalizePunches / groupRuns', () => {
        it('drops blank formula rows', () => {
            const blank = { 'Timestamp': '', 'Bib #': '', 'Run #': '', 'Touches': '0', 'Fifty': '0', 'Station': '' };
            expect(normalizePunches([blank, punch(1, 1, 'A')]).length).toBe(1);
        });

        it('groups punches by bib and run', () => {
            const groups = groupRuns(normalizePunches([...fullRun(1, 1), ...fullRun(1, 2), ...fullRun(2, 1)]));
            expect([...groups.keys()]).toEqual(['1', '2']);
            expect([...groups.get('1').keys()]).toEqual(['1', '2']);
            expect(groups.get('1').get('2').length).toBe(5);
        });
    });

    describe('validateRace', () => {
        it('reports nothing for a clean race', () => {
            expect(validateRace(cleanRace([1, 2, 3]))).toEqual([]);
        });

        describe('punch checks', () => {
            it('BAD_BIB', () => {
                const race = cleanRace();
                race.rawRows.push(punch('', 1, 'Station A'), punch('abc', 1, 'Station B'));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['BAD_BIB', 'BAD_BIB']);
                expect(issues[0].bib).toBeNull();
            });

            it('BAD_RUN_NUMBER', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, '', 'Station A'));
                expect(codes(validateRace(race))).toEqual(['BAD_RUN_NUMBER']);
            });

            it('UNKNOWN_STATION', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 1, 'Station E'));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['UNKNOWN_STATION']);
                expect(issues[0]).toMatchObject({ bib: '1', run: '1', severity: 'error' });
            });

            it('accepts abbreviated station names', () => {
                const race = cleanRace();
                race.rawRows.forEach(r => { r.Station = r.Station.replace('Station ', ''); });
                expect(validateRace(race)).toEqual([]);
            });

            it('BAD_FINISH_TIME for empty or unreadable times', () => {
                const race = cleanRace([1, 2]);
                race.rawRows.find(r => r['Bib #'] === '1' && r.Station === 'Finish')['Converted Time'] = '';
                race.rawRows.find(r => r['Bib #'] === '2' && r.Station === 'Finish')['Converted Time'] = 'oops';
                expect(codes(validateRace(race))).toEqual(['BAD_FINISH_TIME', 'BAD_FINISH_TIME']);
            });

            it('IMPLAUSIBLE_TIME (but not for DNF)', () => {
                const race = cleanRace([1, 2]);
                race.rawRows.find(r => r['Bib #'] === '1' && r.Station === 'Finish')['Converted Time'] = '5.00';
                race.rawRows.find(r => r['Bib #'] === '2' && r.Station === 'Finish')['Converted Time'] = '999.00';
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['IMPLAUSIBLE_TIME']);
                expect(issues[0].severity).toBe('warning');
            });
        });

        describe('run checks', () => {
            it('MISSING_STATION lists every missing station in one issue', () => {
                const race = cleanRace();
                race.rawRows = race.rawRows.filter(r => !(r['Run #'] === '2' && (r.Station === 'Station B' || r.Station === 'Finish')));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['MISSING_STATION']);
                expect(issues[0]).toMatchObject({ bib: '1', run: '2', message: 'Missing Station B, Finish' });
            });

            it('skips MISSING_STATION for DNF runs, including DNF from a station', () => {
                const race = cleanRace();
                race.rawRows = race.rawRows.filter(r => !(r['Run #'] === '2' && r.Station !== 'Station A'));
                race.rawRows.find(r => r['Run #'] === '2')['Converted Time'] = '999.0';
                expect(validateRace(race)).toEqual([]);
            });

            it('DNF_WITH_TIME', () => {
                const race = cleanRace();
                race.rawRows.find(r => r['Run #'] === '1' && r.Station === 'Station C')['Converted Time'] = '999.0';
                expect(codes(validateRace(race))).toEqual(['DNF_WITH_TIME']);
            });

            it('EXACT_DUPLICATE for identical resubmissions', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 1, 'Station A'));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['EXACT_DUPLICATE']);
                expect(issues[0].severity).toBe('info');
                expect(issues[0].rows.length).toBe(2);
            });

            it('CONFLICTING_DUPLICATE when values differ', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 1, 'Station A', { 'Gate #1': 'Touch', 'Touches': '1' }));
                expect(codes(validateRace(race))).toEqual(['CONFLICTING_DUPLICATE']);
            });

            it('CONFLICTING_DUPLICATE for two different finish times', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 1, 'Finish', { 'Converted Time': '121.00' }));
                expect(codes(validateRace(race))).toEqual(['CONFLICTING_DUPLICATE']);
            });
        });

        describe('bib checks', () => {
            it('DUPLICATE_STATION instead of MISSING_STATION when a bib has a run > 2', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 3, 'Station A'));
                race.resultsRows.push(result(1, 3));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['DUPLICATE_STATION']);
                expect(issues[0]).toMatchObject({
                    bib: '1',
                    run: '3',
                    severity: 'error',
                    message: 'Duplicate Station A (Run 3 exceeds maximum of 2 runs)'
                });
                // Includes all Station A punches for bib 1 so the user can compare them
                expect(issues[0].rows.length).toBe(3);
            });

            it('lists multiple duplicate stations in canonical order for run > 2', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 3, 'Finish'), punch(1, 3, 'Station B'));
                race.resultsRows.push(result(1, 3));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['DUPLICATE_STATION']);
                expect(issues[0].message).toBe('Duplicate Station B, Finish (Run 3 exceeds maximum of 2 runs)');
            });

            it('does not report out-of-range raw time for run > 2', () => {
                const race = cleanRace();
                race.rawRows.push(punch(1, 3, 'Station A'), punch(1, 3, 'Finish', { 'Converted Time': '0' }));
                race.resultsRows.push(result(1, 3, { 'Raw Time': '0' }));
                expect(codes(validateRace(race))).toEqual(['DUPLICATE_STATION']);
            });

            it('allows a racer to take only 1 run without reporting an issue', () => {
                const race = cleanRace();
                race.rawRows = race.rawRows.filter(r => r['Run #'] === '1');
                race.resultsRows = race.resultsRows.filter(r => r['Run #'] === '1');
                expect(validateRace(race)).toEqual([]);
            });

            it('UNREGISTERED_BIB once per bib when name or class is empty', () => {
                const race = cleanRace([1, 2]);
                race.resultsRows.filter(r => r['Bib #'] === '2').forEach(r => { r.Name = ''; r.Class = ''; });
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['UNREGISTERED_BIB']);
                expect(issues[0].message).toContain('no name or class');
            });
        });

        describe('cross-sheet checks', () => {
            it('RUN_NOT_IN_RESULTS', () => {
                const race = cleanRace();
                race.resultsRows = race.resultsRows.filter(r => r['Run #'] === '1');
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['RUN_NOT_IN_RESULTS']);
                expect(issues[0].run).toBe('2');
            });

            it('RESULT_WITHOUT_RAW', () => {
                const race = cleanRace();
                race.resultsRows.push(result(9, 1));
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['RESULT_WITHOUT_RAW']);
                expect(issues[0].bib).toBe('9');
            });

            it('EXCLUDED_FROM_STANDINGS for out-of-range results times, but not DNF', () => {
                const race = cleanRace([1, 2]);
                race.resultsRows[0]['Raw Time'] = '0';
                race.resultsRows[2]['Raw Time'] = '999';
                const issues = validateRace(race);
                expect(codes(issues)).toEqual(['EXCLUDED_FROM_STANDINGS']);
                expect(issues[0].severity).toBe('warning');
            });
        });

        describe('without a raw sheet', () => {
            it('checks run numbers on the results sheet instead', () => {
                const resultsRows = [result(1, 1), result(1, 2), result(1, 3), result(2, '')];
                expect(codes(validateRace({ rawRows: null, resultsRows }))).toEqual(['TOO_MANY_RUNS', 'BAD_RUN_NUMBER']);
            });

            it('does not run raw-sheet checks', () => {
                expect(validateRace({ resultsRows: [result(1, 1)] })).toEqual([]);
            });
        });

        it('sorts issues by bib, then run, then severity', () => {
            const race = cleanRace([1, 2, 10]);
            race.rawRows.push(punch(10, 1, 'Station A'));              // info, bib 10
            race.rawRows.push(punch(2, 2, 'Station E'));               // error, bib 2 run 2
            race.rawRows.push(punch(2, 1, 'Station B', { 'Gate #1': 'x' })); // error, bib 2 run 1
            race.rawRows.push(punch('', 1, 'Station A'));              // no bib -> first
            const issues = validateRace(race);
            expect(issues.map(i => [i.bib, i.run, i.code])).toEqual([
                [null, null, 'BAD_BIB'],
                ['2', '1', 'CONFLICTING_DUPLICATE'],
                ['2', '2', 'UNKNOWN_STATION'],
                ['10', '1', 'EXACT_DUPLICATE']
            ]);
        });

        it('countBySeverity', () => {
            const race = cleanRace();
            race.rawRows.push(punch(1, 1, 'Station A'), punch(1, 1, 'Station E'));
            expect(countBySeverity(validateRace(race))).toEqual({ error: 1, warning: 0, info: 1 });
        });
    });
});
