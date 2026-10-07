// Transaction/schedule dates are stored as bare calendar dates (UTC
// midnight — see how <input type="date"> values round-trip below), not
// real point-in-time timestamps. Formatting them with the browser's local
// timezone (plain .toLocaleDateString()) shifts the displayed day back by
// one for anyone west of UTC — this locks formatting to UTC so the
// calendar date shown always matches the one that was entered/stored.
(function (root) {
    function formatDate(dateInput) {
        return new Date(dateInput).toLocaleDateString(undefined, { timeZone: 'UTC' });
    }

    // For <input type="date"> — already timezone-safe since toISOString()
    // always renders in UTC, matching how these dates are stored.
    function toDateInputValue(dateInput) {
        return new Date(dateInput).toISOString().slice(0, 10);
    }

    // "Today" as the user's own local calendar day — deliberately NOT
    // toISOString(), which reads the UTC day and would already show
    // tomorrow's date for anyone west of UTC during their evening hours.
    function todayDateInputValue() {
        // The user's chosen timezone (My Account > General, or the instance
        // default) — see views/components/head.ejs. Falls back to the
        // browser's own zone if it's missing or the browser rejects it.
        const meta = document.querySelector('meta[name="bw-timezone"]');
        const timeZone = meta && meta.content;
        if (timeZone) {
            try {
                // en-CA formats as YYYY-MM-DD.
                return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
            } catch (err) { /* fall through to browser-local */ }
        }
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    root.BWDate = { formatDate, toDateInputValue, todayDateInputValue };
})(window);
