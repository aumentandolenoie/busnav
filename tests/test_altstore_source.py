import json, pathlib, plistlib, sys, tempfile, unittest, zipfile
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import altstore_source as a


def ipa(folder, n, bundle='app.lineapilot.native'):
    info = plistlib.loads((ROOT / 'ios/Sources/Info.plist').read_bytes())
    info.update(CFBundleIdentifier=bundle, CFBundleShortVersionString=f'1.0.{n}', CFBundleVersion=str(n), MinimumOSVersion='16.0')
    path = pathlib.Path(folder) / f'{n}.ipa'
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('Payload/LineaPilot.app/Info.plist', plistlib.dumps(info))
    return path


class Source(unittest.TestCase):
    def test_newest_first_and_same_as_ipa(self):
        with tempfile.TemporaryDirectory() as d:
            data = {}
            for n in range(1, 9):
                data = a.update('ios-preview', f'ios-preview-{n}', f'https://x/{n}.ipa', ipa(d, n), data, '2026-12-31T00:00:00Z')
            data = a.update('ios-preview', 'ios-preview-8', 'https://x/8.ipa', ipa(d, 8), data, '2026-12-31T00:00:00Z')
            app = data['apps'][0]
            self.assertEqual([v['buildVersion'] for v in app['versions']], ['8', '7', '6', '5', '4'])
            self.assertEqual(app['versions'][0]['size'], (pathlib.Path(d) / '8.ipa').stat().st_size)
            self.assertEqual(set(app['appPermissions']['privacy']), {'NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription'})
            with self.assertRaises(AssertionError):
                a.update('ios-beta', 't', 'u', ipa(d, 9), {}, '')

    def test_published_files(self):
        for c in a.CHANNELS.values():
            data = json.loads((ROOT / c['file']).read_text())
            self.assertEqual(data['apps'][0]['bundleIdentifier'], c['id'])
            self.assertTrue((ROOT / c['icon']).exists())


if __name__ == '__main__':
    unittest.main()
