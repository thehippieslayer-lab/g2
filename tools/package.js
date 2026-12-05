// Builds the desktop app for Windows, macOS or Linux.
//
//   node tools/package.js            the system this computer runs
//   node tools/package.js linux      one system: win, mac or linux
//   node tools/package.js all        every system this computer can build
//
// (npm run package, npm run package:linux and so on call this.)
//
// What it makes, in the dist folder:
//   Windows  dist/G2-win32-x64/         a folder with G2.exe in it
//   Linux    dist/G2-linux-x64/         a folder with the program G2 in it
//            dist/G2-linux-x64.tar.gz   the same, packed for sending (built on Mac or Linux only)
//   macOS    dist/G2-darwin-universal/G2.app   one app for Intel and Apple Silicon Macs
//            dist/G2-mac.zip                    the same, packed for sending
//
// WHAT CAN BE BUILT WHERE
// A Mac app contains "symbolic links" (files that point at other files), and
// Windows cannot create those without administrator rights, so a Mac app can
// only be built on a Mac. Windows and Linux apps can be built anywhere.
// Linux programs also need an "executable" mark on the file, which Windows
// disks cannot store, so the Linux .tar.gz is only made on Mac or Linux. The
// GitHub workflow in .github/workflows/build.yml builds all three on GitHub's
// own Windows, Mac and Linux machines, so nobody needs to own all three.
//
// The packager is Electron's own tool (@electron/packager). It copies the
// project into a ready-made copy of Electron for the chosen system and renames
// it G2. It downloads that copy of Electron the first time (about 100 MB per
// system) and keeps it for next time.

import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const HOST = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];

const TARGETS = {
  win: { platform: 'win32', arch: 'x64' },
  linux: { platform: 'linux', arch: 'x64' },
  // "universal" = one app holding both the Intel and the Apple Silicon versions.
  mac: { platform: 'darwin', arch: 'universal' },
};

// Files the game needs: src, client, server, desktop, sandbox, the card
// pictures, package.json. Everything else stays out of the app.
// Each pattern is matched against the path from the project folder, e.g. "/test/rules.test.js".
const IGNORE = [/^\/(test|tools|dist|docs|\.git|\.github|\.claude|\.remember)($|\/)/, /^\/G2 rules\.txt$/, /^\/creator-questions\.md$/];

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

async function build(name) {
  const t = TARGETS[name];
  if (name === 'mac' && HOST !== 'mac') {
    console.log('Skipping mac: a Mac app can only be built on a Mac (or by the GitHub workflow).');
    return;
  }
  console.log(`\nBuilding ${name}...`);
  const [dir] = await packager({
    dir: ROOT,
    out: DIST,
    name: 'G2',
    platform: t.platform,
    arch: t.arch,
    overwrite: true,
    ignore: IGNORE,
    appBundleId: 'com.g2.gremlinsandgoobers', // macOS: the app's unique name
    appCategoryType: 'public.app-category.card-games', // macOS: the Finder category
  });
  console.log(`  app: ${path.relative(ROOT, dir)}`);

  if (name === 'linux' && HOST !== 'win') {
    const file = path.join(DIST, 'G2-linux-x64.tar.gz');
    rmSync(file, { force: true });
    run('tar', ['-czf', file, path.basename(dir)], DIST);
    console.log(`  archive: ${path.relative(ROOT, file)}`);
  }

  if (name === 'mac') {
    const appPath = path.join(dir, 'G2.app');
    // macOS refuses to start an app with no signature at all on Apple Silicon.
    // A real signature costs a paid Apple developer account; this "ad-hoc"
    // signature ("-") is free and is enough for the app to run once the player
    // has approved it (see the README).
    run('codesign', ['--force', '--deep', '--sign', '-', appPath]);
    const file = path.join(DIST, 'G2-mac.zip');
    rmSync(file, { force: true });
    // ditto is the Mac's own copier. Unlike most zip tools it keeps the
    // symbolic links inside the app, without which the app is broken.
    run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', appPath, file]);
    console.log(`  archive: ${path.relative(ROOT, file)}`);
  }
}

const arg = process.argv[2] || HOST;
const names = arg === 'all' ? Object.keys(TARGETS) : [arg];
for (const n of names) {
  if (!TARGETS[n]) {
    console.error(`Unknown system "${n}". Use win, mac, linux or all.`);
    process.exit(1);
  }
}
if (!existsSync(path.join(ROOT, 'node_modules', 'electron'))) {
  console.error('Run "npm install" first.');
  process.exit(1);
}
for (const n of names) await build(n);
