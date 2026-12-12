import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'game_store.dart';
import 'local_server.dart';
import 'webview.dart';

/// Fullscreen portrait player: serves the unpacked pack from 127.0.0.1 and shows it
/// in the platform WebView. Back (Android), the close button, or route pop exits.
class PlayScreen extends StatefulWidget {
  const PlayScreen({super.key, required this.game});

  final InstalledGame game;

  @override
  State<PlayScreen> createState() => _PlayScreenState();
}

class _PlayScreenState extends State<PlayScreen> {
  WebViewController? _controller;
  LocalGameServer? _server;
  AppLifecycleListener? _lifecycle;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _enterGameMode();
    _lifecycle = AppLifecycleListener(
      onHide: () => _js('window.__gamelabPause&&window.__gamelabPause()'),
      onShow: () {
        _enterGameMode();
        _js('window.__gamelabResume&&window.__gamelabResume()');
      },
    );
    _start();
  }

  void _enterGameMode() {
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    SystemChrome.setPreferredOrientations(const [DeviceOrientation.portraitUp]);
    WakelockPlus.enable().catchError((_) {});
  }

  Future<void> _js(String code) async {
    try {
      await _controller?.runJavaScript(code);
    } catch (_) {}
  }

  Future<void> _start() async {
    try {
      final server = await LocalGameServer.start(widget.game.dir);
      if (!mounted) {
        await server.close();
        return;
      }
      _server = server;
      final url = server.uriFor(widget.game.meta.entry);
      final controller = createGameWebViewController()
        ..setNavigationDelegate(NavigationDelegate(
          onNavigationRequest: (req) {
            final u = Uri.tryParse(req.url);
            // Games only ever navigate inside the pack; never leave to the internet.
            final local = u != null && (u.host == '127.0.0.1' || u.scheme == 'about' || u.scheme == 'data' || u.scheme == 'blob');
            return local ? NavigationDecision.navigate : NavigationDecision.prevent;
          },
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
          onWebResourceError: (e) {
            if (e.isForMainFrame == true && mounted) {
              setState(() => _error = 'Could not start the game (${e.description}).');
            }
          },
        ));
      setState(() => _controller = controller);
      await controller.loadRequest(url);
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not start the game: $e');
    }
  }

  @override
  void dispose() {
    _lifecycle?.dispose();
    _server?.close();
    WakelockPlus.disable().catchError((_) {});
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    SystemChrome.setPreferredOrientations(const []);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _controller;
    return Scaffold(
      backgroundColor: const Color(0xFF05040C),
      body: Stack(
        children: [
          // The game letterboxes itself to 9:16 inside whatever size it gets; keep it
          // inside the safe area so notches and rounded corners never cover the canvas.
          if (c != null)
            Positioned.fill(
              child: SafeArea(
                child: WebViewWidget(
                  controller: c,
                  gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
                    Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new),
                  },
                ),
              ),
            ),
          if (_loading && _error == null)
            const Center(child: CircularProgressIndicator(color: Color(0xFFFFD23F))),
          if (_error != null)
            Center(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
              ),
            ),
          SafeArea(
            child: Align(
              alignment: Alignment.topRight,
              child: Padding(
                padding: const EdgeInsets.all(8),
                child: Material(
                  color: Colors.black.withValues(alpha: 0.35),
                  shape: const CircleBorder(),
                  clipBehavior: Clip.antiAlias,
                  child: IconButton(
                    tooltip: 'Close',
                    visualDensity: VisualDensity.compact,
                    iconSize: 20,
                    color: Colors.white.withValues(alpha: 0.8),
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.of(context).maybePop(),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
