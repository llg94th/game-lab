import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import 'catalog.dart';
import 'library.dart';
import 'play_screen.dart';
import 'theme.dart';
import 'video_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.library});

  final GameLibrary library;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  GameLibrary get lib => widget.library;

  void _snack(String msg) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _download(GameItem item) async {
    final err = await lib.download(item.meta);
    if (err != null && mounted) _snack(err);
  }

  void _play(GameItem item) {
    final g = item.installed;
    if (g == null) return;
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => PlayScreen(game: g)));
  }

  void _preview(GameItem item) {
    final v = item.meta.video;
    if (v == null) {
      if (item.installed != null) _play(item);
      return;
    }
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => VideoScreen(title: item.meta.title, url: v)));
  }

  Future<void> _delete(GameItem item) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete ${item.meta.title}?'),
        content: const Text('The game is removed from this device. You can download it again any time.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Delete')),
        ],
      ),
    );
    if (ok == true) await lib.delete(item.meta.id);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: ListenableBuilder(
        listenable: lib,
        builder: (context, _) {
          final items = lib.items;
          return RefreshIndicator(
            color: Brand.yellow,
            backgroundColor: Brand.card,
            onRefresh: lib.refresh,
            child: CustomScrollView(
              physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
              slivers: [
                SliverAppBar(
                  pinned: true,
                  expandedHeight: 112,
                  backgroundColor: Brand.bg,
                  surfaceTintColor: Colors.transparent,
                  flexibleSpace: const FlexibleSpaceBar(
                    titlePadding: EdgeInsetsDirectional.only(start: 16, bottom: 12),
                    title: Text.rich(TextSpan(children: [
                      TextSpan(text: 'Game Lab', style: TextStyle(fontWeight: FontWeight.w800, color: Brand.yellow)),
                      TextSpan(text: '  original game prototypes', style: TextStyle(fontSize: 11, color: Colors.white60, fontWeight: FontWeight.w400)),
                    ])),
                  ),
                ),
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                    child: TextField(
                      onChanged: lib.setQuery,
                      textInputAction: TextInputAction.search,
                      decoration: InputDecoration(
                        hintText: 'Search games',
                        prefixIcon: const Icon(Icons.search, size: 20),
                        isDense: true,
                        filled: true,
                        fillColor: Brand.card,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                      ),
                    ),
                  ),
                ),
                if (lib.offline && !lib.isEmpty)
                  const SliverToBoxAdapter(
                    child: Padding(
                      padding: EdgeInsets.fromLTRB(16, 0, 16, 8),
                      child: Row(children: [
                        Icon(Icons.cloud_off, size: 16, color: Colors.white54),
                        SizedBox(width: 8),
                        Expanded(child: Text('Offline. Downloaded games still play.', style: TextStyle(color: Colors.white54, fontSize: 13))),
                      ]),
                    ),
                  ),
                if (items.isEmpty)
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: Center(
                      child: lib.loading
                          ? const CircularProgressIndicator(color: Brand.yellow)
                          : Padding(
                              padding: const EdgeInsets.all(32),
                              child: Text(lib.error ?? (lib.query.isEmpty ? 'No games yet.' : 'No games match "${lib.query}".'),
                                  textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
                            ),
                    ),
                  )
                else
                  SliverPadding(
                    padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
                    sliver: SliverGrid.builder(
                      gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                        maxCrossAxisExtent: 240,
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        childAspectRatio: 0.52,
                      ),
                      itemCount: items.length,
                      itemBuilder: (context, i) {
                        final item = items[i];
                        return RepaintBoundary(
                          child: GameCard(
                            key: ValueKey(item.meta.id),
                            item: item,
                            onPreview: () => _preview(item),
                            onDownload: () => _download(item),
                            onPlay: () => _play(item),
                            onDelete: () => _delete(item),
                          ),
                        );
                      },
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class GameCard extends StatelessWidget {
  const GameCard({super.key, required this.item, required this.onPreview, required this.onDownload, required this.onPlay, required this.onDelete});

  final GameItem item;
  final VoidCallback onPreview, onDownload, onPlay, onDelete;

  @override
  Widget build(BuildContext context) {
    final g = item.meta;
    final dpr = MediaQuery.devicePixelRatioOf(context);
    return Material(
      color: Brand.card,
      borderRadius: BorderRadius.circular(14),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: InkWell(
              onTap: onPreview,
              child: Stack(fit: StackFit.expand, children: [
                if (g.preview != null)
                  CachedNetworkImage(
                    imageUrl: g.preview!,
                    fit: BoxFit.cover,
                    // Decode at display size; GIFs are 240px wide so this caps memory per card.
                    memCacheWidth: (240 * dpr).clamp(240, 480).round(),
                    fadeInDuration: const Duration(milliseconds: 150),
                    placeholder: (_, __) => const ColoredBox(color: Brand.bg),
                    errorWidget: (_, __, ___) => const _PreviewFallback(),
                  )
                else
                  const _PreviewFallback(),
                if (g.video != null)
                  const Positioned(
                    right: 6,
                    bottom: 6,
                    child: Icon(Icons.play_circle_outline, color: Colors.white70, size: 22),
                  ),
              ]),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 8, 10, 0),
            child: Text(g.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 2, 10, 0),
            child: Text(g.pitch, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white60, fontSize: 12, height: 1.25)),
          ),
          Padding(padding: const EdgeInsets.all(8), child: _actions()),
        ],
      ),
    );
  }

  Widget _actions() {
    final size = formatBytes(item.meta.packBytes);
    switch (item.status) {
      case GameStatus.notInstalled:
        return _Btn(label: size.isEmpty ? 'Download' : 'Download · $size', icon: Icons.download, onTap: onDownload, primary: false);
      case GameStatus.downloading:
        final p = item.progress ?? 0;
        return SizedBox(
          height: 36,
          child: Stack(alignment: Alignment.center, children: [
            Positioned.fill(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: LinearProgressIndicator(value: p, backgroundColor: Brand.bg, color: Brand.purple.withValues(alpha: 0.6)),
              ),
            ),
            Text('${(p * 100).round()}%', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
          ]),
        );
      case GameStatus.installed:
        return Row(children: [
          Expanded(child: _Btn(label: 'Play', icon: Icons.play_arrow_rounded, onTap: onPlay, primary: true)),
          _IconBtn(icon: Icons.delete_outline, tooltip: 'Delete', onTap: onDelete),
        ]);
      case GameStatus.updateAvailable:
        return Row(children: [
          Expanded(child: _Btn(label: 'Update', icon: Icons.system_update_alt, onTap: onDownload, primary: false, color: Brand.green)),
          _IconBtn(icon: Icons.play_arrow_rounded, tooltip: 'Play', onTap: onPlay),
          _IconBtn(icon: Icons.delete_outline, tooltip: 'Delete', onTap: onDelete),
        ]);
    }
  }
}

