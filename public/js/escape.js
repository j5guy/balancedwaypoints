// HTML-escaping for text that goes into a template literal assigned to innerHTML. Anything a person typed
// (names, notes, labels, emails, ...) must go through BWEscape.html(...) before it is put into markup, in
// text and in attribute values alike (it escapes & < > " '). Prefer textContent or setAttribute when you
// build elements one at a time; use this when you have to build a string of HTML.
(function (root) {
    const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function html(value) {
        return value === null || value === undefined ? '' : String(value).replace(/[&<>"']/g, (c) => MAP[c]);
    }
    root.BWEscape = { html };
})(window);
