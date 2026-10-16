const js = require('@eslint/js');
const globals = require('globals');

// Catches real mistakes (undefined names, unreachable code, duplicate keys...) rather than style. Style is
// left alone so the existing code doesn't need rewriting.
module.exports = [
    { ignores: ['node_modules/**', 'public/**', 'dist/**'] },
    js.configs.recommended,
    {
        files: ['**/*.js'],
        languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        rules: {
            'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
            'no-empty': ['error', { allowEmptyCatch: true }],
            'no-useless-escape': 'warn',
            'no-prototype-builtins': 'warn',
            // The text sanitizers strip control characters on purpose, and some strings hold a non-breaking space.
            'no-control-regex': 'off',
            'no-irregular-whitespace': ['error', { skipStrings: true, skipRegExps: true, skipTemplates: true, skipComments: true }],
            'preserve-caught-error': 'off',
            'no-useless-assignment': 'warn'
        }
    },
    {
        // The recording and screenshot scripts run Node, but hand functions to Playwright (page.evaluate and
        // friends) that execute inside the browser page, so window and document are legitimate names there.
        files: ['videos/**/*.js', 'screenshots/**/*.js'],
        languageOptions: { globals: { ...globals.node, ...globals.browser } }
    },
    {
        // Browser scripts served from public/ are ignored above; these are server-side only.
        files: ['test/**/*.js'],
        languageOptions: { globals: { ...globals.node } }
    }
];
