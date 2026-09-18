// Compares this project's "X.Y.Z" + optional trailing-letter-suffix version
// strings (e.g. "0.20.1b" — see package.json/release tags), not full semver:
// there's no prerelease/build-metadata ordering here, just a version that
// only ever goes up. A leading "v" (as on release tags) and any non-digit
// suffix on the last segment are stripped before comparing.
function parseVersion(version) {
    return String(version || '')
        .replace(/^v/i, '')
        .split('.')
        .map((segment) => parseInt(segment, 10) || 0);
}

// Returns 1 if a > b, -1 if a < b, 0 if equal.
function compareVersions(a, b) {
    const partsA = parseVersion(a);
    const partsB = parseVersion(b);
    const length = Math.max(partsA.length, partsB.length);
    for (let i = 0; i < length; i++) {
        const diff = (partsA[i] || 0) - (partsB[i] || 0);
        if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
}

module.exports = { compareVersions };
