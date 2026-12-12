import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:archive/archive.dart' show ZipDecoder;
import 'package:crypto/crypto.dart' as crypto;
import 'package:http/http.dart' as http;
import 'package:path/path.dart' as p;

import 'catalog.dart';

/// A game that is unpacked on the device and playable offline.
class InstalledGame {
  const InstalledGame({required this.meta, required this.dir});

  /// Catalog entry the installed version came from (title, preview, version, entry...).
  final CatalogGame meta;

  /// `games/<id>/<version>/` - the pack root (contains `_lib/` and `<id>/`).
  final Directory dir;

  String get version => meta.version;
  File get entryFile => File(p.joinAll([dir.path, ...meta.entry.split('/')]));
}

class InstallException implements Exception {
  InstallException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Layout under [root] (app documents `games/`):
///   `<id>/current.json`   -> pointer to the active version (written atomically)
///   `<id>/<version>/`     -> unpacked pack
///   `.tmp/`               -> downloads and staging dirs (wiped on start)
class GameStore {
  GameStore(this.root, {http.Client? client}) : _client = client ?? http.Client();

  final Directory root;
  final http.Client _client;

  Directory get _tmp => Directory(p.join(root.path, '.tmp'));
  Directory _gameDir(String id) => Directory(p.join(root.path, id));
  File _pointer(String id) => File(p.join(root.path, id, 'current.json'));

  /// Removes leftovers of interrupted downloads/installs.
  Future<void> cleanup() async {
    if (await _tmp.exists()) await _tmp.delete(recursive: true);
  }

  Future<InstalledGame?> installed(String id) async {
    final f = _pointer(id);
    if (!await f.exists()) return null;
    try {
      final meta = CatalogGame.tryParse(jsonDecode(await f.readAsString()));
      if (meta == null || meta.id != id) return null;
      final game = InstalledGame(meta: meta, dir: Directory(p.join(root.path, id, meta.version)));
      return await game.entryFile.exists() ? game : null;
    } on FormatException {
      return null;
    }
  }

  Future<Map<String, InstalledGame>> installedAll() async {
    final res = <String, InstalledGame>{};
    if (!await root.exists()) return res;
    await for (final e in root.list()) {
      if (e is! Directory) continue;
      final id = p.basename(e.path);
      if (id.startsWith('.')) continue;
      final g = await installed(id);
      if (g != null) res[id] = g;
    }
    return res;
  }

  /// Streams the pack to a temp file (reporting 0..1 progress), verifies sha256,
  /// unpacks and switches to it. Throws [InstallException] / [SocketException] etc.
  Future<InstalledGame> download(CatalogGame game, {void Function(double progress)? onProgress}) async {
    await _tmp.create(recursive: true);
    final file = File(p.join(_tmp.path, '${game.id}-${DateTime.now().microsecondsSinceEpoch}.zip'));
    try {
      final res = await _client.send(http.Request('GET', Uri.parse(game.pack))).timeout(const Duration(seconds: 30));
      if (res.statusCode != 200) throw InstallException('Download failed (HTTP ${res.statusCode})');
      final total = res.contentLength ?? game.packBytes;
      var received = 0;
      final sink = file.openWrite();
      try {
        await for (final chunk in res.stream.timeout(const Duration(seconds: 30))) {
          sink.add(chunk);
          received += chunk.length;
          if (total > 0 && onProgress != null) onProgress((received / total).clamp(0.0, 1.0));
        }
      } finally {
        await sink.close();
      }
      return await installFromFile(game, file);
    } finally {
      if (await file.exists()) await file.delete();
    }
  }

  /// Verifies [zip] against the catalog sha256, unpacks into a staging dir, renames it to
  /// `<id>/<version>/`, atomically rewrites `current.json`, then deletes older versions.
  /// The previously installed version stays playable until the switch succeeds.
  Future<InstalledGame> installFromFile(CatalogGame game, File zip) async {
    final bytes = await zip.readAsBytes();
    final digest = crypto.sha256.convert(bytes).toString();
    if (digest != game.packSha256) {
      throw InstallException('Checksum mismatch for ${game.id}');
    }
    await _tmp.create(recursive: true);
    final staging = Directory(p.join(_tmp.path, 'stage-${game.id}-${DateTime.now().microsecondsSinceEpoch}'));
    try {
      await _extract(bytes, staging);
      final entry = File(p.joinAll([staging.path, ...game.entry.split('/')]));
      if (!await entry.exists()) throw InstallException('Pack has no ${game.entry}');

      final gameDir = _gameDir(game.id);
      await gameDir.create(recursive: true);
      final target = Directory(p.join(gameDir.path, game.version));
      if (await target.exists()) await target.delete(recursive: true);
      await staging.rename(target.path);

      final ptrTmp = File('${_pointer(game.id).path}.tmp');
      await ptrTmp.writeAsString(jsonEncode(game.toJson()), flush: true);
      await ptrTmp.rename(_pointer(game.id).path);

      await for (final e in gameDir.list()) {
        if (e is Directory && p.basename(e.path) != game.version) {
          await e.delete(recursive: true);
        }
      }
      return InstalledGame(meta: game, dir: target);
    } finally {
      if (await staging.exists()) await staging.delete(recursive: true);
    }
  }

  Future<void> delete(String id) async {
    final dir = _gameDir(id);
    // Drop the pointer first so a half-deleted game is never treated as installed.
    final ptr = _pointer(id);
    if (await ptr.exists()) await ptr.delete();
    if (await dir.exists()) await dir.delete(recursive: true);
  }

  static Future<void> _extract(List<int> bytes, Directory dest) async {
    final archive = ZipDecoder().decodeBytes(bytes);
    final rootPath = p.normalize(dest.absolute.path);
    await dest.create(recursive: true);
    for (final f in archive.files) {
      if (!f.isFile || f.isSymbolicLink) continue;
      final out = p.normalize(p.join(rootPath, f.name));
      if (!p.isWithin(rootPath, out)) {
        throw InstallException('Unsafe path in pack: ${f.name}');
      }
      final data = f.readBytes();
      if (data == null) continue;
      await File(out).parent.create(recursive: true);
      await File(out).writeAsBytes(data, flush: false);
    }
  }

  void close() => _client.close();
}
