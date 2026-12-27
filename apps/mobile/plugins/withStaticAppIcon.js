// Expo config plugin: a PNG icon on <application>, so Firebase App Distribution can show it.
//
// `expo prebuild` writes the launcher icons as WebP plus an adaptive XML, and App Tester then shows a
// placeholder with the app name. This plugin copies the PNGs of assets/launcher-static/ (made by
// scripts/make-icons.mjs) as @mipmap/ic_launcher_static and points <application> to them. The launcher
// activity gets the generated icons, so home screens keep the adaptive and themed (monochrome) icon.
const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const STATIC_ICON = '@mipmap/ic_launcher_static';

function applyStaticAppIcon(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  const { 'android:icon': icon, 'android:roundIcon': roundIcon } = application.$;
  // Already applied (a prebuild over an existing android/ folder).
  if (icon === STATIC_ICON) return manifest;
  if (!icon) throw new Error('withStaticAppIcon: no android:icon on <application>');
  activity.$['android:icon'] = icon;
  if (roundIcon) activity.$['android:roundIcon'] = roundIcon;
  application.$['android:icon'] = STATIC_ICON;
  // Without it Android uses android:icon; the generated round icon is WebP too.
  delete application.$['android:roundIcon'];
  return manifest;
}

function copyStaticIcons(projectRoot, resDir) {
  for (const density of DENSITIES) {
    const folder = path.join(resDir, `mipmap-${density}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(
      path.join(projectRoot, 'assets', 'launcher-static', `${density}.png`),
      path.join(folder, 'ic_launcher_static.png'),
    );
  }
}

module.exports = function withStaticAppIcon(config) {
  const withIcons = withDangerousMod(config, [
    'android',
    (cfg) => {
      copyStaticIcons(cfg.modRequest.projectRoot, path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res'));
      return cfg;
    },
  ]);
  return withAndroidManifest(withIcons, (cfg) => {
    cfg.modResults = applyStaticAppIcon(cfg.modResults);
    return cfg;
  });
};

module.exports.applyStaticAppIcon = applyStaticAppIcon;
module.exports.copyStaticIcons = copyStaticIcons;
