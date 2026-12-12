import 'dart:convert';

/// Default catalog location (GitHub Pages). Override with
/// `--dart-define=CATALOG_URL=...` for local testing.
const String kCatalogUrl = String.fromEnvironment(
  'CATALOG_URL',
  defaultValue: 'https://llg94th.github.io/game-lab/catalog.json',
);

class CatalogGame {
  const CatalogGame({
    required this.id,
    required this.title,
    required this.pitch,
    required this.pack,
    required this.packBytes,
    required this.packSha256,
    required this.version,
    required this.entry,
    this.preview,
    this.video,
  });

  final String id;
  final String title;
  final String pitch;
  final String? preview;
  final String? video;
  final String pack;
  final int packBytes;
  final String packSha256;
  final String version;

  /// Path of the start page inside the pack, e.g. `01-sand-funnel/index.html`.
  final String entry;

  static final RegExp _safeId = RegExp(r'^[A-Za-z0-9][A-Za-z0-9._-]*$');

  /// Parses one catalog entry. Relative URLs are resolved against [base].
  /// Returns null for malformed entries so one bad game never breaks the list.
  static CatalogGame? tryParse(Object? json, {Uri? base}) {
    if (json is! Map) return null;
    final id = json['id'];
    final pack = json['pack'];
    final sha = json['packSha256'];
    final version = json['version'];
    if (id is! String || !_safeId.hasMatch(id) || id.contains('..')) return null;
    if (pack is! String || sha is! String || version is! String) return null;
    if (!_safeId.hasMatch(version)) return null;
    String? url(Object? v) {
      if (v is! String || v.isEmpty) return null;
      return base == null ? v : base.resolve(v).toString();
    }

    final entry = json['entry'];
    return CatalogGame(
      id: id,
      title: (json['title'] as String?)?.trim().isNotEmpty == true ? (json['title'] as String).trim() : id,
      pitch: (json['pitch'] as String?) ?? '',
      preview: url(json['preview']),
      video: url(json['video']),
      pack: url(pack)!,
      packBytes: (json['packBytes'] as num?)?.toInt() ?? 0,
      packSha256: sha.toLowerCase(),
      version: version,
      entry: entry is String && entry.isNotEmpty && !entry.contains('..') ? entry : '$id/index.html',
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'title': title,
        'pitch': pitch,
        'preview': preview,
        'video': video,
        'pack': pack,
        'packBytes': packBytes,
        'packSha256': packSha256,
        'version': version,
        'entry': entry,
      };
}

class Catalog {
  const Catalog({required this.version, required this.updated, required this.games});

  final int version;
  final DateTime? updated;
  final List<CatalogGame> games;

  static Catalog parse(String body, {Uri? base}) {
    final json = jsonDecode(body);
    if (json is! Map || json['games'] is! List) {
      throw const FormatException('catalog.json: missing "games" list');
    }
    final seen = <String>{};
    final games = <CatalogGame>[];
    for (final g in json['games'] as List) {
      final game = CatalogGame.tryParse(g, base: base);
      if (game != null && seen.add(game.id)) games.add(game);
    }
    return Catalog(
      version: (json['version'] as num?)?.toInt() ?? 1,
      updated: DateTime.tryParse('${json['updated']}'),
      games: games,
    );
  }
}

String formatBytes(int bytes) {
  if (bytes <= 0) return '';
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(0)} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}
