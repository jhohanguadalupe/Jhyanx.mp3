const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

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
    const fingerprint = createHash('md5').update(updated).digest('hex');
    const fingerprintedBundle = `index-${fingerprint}.js`;
    const fingerprintedBundlePath = path.join(webBundleDir, fingerprintedBundle);
    fs.writeFileSync(fingerprintedBundlePath, updated);
    if (fingerprintedBundle !== bundle) {
      fs.unlinkSync(bundlePath);
    }

    const htmlPath = path.join(distDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const previousBundleUrl = `/_expo/static/js/web/${bundle}`;
    if (!html.includes(previousBundleUrl)) {
      throw new Error(`No se encontró ${bundle} en dist/index.html.`);
    }
    fs.writeFileSync(
      htmlPath,
      html.replaceAll(previousBundleUrl, `/_expo/static/js/web/${fingerprintedBundle}`)
    );
  }
}

if (rewrittenReferences === 0) {
  throw new Error('No se encontraron referencias a las fuentes de iconos en el bundle web.');
}

const htmlPath = path.join(distDir, 'index.html');
if (fs.existsSync(htmlPath)) {
  let html = fs.readFileSync(htmlPath, 'utf8');
  const pwaTags = [
    '<link rel="manifest" href="/manifest.webmanifest" />',
    '<meta name="mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
    '<meta name="apple-mobile-web-app-title" content="Jhyanx.mp3 Web" />',
    '<link rel="apple-touch-icon" href="/pwa-icon-512.png" />',
  ].join('\n');
  if (!html.includes('manifest.webmanifest') && html.includes('</head>')) {
    html = html.replace('</head>', `${pwaTags}\n</head>`);
    fs.writeFileSync(htmlPath, html);
  }
}

console.log(`Fuentes web listas: ${fonts.length}; referencias actualizadas: ${rewrittenReferences}.`);
