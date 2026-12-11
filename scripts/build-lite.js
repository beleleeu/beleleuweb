// Gera o beleleuweb-lite (portátil) para PCs muito fracos, sem alterar o package.json do projeto.
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const pkgPath = path.join(root, 'package.json');
const original = fs.readFileSync(pkgPath, 'utf8');
const pkg = JSON.parse(original);
pkg.bwLite = true;
pkg.build = { ...pkg.build, appId: 'com.beleleu.beleleuweb.lite', productName: 'beleleuweb-lite', directories: { output: 'dist-lite' },
  win: { icon: 'assets/app.ico', target: [{ target: 'portable', arch: ['x64'] }], artifactName: 'beleleuweb-lite-${version}.${ext}' } };
try {
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
  const r = spawnSync('npx', ['electron-builder', '--win', 'portable'], { cwd: root, stdio: 'inherit', shell: true });
  process.exitCode = r.status || 0;
} finally {
  fs.writeFileSync(pkgPath, original);
}
