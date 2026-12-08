const fs = require('node:fs');
const path = require('node:path');

const distDir = path.resolve(__dirname, '..', 'dist');
const sourceFontDir = path.join(
  distDir,
  'assets',
  'node_modules',
  '@expo',
  'vector-icons',
  'build',
  'vendor',
  'react-native-vector-icons',
  'Fonts'
);
const publicFontDir = path.join(distDir, 'fonts');
const webBundleDir = path.join(distDir, '_expo', 'static', 'js', 'web');
const sourceUrlPrefix =
  '/assets/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/';

if (!fs.existsSync(sourceFontDir) || !fs.existsSync(webBundleDir)) {
  throw new Error('No se encontraron las fuentes exportadas de Expo para la web.');
}

const fonts = fs.readdirSync(sourceFontDir).filter((file) => file.endsWith('.ttf'));
if (fonts.length === 0) {
  throw new Error('Expo no exportó fuentes TTF para los iconos web.');
}

fs.mkdirSync(publicFontDir, { recursive: true });
for (const font of fonts) {
  fs.copyFileSync(path.join(sourceFontDir, font), path.join(publicFontDir, font));
}

const bundles = fs.readdirSync(webBundleDir).filter((file) => file.endsWith('.js'));
let rewrittenReferences = 0;
for (const bundle of bundles) {
  const bundlePath = path.join(webBundleDir, bundle);
  const source = fs.readFileSync(bundlePath, 'utf8');
  const updated = source.replaceAll(sourceUrlPrefix, '/fonts/');
  if (updated !== source) {
    rewrittenReferences += (source.match(/\/assets\/node_modules\/@expo\/vector-icons\/build\/vendor\/react-native-vector-icons\/Fonts\//g) || []).length;
    fs.writeFileSync(bundlePath, updated);
  }
}

if (rewrittenReferences === 0) {
  throw new Error('No se encontraron referencias a las fuentes de iconos en el bundle web.');
}

console.log(`Fuentes web listas: ${fonts.length}; referencias actualizadas: ${rewrittenReferences}.`);
