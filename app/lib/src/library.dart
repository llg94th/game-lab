import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:path/path.dart' as p;

import 'catalog.dart';
import 'game_store.dart';

enum GameStatus { notInstalled, downloading, installed, updateAvailable }

/// One row on the home screen: catalog entry (may be null when offline and the game
/// was removed from the catalog) plus local install state.
class GameItem {
  GameItem({required this.meta, this.installed, this.progress});

  final CatalogGame meta; // latest known metadata (catalog, else the installed copy)
  final InstalledGame? installed;
  final double? progress; // non-null while downloading

  GameStatus get status {
    if (progress != null) return GameStatus.downloading;
    if (installed == null) return GameStatus.notInstalled;
    return installed!.version == meta.version ? GameStatus.installed : GameStatus.updateAvailable;
  }
}

/// App state: catalog (network with cached copy for offline), installs, downloads.
class GameLibrary extends ChangeNotifier {
  GameLibrary({required this.dataDir, http.Client? client, this.catalogUrl = kCatalogUrl})
      : _client = client ?? http.Client(),
        store = GameStore(Directory(p.join(dataDir.path, 'games')), client: client);

  final Directory dataDir;
  final String catalogUrl;
  final http.Client _client;
  final GameStore store;

  Catalog? _catalog;
  Map<String, InstalledGame> _installed = {};
  final Map<String, double> _progress = {};

  bool loading = false;
  bool offline = false; // last refresh failed; showing cached data
  String? error;
  String query = '';

  File get _catalogCache => File(p.join(dataDir.path, 'catalog.json'));

  List<GameItem> get items {
    final out = <GameItem>[];
    final seen = <String>{};
    for (final g in _catalog?.games ?? const <CatalogGame>[]) {
      seen.add(g.id);
      out.add(GameItem(meta: g, installed: _installed[g.id], progress: _progress[g.id]));
    }
    // Installed games no longer (or not yet) in the catalog stay playable.
    for (final i in _installed.values) {
      if (seen.add(i.meta.id)) out.add(GameItem(meta: i.meta, installed: i, progress: _progress[i.meta.id]));
    }
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return out;
    return out.where((e) => e.meta.title.toLowerCase().contains(q) || e.meta.pitch.toLowerCase().contains(q)).toList();
  }

  bool get isEmpty => (_catalog?.games.isEmpty ?? true) && _installed.isEmpty;

  Future<void> init() async {
    await store.cleanup();
    _installed = await store.installedAll();
    try {
      if (await _catalogCache.exists()) {
        _catalog = Catalog.parse(await _catalogCache.readAsString(), base: Uri.parse(catalogUrl));
      }
    } catch (_) {}
    notifyListeners();
    await refresh();
  }

  Future<void> refresh() async {
    if (loading) return;
    loading = true;
    error = null;
    notifyListeners();
    try {
      final res = await _client.get(Uri.parse(catalogUrl), headers: {'Cache-Control': 'no-cache'}).timeout(const Duration(seconds: 15));
      if (res.statusCode != 200) throw HttpException('HTTP ${res.statusCode}');
      final body = res.body;
      _catalog = Catalog.parse(body, base: Uri.parse(catalogUrl));
      await dataDir.create(recursive: true);
      final tmp = File('${_catalogCache.path}.tmp');
      await tmp.writeAsString(body, flush: true);
      await tmp.rename(_catalogCache.path);
      offline = false;
    } catch (e) {
      offline = true;
      if (_catalog == null && _installed.isEmpty) error = 'Could not load the game list. Check your connection and pull to refresh.';
    } finally {
      _installed = await store.installedAll();
      loading = false;
      notifyListeners();
    }
  }

  void setQuery(String q) {
    query = q;
    notifyListeners();
  }

  /// Downloads (or updates) a game. Returns an error message, or null on success.
  Future<String?> download(CatalogGame game) async {
    if (_progress.containsKey(game.id)) return null;
    _progress[game.id] = 0;
    notifyListeners();
    var lastNotify = DateTime.fromMillisecondsSinceEpoch(0);
    try {
      final g = await store.download(game, onProgress: (v) {
        _progress[game.id] = v;
        final now = DateTime.now();
        if (now.difference(lastNotify).inMilliseconds > 80) {
          lastNotify = now;
          notifyListeners();
        }
      });
      _installed[game.id] = g;
      return null;
    } on InstallException catch (e) {
      return e.message;
    } on SocketException {
      return 'No connection. Try again when you are online.';
    } on TimeoutException {
      return 'Download timed out. Try again.';
    } on http.ClientException {
      return 'No connection. Try again when you are online.';
    } catch (e) {
      return 'Download failed: $e';
    } finally {
      _progress.remove(game.id);
      notifyListeners();
    }
  }

  Future<void> delete(String id) async {
    await store.delete(id);
    _installed.remove(id);
    notifyListeners();
  }
}
