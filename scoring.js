// --- 1. Format Station Name & Auto-Selection ---
export function formatStationName(name) {
    if (name === "A" || name === "B" || name === "C" || name === "D") {
        return `Station ${name}`;
    }
    return name;
}

export function getAutoSelectedStation(stations) {
    if (Array.isArray(stations) && stations.length === 1) {
        return formatStationName(stations[0].name);
    }
    return '';
}

// --- 2. Get Station Gate Map and Finish Status ---
export function getStationGateMap(stations) {
    const stationGateMap = {};
    const isFinishStation = {};
    let lastMaxGate = 0;

    stations.forEach(station => {
        const stationName = formatStationName(station.name);
        isFinishStation[stationName] = !!station.is_finish;

        if (station.max_gate) {
            const startGate = lastMaxGate + 1;
            const endGate = station.max_gate;
            stationGateMap[stationName] = [];
            for (let i = startGate; i <= endGate; i++) {
                stationGateMap[stationName].push(i);
            }
            lastMaxGate = station.max_gate;
        } else {
            stationGateMap[stationName] = [];
        }
    });

    return { stationGateMap, isFinishStation };
}

// --- 2. Format Time Input (RTL fill to M:SS.HH) ---
export function formatTime(digits) {
    let inputDigits = digits.replace(/\D/g, '');

    if (inputDigits.length > 6) {
        inputDigits = inputDigits.substring(0, 6);
    }

    if (inputDigits.length === 0) {
        return '';
    }

    const paddedDigits = inputDigits.padStart(6, '0');
    const mm = paddedDigits.substring(0, 2);
    const ss = paddedDigits.substring(2, 4);
    const hh = paddedDigits.substring(4, 6);

    return `${parseInt(mm, 10)}:${ss}.${hh}`;
}

// --- 3. Convert Time (MM:SS.HH or M:SS.HH) to Decimal Seconds ---
export function convertTimeToSeconds(timeStr) {
    if (!timeStr) return '';
    if (timeStr === 'DNF' || timeStr === '999.0') return '999.0';
    if (typeof timeStr === 'string' && timeStr.includes(':')) {
        const [minutesStr, secondsStr] = timeStr.split(':');
        const minutes = parseInt(minutesStr, 10);
        const seconds = parseFloat(secondsStr);
        if (!isNaN(minutes) && !isNaN(seconds)) {
            return ((minutes * 60) + seconds).toFixed(2);
        }
    }
    const num = parseFloat(timeStr);
    return isNaN(num) ? '' : num.toFixed(2);
}

// --- 4. Keyboard Navigation & Gate Entry Helpers ---
export function getNextTabTarget(targets, current, shiftKey = false) {
    if (!Array.isArray(targets) || targets.length === 0) return null;
    const idx = targets.indexOf(current);
    if (idx === -1) return targets[0];
    const delta = shiftKey ? -1 : 1;
    return targets[(idx + delta + targets.length) % targets.length];
}

export function processGateDigit(currentBuffer, digit, visibleGates) {
    if (!/^\d$/.test(digit) || !Array.isArray(visibleGates) || visibleGates.length === 0) {
        return { buffer: currentBuffer || '', selectedGate: null };
    }

    const visibleSet = new Set(visibleGates);
    const visibleStrings = visibleGates.map(String);

    const isExactOrPrefix = (str) => {
        if (!str || str.startsWith('0')) return false;
        const num = parseInt(str, 10);
        if (visibleSet.has(num)) return true;
        return visibleStrings.some(g => g.startsWith(str));
    };

    const combined = (currentBuffer || '') + digit;
    if (isExactOrPrefix(combined)) {
        const num = parseInt(combined, 10);
        return {
            buffer: combined,
            selectedGate: visibleSet.has(num) ? num : null
        };
    }

    if (isExactOrPrefix(digit)) {
        const num = parseInt(digit, 10);
        return {
            buffer: digit,
            selectedGate: visibleSet.has(num) ? num : null
        };
    }

    return {
        buffer: '',
        selectedGate: null
    };
}

export function getNextGateValue(currentValue, key) {
    if (typeof key !== 'string') return null;
    const normalized = key.toLowerCase();
    if (normalized === 'c') return 'Clean';
    if (normalized === 't') return 'Touch';
    if (normalized === 'f') return 'Fifty';
    if (key === ' ') {
        if (currentValue === 'Clean') return 'Touch';
        if (currentValue === 'Touch') return 'Fifty';
        return 'Clean';
    }
    return null;
}
