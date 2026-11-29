// electron-builder afterPack hook: ad-hoc sign the macOS app (`codesign -s -`).
//
// There is no Apple Developer account, so the app can't be properly signed or
// notarized. But Apple Silicon refuses to run arm64 code with no valid
// signature at all, and packaging (Info.plist, app.asar) invalidates the one
// Electron ships with. An ad-hoc signature fixes that; Gatekeeper still shows
// the one-time "Open Anyway" prompt for friends (see desktop/INSTALL.md).
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`[after-pack] ad-hoc signing ${app}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' });
};
