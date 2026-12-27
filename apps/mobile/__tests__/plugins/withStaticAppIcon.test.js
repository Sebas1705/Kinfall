const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { applyStaticAppIcon, copyStaticIcons } = require('../../plugins/withStaticAppIcon');

const manifest = (attributes) => ({
  manifest: {
    $: {},
    application: [{
      $: { 'android:name': '.MainApplication', ...attributes },
      activity: [{
        $: { 'android:name': '.MainActivity' },
        'intent-filter': [{
          action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
          category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
        }],
      }],
    }],
  },
});

describe('withStaticAppIcon', () => {
  test('the application gets the PNG icon and the launcher activity keeps the generated ones', () => {
    const out = applyStaticAppIcon(manifest({ 'android:icon': '@mipmap/ic_launcher', 'android:roundIcon': '@mipmap/ic_launcher_round' }));
    const [application] = out.manifest.application;
    expect(application.$['android:icon']).toBe('@mipmap/ic_launcher_static');
    expect(application.$).not.toHaveProperty('android:roundIcon');
    expect(application.activity[0].$['android:icon']).toBe('@mipmap/ic_launcher');
    expect(application.activity[0].$['android:roundIcon']).toBe('@mipmap/ic_launcher_round');
  });

  test('applying it twice changes nothing more', () => {
    const once = applyStaticAppIcon(manifest({ 'android:icon': '@mipmap/ic_launcher' }));
    const copy = JSON.parse(JSON.stringify(once));
    expect(applyStaticAppIcon(once)).toEqual(copy);
  });

  test('a manifest without an icon fails the prebuild', () => {
    expect(() => applyStaticAppIcon(manifest({}))).toThrow('no android:icon');
  });

  test('copies one PNG of the right size per density', () => {
    const res = fs.mkdtempSync(path.join(os.tmpdir(), 'kinfall-res-'));
    try {
      copyStaticIcons(path.join(__dirname, '../..'), res);
      const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
      for (const [density, size] of Object.entries(sizes)) {
        const png = fs.readFileSync(path.join(res, `mipmap-${density}`, 'ic_launcher_static.png'));
        expect(png.subarray(1, 4).toString()).toBe('PNG');
        expect(png.readUInt32BE(16)).toBe(size);
        expect(png.readUInt32BE(20)).toBe(size);
      }
    } finally {
      fs.rmSync(res, { recursive: true, force: true });
    }
  });
});
