import 'package:flutter_test/flutter_test.dart';
import 'package:gamelab/src/catalog.dart';

void main() {
  const body = '''
{
  "version": 1,
  "updated": "2026-12-12T22:05:10.230Z",
  "games": [
    {
      "id": "01-sand-funnel", "title": "Sand Funnel", "pitch": "Sand pours.",
      "preview": "https://llg94th.github.io/game-lab/previews/01-sand-funnel-reel-01.gif",
      "video": "https://llg94th.github.io/game-lab/videos/01-sand-funnel-reel-01.mp4",
      "pack": "https://llg94th.github.io/game-lab/packs/01-sand-funnel.zip",
      "packBytes": 13046, "packSha256": "ABCDEF", "version": "ca312da4a02e25d4",
      "entry": "01-sand-funnel/index.html"
    },
    { "id": "02-rel", "pack": "packs/02-rel.zip", "packSha256": "11", "version": "v2", "preview": "previews/x.gif" },
    { "id": "01-sand-funnel", "pack": "dup.zip", "packSha256": "22", "version": "dup" },
    { "id": "../evil", "pack": "x.zip", "packSha256": "33", "version": "v" },
    { "id": "bad-version", "pack": "x.zip", "packSha256": "44", "version": "../v" },
    { "id": "no-pack", "packSha256": "55", "version": "v" },
    { "id": "bad-entry", "pack": "x.zip", "packSha256": "66", "version": "v", "entry": "../../etc/passwd" },
    "not an object"
  ]
}''';

  test('parses games, skips malformed/unsafe/duplicate entries', () {
    final c = Catalog.parse(body, base: Uri.parse('https://example.org/game-lab/catalog.json'));
    expect(c.version, 1);
    expect(c.updated, DateTime.parse('2026-12-12T22:05:10.230Z'));
    expect(c.games.map((g) => g.id), ['01-sand-funnel', '02-rel', 'bad-entry']);

    final a = c.games[0];
    expect(a.title, 'Sand Funnel');
    expect(a.packBytes, 13046);
    expect(a.packSha256, 'abcdef', reason: 'sha is normalised to lower case');
    expect(a.entry, '01-sand-funnel/index.html');
    expect(a.video, endsWith('.mp4'));
  });

  test('resolves relative URLs and defaults title/entry', () {
    final c = Catalog.parse(body, base: Uri.parse('https://example.org/game-lab/catalog.json'));
    final b = c.games[1];
    expect(b.pack, 'https://example.org/game-lab/packs/02-rel.zip');
    expect(b.preview, 'https://example.org/game-lab/previews/x.gif');
    expect(b.video, isNull);
    expect(b.title, '02-rel');
    expect(b.entry, '02-rel/index.html');
    expect(c.games[2].entry, 'bad-entry/index.html', reason: 'entries escaping the pack are replaced');
  });

  test('round-trips through toJson (used for the installed-game pointer)', () {
    final g = Catalog.parse(body).games.first;
    final again = CatalogGame.tryParse(g.toJson())!;
    expect(again.toJson(), g.toJson());
  });

  test('rejects documents without a games list', () {
    expect(() => Catalog.parse('{"version":1}'), throwsFormatException);
    expect(() => Catalog.parse('[]'), throwsFormatException);
  });

  test('formatBytes', () {
    expect(formatBytes(0), '');
    expect(formatBytes(900), '900 B');
    expect(formatBytes(13046), '13 KB');
    expect(formatBytes(3 * 1024 * 1024 + 200000), '3.2 MB');
  });
}
