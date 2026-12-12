import 'dart:io';

import 'package:archive/archive.dart' show Archive, ArchiveFile, ZipEncoder;
import 'package:crypto/crypto.dart' as crypto;
import 'package:flutter_test/flutter_test.dart';
import 'package:gamelab/src/catalog.dart';
import 'package:gamelab/src/game_store.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:path/path.dart' as p;

List<int> makePack(String id, String marker, {Map<String, String> extra = const {}}) {
  final a = Archive()
    ..add(ArchiveFile.string('_lib/core.js', '// core $marker'))
    ..add(ArchiveFile.string('$id/index.html', '<html><head></head><body>$marker<script src="../_lib/core.js"></script></body></html>'));
  extra.forEach((k, v) => a.add(ArchiveFile.string(k, v)));
  return ZipEncoder().encode(a);
}

CatalogGame meta(String id, String version, List<int> zip, {String? sha}) => CatalogGame(
      id: id,
      title: id,
      pitch: '',
      pack: 'https://example.org/packs/$id.zip',
      packBytes: zip.length,
      packSha256: sha ?? crypto.sha256.convert(zip).toString(),
      version: version,
      entry: '$id/index.html',
    );

void main() {
  late Directory tmp;
  late GameStore store;

  setUp(() async {
    tmp = await Directory.systemTemp.createTemp('gamelab_test');
    store = GameStore(Directory(p.join(tmp.path, 'games')));
  });
  tearDown(() async {
    store.close();
    await tmp.delete(recursive: true);
  });

  Future<File> write(String name, List<int> bytes) async {
    final f = File(p.join(tmp.path, name));
    await f.writeAsBytes(bytes);
    return f;
  }

  test('install, update switches version atomically and removes the old one', () async {
    final z1 = makePack('g1', 'one');
    final v1 = await store.installFromFile(meta('g1', 'v1', z1), await write('a.zip', z1));
    expect(await v1.entryFile.readAsString(), contains('one'));
    expect((await store.installed('g1'))!.version, 'v1');

    final z2 = makePack('g1', 'two');
    final v2 = await store.installFromFile(meta('g1', 'v2', z2), await write('b.zip', z2));
    final now = (await store.installed('g1'))!;
    expect(now.version, 'v2');
    expect(await now.entryFile.readAsString(), contains('two'));
    expect(File(p.join(v2.dir.path, '_lib', 'core.js')).existsSync(), isTrue);
    expect(Directory(p.join(tmp.path, 'games', 'g1', 'v1')).existsSync(), isFalse, reason: 'old version deleted');
    final left = Directory(p.join(tmp.path, 'games', 'g1')).listSync().map((e) => p.basename(e.path)).toSet();
    expect(left, {'v2', 'current.json'});
  });

  test('checksum mismatch keeps the installed version playable', () async {
    final z1 = makePack('g1', 'one');
    await store.installFromFile(meta('g1', 'v1', z1), await write('a.zip', z1));
    final z2 = makePack('g1', 'two');
    await expectLater(
      store.installFromFile(meta('g1', 'v2', z2, sha: '00' * 32), await write('b.zip', z2)),
      throwsA(isA<InstallException>()),
    );
    final now = (await store.installed('g1'))!;
    expect(now.version, 'v1');
    expect(await now.entryFile.readAsString(), contains('one'));
  });

  test('pack without the entry file is rejected, nothing installed', () async {
    final z = makePack('other', 'x');
    await expectLater(store.installFromFile(meta('g1', 'v1', z), await write('a.zip', z)), throwsA(isA<InstallException>()));
    expect(await store.installed('g1'), isNull);
  });

  test('zip-slip entries are rejected', () async {
    final z = makePack('g1', 'x', extra: {'../../escape.txt': 'boom'});
    await expectLater(store.installFromFile(meta('g1', 'v1', z), await write('a.zip', z)), throwsA(isA<InstallException>()));
    expect(File(p.join(tmp.path, 'escape.txt')).existsSync(), isFalse);
    expect(await store.installed('g1'), isNull);
  });

  test('download streams with progress, then installs; delete removes it', () async {
    final z = makePack('g1', 'net');
    final client = MockClient.streaming((req, _) async {
      expect(req.url.toString(), 'https://example.org/packs/g1.zip');
      final chunks = [for (var i = 0; i < z.length; i += 1000) z.sublist(i, (i + 1000).clamp(0, z.length))];
      return http.StreamedResponse(Stream.fromIterable(chunks), 200, contentLength: z.length);
    });
    final s = GameStore(Directory(p.join(tmp.path, 'games')), client: client);
    final progress = <double>[];
    final g = await s.download(meta('g1', 'v1', z), onProgress: progress.add);
    expect(progress.last, 1.0);
    expect(progress, orderedEquals([...progress]..sort()));
    expect(await g.entryFile.readAsString(), contains('net'));
    expect((await s.installedAll()).keys, ['g1']);
    expect(Directory(p.join(tmp.path, 'games', '.tmp')).listSync(), isEmpty, reason: 'temp download removed');

    await s.delete('g1');
    expect(await s.installed('g1'), isNull);
    expect(Directory(p.join(tmp.path, 'games', 'g1')).existsSync(), isFalse);
  });

  test('HTTP error does not touch the installed version', () async {
    final z1 = makePack('g1', 'one');
    await store.installFromFile(meta('g1', 'v1', z1), await write('a.zip', z1));
    final s = GameStore(Directory(p.join(tmp.path, 'games')), client: MockClient((_) async => http.Response('nope', 404)));
    await expectLater(s.download(meta('g1', 'v2', z1)), throwsA(isA<InstallException>()));
    expect((await s.installed('g1'))!.version, 'v1');
  });
}
