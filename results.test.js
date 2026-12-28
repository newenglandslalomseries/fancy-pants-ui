import { describe, it, expect } from 'vitest';
import { parseCSV, parseToNumeric, formatBytes, processResultsData, sheetCsvUrl, getFastestScoresByClass, formatScoreDisplay } from './results.js';


describe('results.js unit tests', () => {
    describe('parseCSV', () => {
        it('should parse CSV with headers on the first row', () => {
            const csv = 'Bib #,Name,Class,Raw Time\n1,John,K1,120.5\n2,Jane,C1,130.2';
            const { headers, rows } = parseCSV(csv);
            expect(headers).toEqual(['Bib #', 'Name', 'Class', 'Raw Time']);
            expect(rows).toEqual([
                { 'Bib #': '1', Name: 'John', Class: 'K1', 'Raw Time': '120.5' },
                { 'Bib #': '2', Name: 'Jane', Class: 'C1', 'Raw Time': '130.2' }
            ]);
        });

        it('should parse CSV with headers on the second row', () => {
            const csv = 'Title Row\nBib #,Name,Class,Raw Time\n1,John,K1,120.5';
            const { headers, rows } = parseCSV(csv);
            expect(headers).toEqual(['Bib #', 'Name', 'Class', 'Raw Time']);
            expect(rows).toEqual([
                { 'Bib #': '1', Name: 'John', Class: 'K1', 'Raw Time': '120.5' }
            ]);
        });

        it('should handle quoted values containing commas', () => {
            const csv = 'Bib #,Name,Class,Raw Time\n1,"Doe, John",K1,120.5';
            const { rows } = parseCSV(csv);
            expect(rows[0]['Name']).toBe('Doe, John');
        });

        it('should handle empty input', () => {
            const { headers, rows } = parseCSV('');
            expect(headers).toEqual([]);
            expect(rows).toEqual([]);
        });

        it('should record 1-based spreadsheet row numbers on parsed rows', () => {
            const csv1 = 'Bib #,Name\n1,John\n\n2,Jane';
            const r1 = parseCSV(csv1).rows;
            expect(r1[0]._rowNumber).toBe(2);
            expect(r1[1]._rowNumber).toBe(4);

            const csv2 = 'Totals,\nBib #,Name\n1,John\n2,Jane';
            const r2 = parseCSV(csv2).rows;
            expect(r2[0]._rowNumber).toBe(3);
            expect(r2[1]._rowNumber).toBe(4);
        });
    });

    describe('parseToNumeric', () => {
        it('should parse minutes and seconds (MM:SS)', () => {
            expect(parseToNumeric('2:30.55')).toBe(150.55);
        });

        it('should parse hours, minutes and seconds (HH:MM:SS)', () => {
            expect(parseToNumeric('1:02:30')).toBe(3750);
        });

        it('should parse hours, minutes, seconds and decimals (HH:MM:SS.xx)', () => {
            expect(parseToNumeric('1:02:30.45')).toBe(3750.45);
        });

        it('should parse simple float strings', () => {
            expect(parseToNumeric('123.45')).toBe(123.45);
        });

        it('should return number if input is already a number', () => {
            expect(parseToNumeric(120.5)).toBe(120.5);
        });

        it('should return null for invalid inputs', () => {
            expect(parseToNumeric(null)).toBeNull();
            expect(parseToNumeric('')).toBeNull();
            expect(parseToNumeric('abc')).toBeNull();
        });
    });

    describe('formatBytes', () => {
        it('should format bytes correctly', () => {
            expect(formatBytes(0)).toBe('0 B');
            expect(formatBytes(1024)).toBe('1 kB');
            expect(formatBytes(1536)).toBe('1.5 kB');
            expect(formatBytes(1048576)).toBe('1 MB');
        });
    });

    describe('processResultsData', () => {
        it('should keep rows with plausible or empty times and drop the rest', () => {
            const rows = [
                { 'Bib #': '1', 'Run #': '1', 'Raw Time': '120.5' },
                { 'Bib #': '2', 'Run #': '3', 'Raw Time': '130.2' },
                { 'Bib #': '3', 'Run #': '2', 'Raw Time': '0' },
                { 'Bib #': '4', 'Run #': '2', 'Raw Time': '950' },
                { 'Bib #': '5', 'Run #': '1', 'Raw Time': '' }
            ];
            const { allData } = processResultsData(rows);
            expect(allData.map(r => r['Bib #'])).toEqual(['1', '2', '5']);
        });
    });

    describe('sheetCsvUrl', () => {
        it('should build a CSV export URL from an edit URL', () => {
            const url = sheetCsvUrl('https://docs.google.com/spreadsheets/d/abc-123_X/edit?gid=42#gid=42');
            expect(url).toMatch(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/abc-123_X\/export\?format=csv&gid=42&t=\d+$/);
        });

        it('should default gid to 0 and return null for bad URLs', () => {
            expect(sheetCsvUrl('https://docs.google.com/spreadsheets/d/abc/edit')).toContain('gid=0&');
            expect(sheetCsvUrl('')).toBeNull();
            expect(sheetCsvUrl('https://example.com')).toBeNull();
        });
    });

    describe('getFastestScoresByClass', () => {
        it('should find the minimum valid score for each class', () => {
            const rows = [
                { 'Class': 'C-1 Men', 'Total Score': '213.14' },
                { 'Class': 'C-1 Men', 'Total Score': '166.83' },
                { 'Class': 'C-1 Men', 'Total Score': '999.00' }, // DNF should be ignored
                { 'Class': 'K-1 Women', 'Total Score': '155.20' },
                { 'Class': 'K-1 Women', 'Total Score': '170.00' }
            ];
            const fastest = getFastestScoresByClass(rows);
            expect(fastest['C-1 Men']).toBe(166.83);
            expect(fastest['K-1 Women']).toBe(155.20);
        });

        it('should handle empty or null rows', () => {
            expect(getFastestScoresByClass([])).toEqual({});
            expect(getFastestScoresByClass(null)).toEqual({});
        });
    });

    describe('formatScoreDisplay', () => {
        it('should format score as Raw + Penalty = Total for everyone when showRelative is false or omitted', () => {
            const nonLeaderRow = {
                'Raw Time': '211.14',
                'Total Penalties': '2',
                'Total Score': '213.14',
                'Class': 'C-1 Men'
            };
            const leaderRow = {
                'Raw Time': '166.83',
                'Total Penalties': '0',
                'Total Score': '166.83',
                'Class': 'C-1 Men'
            };
            expect(formatScoreDisplay(nonLeaderRow, 166.83)).toBe('211.14 + 2 = 213.14');
            expect(formatScoreDisplay(nonLeaderRow, 166.83, false)).toBe('211.14 + 2 = 213.14');
            expect(formatScoreDisplay(leaderRow, 166.83, false)).toBe('166.83 + 0 = 166.83');
        });

        it('should show Raw + Penalty = Total for class leader and only "+XXs, YY%" for everyone else when showRelative is true', () => {
            const leaderRow = {
                'Raw Time': '166.83',
                'Total Penalties': '0',
                'Total Score': '166.83',
                'Class': 'C-1 Men'
            };
            const nonLeaderRow = {
                'Raw Time': '211.14',
                'Total Penalties': '2',
                'Total Score': '213.14',
                'Class': 'C-1 Men'
            };
            const tiedLeaderRow = {
                'Raw Time': '166.83',
                'Total Penalties': '0',
                'Total Score': '166.83',
                'Class': 'C-1 Men'
            };

            expect(formatScoreDisplay(leaderRow, 166.83, true)).toBe('166.83 + 0 = 166.83');
            expect(formatScoreDisplay(tiedLeaderRow, 166.83, true)).toBe('166.83 + 0 = 166.83');
            expect(formatScoreDisplay(nonLeaderRow, 166.83, true)).toBe('+46.31s, 27.8%');
        });

        it('should handle DNF rows', () => {
            const row = {
                'Raw Time': '999.00',
                'Total Penalties': '0',
                'Total Score': '999.00'
            };
            expect(formatScoreDisplay(row, 166.83, false)).toBe('DNF');
            expect(formatScoreDisplay(row, 166.83, true)).toBe('DNF');
        });

        it('should handle missing penalties as 0', () => {
            const row = {
                'Raw Time': '150.00',
                'Total Score': '150.00'
            };
            expect(formatScoreDisplay(row, 150.00, false)).toBe('150.00 + 0 = 150.00');
            expect(formatScoreDisplay(row, 150.00, true)).toBe('150.00 + 0 = 150.00');
        });

        it('should display Raw + Penalty = Total when fastestScore is undefined or null even if showRelative is true', () => {
            const row = {
                'Raw Time': '211.14',
                'Total Penalties': '2',
                'Total Score': '213.14'
            };
            expect(formatScoreDisplay(row, undefined, true)).toBe('211.14 + 2 = 213.14');
        });
    });
});
