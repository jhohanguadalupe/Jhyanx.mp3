const fs = require('fs');
const path = require('path');

const distDir = path.join(__dirname, '..', 'dist');
const srcAssets = path.join(distDir, 'assets', 'node_modules');
const dstAssets = path.join(distDir, 'assets', 'vendor_modules');
const jsDir = path.join(distDir, '_expo', 'static', 'js', 'web');

if (fs.existsSync(srcAssets)) {
  fs.rmSync(dstAssets, { recursive: true, force: true });
  fs.cpSync(srcAssets, dstAssets, { recursive: true });
  fs.rmSync(srcAssets, { recursive: true, force: true });
}

if (fs.existsSync(jsDir)) {
  for (const file of fs.readdirSync(jsDir)) {
    if (!file.endsWith('.js')) continue;
    const full = path.join(jsDir, file);
    const content = fs.readFileSync(full, 'utf8');
    if (content.includes('/assets/node_modules/')) {
      fs.writeFileSync(full, content.replaceAll('/assets/node_modules/', '/assets/vendor_modules/'), 'utf8');
    }
  }
}
console.log('Rewrote dist font paths from /assets/node_modules/ to /assets/vendor_modules/');
