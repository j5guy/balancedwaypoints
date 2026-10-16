// Small fakes for testing permission code without a database or a running server.

// An Express response that records what the guard did with it.
function fakeRes() {
    return {
        statusCode: 200,
        redirected: null,
        rendered: null,
        body: undefined,
        locals: {},
        status(code) { this.statusCode = code; return this; },
        redirect(url) { this.redirected = url; return this; },
        render(view, data) { this.rendered = { view, data }; return this; },
        json(data) { this.body = data; return this; }
    };
}

// Runs a middleware (sync or async) and reports what happened:
// 'next', 'redirect:<path>', or 'status:<code>'.
async function run(middleware, req) {
    const res = fakeRes();
    let nexted = false;
    await middleware({ originalUrl: '/x', path: '/x', query: {}, body: {}, session: {}, get: () => undefined, ...req }, res, () => { nexted = true; });
    if (nexted) return 'next';
    if (res.redirected) return `redirect:${res.redirected.split('?')[0]}`;
    return `status:${res.statusCode}`;
}

// Replaces object[name] for the length of a test, then puts it back.
function stub(t, object, name, replacement) {
    const original = object[name];
    object[name] = replacement;
    t.after(() => { object[name] = original; });
}

module.exports = { fakeRes, run, stub };
