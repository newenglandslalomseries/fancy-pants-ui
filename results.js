// --- Constants ---
export const COL_BIB = 'Bib #';
export const COL_NAME = 'Name';
export const COL_CLASS = 'Class';
export const COL_TIME = 'Raw Time';
export const COL_SCORE = 'Total Score';

export const MIN_TIME_SAMPLE = 10;
export const MAX_TIME_SAMPLE = 900;

// --- 1. CSV Parser ---
export function parseCSV(text) {
    if (!text || !text.trim()) return { headers: [], rows: [] };
    const lines = text.split(/\r?\n/);
    if (lines.length < 1) return { headers: [], rows: [] };

    const splitRow = (row) => {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < row.length; i++) {
            const char = row[i];
            if (char === '"') {
                inQuotes = !inQuotes;
            } else if (char === ',' && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        result.push(current.trim());
        return result.map(v => v.replace(/^"|"$/g, ''));
    };

    let headerIdx = 1; // Default to row 2
    if (lines[0]) {
        const firstRowCols = splitRow(lines[0]);
        if (firstRowCols.includes(COL_BIB)) {
            headerIdx = 0;
        }
    }
    if (!lines[headerIdx]) return { headers: [], rows: [] };

    const headers = splitRow(lines[headerIdx]);
    const results = [];

    for (let i = headerIdx + 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const values = splitRow(lines[i]);
        const obj = {};
        headers.forEach((header, index) => {
            if (header) {
                obj[header] = values[index] || '';
            }
        });
        Object.defineProperty(obj, '_rowNumber', { value: i + 1, enumerable: false });
        results.push(obj);
    }
    return { headers, rows: results };
}

// --- 2. Parse to Numeric Seconds ---
export function parseToNumeric(val) {
    if (!val) return null;
    if (typeof val === 'number') return val;
    if (typeof val === 'string' && val.includes(':')) {
        const parts = val.split(':').map(Number);
        if (parts.length === 2) return (parts[0] * 60) + parts[1];
        if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
    }
    const num = parseFloat(val);
    return isNaN(num) ? null : num;
}

// --- 3. Format Bytes ---
export function formatBytes(bytes, decimals = 2) {
    if (!+bytes) return '0 B';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['B', 'kB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

// --- 4. Process Results Data (Filters) ---
// Rows hidden from the standings are reported by validation.js
// (EXCLUDED_FROM_STANDINGS), never dropped silently.
export function processResultsData(rows) {
    const allData = rows.filter(row => {
        const time = parseToNumeric(row[COL_TIME]);
        return time === null || (time >= MIN_TIME_SAMPLE && time <= MAX_TIME_SAMPLE);
    });
    return { allData };
}

// --- 4b. Google Sheets CSV export URL from an edit URL ---
export function sheetCsvUrl(url) {
    if (!url) return null;
    const idMatch = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (!idMatch) return null;
    const gidMatch = url.match(/[?&#]gid=([0-9]+)/);
    const gid = gidMatch ? gidMatch[1] : '0';
    return `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv&gid=${gid}&t=${Date.now()}`;
}

// --- 5. Fastest Score by Class ---
export function getFastestScoresByClass(rows) {
    const fastestByClass = {};
    if (!rows || !Array.isArray(rows)) return fastestByClass;

    rows.forEach(row => {
        const cls = row[COL_CLASS];
        if (!cls) return;
        const score = parseToNumeric(row[COL_SCORE]);
        if (score !== null && score > 0 && score < MAX_TIME_SAMPLE) {
            if (fastestByClass[cls] === undefined || score < fastestByClass[cls]) {
                fastestByClass[cls] = score;
            }
        }
    });

    return fastestByClass;
}

// --- 6. Format Score Display ("Raw + Penalties = Score" or "+XXs, YY%") ---
export function formatScoreDisplay(row, fastestScore, showRelative = false) {
    if (!row) return '—';

    const rawNum = parseToNumeric(row[COL_TIME]);
    const penaltiesNum = parseToNumeric(row['Total Penalties']) ?? 0;
    let scoreNum = parseToNumeric(row[COL_SCORE]);

    if (scoreNum === null && rawNum !== null) {
        scoreNum = rawNum + penaltiesNum;
    }

    if (rawNum === null && scoreNum === null) {
        return row[COL_SCORE] || row[COL_TIME] || '—';
    }

    if (scoreNum === 999 || rawNum === 999 || row[COL_SCORE] === 'DNF' || row[COL_TIME] === 'DNF') {
        return 'DNF';
    }

    const rawStr = rawNum !== null ? rawNum.toFixed(2) : (row[COL_TIME] || '0.00');
    const scoreStr = scoreNum !== null ? scoreNum.toFixed(2) : (row[COL_SCORE] || '0.00');

    const display = `${rawStr} + ${penaltiesNum} = ${scoreStr}`;

    if (showRelative && fastestScore !== undefined && fastestScore !== null && scoreNum !== null && scoreNum > fastestScore && fastestScore > 0) {
        const diff = scoreNum - fastestScore;
        const pct = ((diff / fastestScore) * 100).toFixed(1);
        return `+${diff.toFixed(2)}s, ${pct}%`;
    }

    return display;
}
