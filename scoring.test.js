import { describe, it, expect } from 'vitest';
import { getStationGateMap, formatStationName, getAutoSelectedStation, formatTime, convertTimeToSeconds, getNextTabTarget, processGateDigit, getNextGateValue } from './scoring.js';
import fs from 'fs';
import path from 'path';

describe('scoring.js unit tests', () => {
    describe('getStationGateMap', () => {
        it('should correctly map gates to stations and identify the finish station', () => {
            const stations = [
                { name: "Start", max_gate: 3 },
                { name: "A", max_gate: 8 },
                { name: "Finish", is_finish: true }
            ];
            const { stationGateMap, isFinishStation } = getStationGateMap(stations);
            
            expect(stationGateMap).toEqual({
                "Start": [1, 2, 3],
                "Station A": [4, 5, 6, 7, 8],
                "Finish": []
            });
            expect(isFinishStation).toEqual({
                "Start": false,
                "Station A": false,
                "Finish": true
            });
        });
    });

    describe('getAutoSelectedStation', () => {
        it('should return the formatted station name when there is only a single station', () => {
            expect(getAutoSelectedStation([{ name: "Finish", max_gate: 20, is_finish: true }])).toBe("Finish");
            expect(getAutoSelectedStation([{ name: "A", max_gate: 10 }])).toBe("Station A");
        });

        it('should return empty string when there are multiple stations or no stations', () => {
            expect(getAutoSelectedStation([
                { name: "Start", max_gate: 3 },
                { name: "Finish", is_finish: true }
            ])).toBe('');
            expect(getAutoSelectedStation([])).toBe('');
            expect(getAutoSelectedStation(null)).toBe('');
        });
    });

    describe('formatTime', () => {
        it('should format digit strings to M:SS.HH or MM:SS.HH format', () => {
            expect(formatTime('1')).toBe('0:00.01');
            expect(formatTime('12')).toBe('0:00.12');
            expect(formatTime('123')).toBe('0:01.23');
            expect(formatTime('1234')).toBe('0:12.34');
            expect(formatTime('12345')).toBe('1:23.45');
            expect(formatTime('123456')).toBe('12:34.56');
        });

        it('should ignore non-digit characters', () => {
            expect(formatTime('1a2b3c4d5e')).toBe('1:23.45');
        });

        it('should handle empty input', () => {
            expect(formatTime('')).toBe('');
        });
    });

    describe('convertTimeToSeconds', () => {
        it('should convert MM:SS.HH or M:SS.HH to total decimal seconds', () => {
            expect(convertTimeToSeconds('1:45.23')).toBe('105.23');
            expect(convertTimeToSeconds('0:12.34')).toBe('12.34');
            expect(convertTimeToSeconds('2:00.00')).toBe('120.00');
            expect(convertTimeToSeconds('12:34.56')).toBe('754.56');
        });

        it('should handle already formatted decimal seconds or DNF', () => {
            expect(convertTimeToSeconds('999.0')).toBe('999.0');
            expect(convertTimeToSeconds('DNF')).toBe('999.0');
            expect(convertTimeToSeconds('105.23')).toBe('105.23');
        });

        it('should handle empty or invalid input', () => {
            expect(convertTimeToSeconds('')).toBe('');
            expect(convertTimeToSeconds(null)).toBe('');
            expect(convertTimeToSeconds(undefined)).toBe('');
        });
    });

    describe('scoring.html entry IDs verification', () => {
        it('should use numeric entry IDs for all gates in the form', () => {
            const htmlPath = path.resolve(__dirname, 'scoring.html');
            const html = fs.readFileSync(htmlPath, 'utf8');

            for (let i = 1; i <= 25; i++) {
                const gateRegex = new RegExp(`id="gate-${i}"[\\s\\S]*?name="(entry\\.[0-9]+)"`);
                const match = html.match(gateRegex);
                expect(match, `Gate ${i} should have a numeric entry ID`).not.toBeNull();
                expect(match[1]).toMatch(/^entry\.\d+$/);
            }
        });
    });

    describe('scoring.html confirmation modal keyboard handling', () => {
        it('should focus confirmSubmitBtn and handle Enter keydown to confirm submission', () => {
            const htmlPath = path.resolve(__dirname, 'scoring.html');
            const html = fs.readFileSync(htmlPath, 'utf8');

            expect(html).toContain('confirmSubmitBtn.focus()');
            expect(html).toContain("e.key === 'Enter'");
            expect(html).toContain('confirmSubmitBtn.click()');
        });
    });

    describe('scoring.html single station auto-selection', () => {
        it('should auto-select single station and update form visibility', () => {
            const htmlPath = path.resolve(__dirname, 'scoring.html');
            const html = fs.readFileSync(htmlPath, 'utf8');

            expect(html).toContain('getAutoSelectedStation(metadata.stations)');
            expect(html).toContain('if (stationSelector.value)');
            expect(html).toContain('updateFormVisibility()');
        });
    });

    describe('keyboard gate entry helpers', () => {
        describe('getNextTabTarget', () => {
            it('should cycle forward and backward through targets', () => {
                const targets = ['bib', 'gates', 'time'];
                expect(getNextTabTarget(targets, 'bib', false)).toBe('gates');
                expect(getNextTabTarget(targets, 'gates', false)).toBe('time');
                expect(getNextTabTarget(targets, 'time', false)).toBe('bib');
                expect(getNextTabTarget(targets, 'bib', true)).toBe('time');
                expect(getNextTabTarget(targets, 'time', true)).toBe('gates');
                expect(getNextTabTarget(targets, 'gates', true)).toBe('bib');
            });

            it('should handle two targets when time or gates is hidden', () => {
                const targets = ['bib', 'gates'];
                expect(getNextTabTarget(targets, 'bib', false)).toBe('gates');
                expect(getNextTabTarget(targets, 'gates', false)).toBe('bib');
            });
        });

        describe('processGateDigit', () => {
            const gates1to20 = Array.from({ length: 20 }, (_, i) => i + 1);

            it('should combine typed digits to select multi-digit gates', () => {
                const first = processGateDigit('', '1', gates1to20);
                expect(first).toEqual({ buffer: '1', selectedGate: 1 });

                const second = processGateDigit(first.buffer, '7', gates1to20);
                expect(second).toEqual({ buffer: '17', selectedGate: 17 });
            });

            it('should fall back to the single new digit when combined number is out of range', () => {
                const first = processGateDigit('', '2', gates1to20);
                expect(first).toEqual({ buffer: '2', selectedGate: 2 });

                const second = processGateDigit(first.buffer, '5', gates1to20);
                expect(second).toEqual({ buffer: '5', selectedGate: 5 });
            });

            it('should support multi-digit prefixes when single-digit gate is not visible', () => {
                const gates10to20 = Array.from({ length: 11 }, (_, i) => i + 10);
                const first = processGateDigit('', '1', gates10to20);
                expect(first).toEqual({ buffer: '1', selectedGate: null });

                const second = processGateDigit(first.buffer, '7', gates10to20);
                expect(second).toEqual({ buffer: '17', selectedGate: 17 });
            });

            it('should ignore leading zero', () => {
                expect(processGateDigit('', '0', gates1to20)).toEqual({ buffer: '', selectedGate: null });
            });
        });

        describe('getNextGateValue', () => {
            it('should cycle Clean -> Touch -> Fifty -> Clean on Space', () => {
                expect(getNextGateValue('Clean', ' ')).toBe('Touch');
                expect(getNextGateValue('Touch', ' ')).toBe('Fifty');
                expect(getNextGateValue('Fifty', ' ')).toBe('Clean');
            });

            it('should select Clean, Touch, or Fifty for c, t, f (case-insensitive)', () => {
                expect(getNextGateValue('Fifty', 'c')).toBe('Clean');
                expect(getNextGateValue('Fifty', 'C')).toBe('Clean');
                expect(getNextGateValue('Clean', 't')).toBe('Touch');
                expect(getNextGateValue('Clean', 'T')).toBe('Touch');
                expect(getNextGateValue('Clean', 'f')).toBe('Fifty');
                expect(getNextGateValue('Clean', 'F')).toBe('Fifty');
            });

            it('should return null for unrelated keys', () => {
                expect(getNextGateValue('Clean', 'x')).toBeNull();
            });
        });
    });
});