class _Btn extends StatelessWidget {
  const _Btn({required this.label, required this.icon, required this.onTap, required this.primary, this.color});

  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool primary;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? Brand.yellow;
    return SizedBox(
      height: 36,
      child: primary
          ? FilledButton.icon(
              onPressed: onTap,
              style: FilledButton.styleFrom(backgroundColor: c, foregroundColor: Brand.bg, padding: const EdgeInsets.symmetric(horizontal: 8), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
              icon: Icon(icon, size: 20),
              label: Text(label, maxLines: 1, overflow: TextOverflow.fade, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w800)),
            )
          : OutlinedButton.icon(
              onPressed: onTap,
              style: OutlinedButton.styleFrom(foregroundColor: c, side: BorderSide(color: c.withValues(alpha: 0.6)), padding: const EdgeInsets.symmetric(horizontal: 6), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
              icon: Icon(icon, size: 18),
              label: Text(label, maxLines: 1, overflow: TextOverflow.fade, softWrap: false, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
            ),
    );
  }
}

class _IconBtn extends StatelessWidget {
  const _IconBtn({required this.icon, required this.tooltip, required this.onTap});

  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: tooltip,
        visualDensity: VisualDensity.compact,
        constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
        padding: EdgeInsets.zero,
        color: Colors.white70,
        icon: Icon(icon, size: 20),
        onPressed: onTap,
      );
}

class _PreviewFallback extends StatelessWidget {
  const _PreviewFallback();

  @override
  Widget build(BuildContext context) => const ColoredBox(
        color: Brand.bg,
        child: Center(child: Icon(Icons.videogame_asset_outlined, color: Brand.purple, size: 40)),
      );
}
