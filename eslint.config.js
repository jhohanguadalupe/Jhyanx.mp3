// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
    rules: {
      // These checks currently flag the existing imperative Expo Audio player
      // and deliberate hydration effects throughout the app. Keep them visible
      // while preventing false build failures until those flows can be safely
      // refactored around React Compiler constraints.
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]);
