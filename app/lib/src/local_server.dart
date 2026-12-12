import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

/// Injected at the top of every HTML page served to the WebView:
/// - fit the 9:16 game canvas inside the viewport on any screen ratio (no stretching),
/// - disable text selection / long-press callouts,
/// - track AudioContexts so the app can pause sound when it goes to background.
const String kInjectedHead = '''
<style id="gamelab-fit">
html,body{background:#05040c;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
canvas{width:min(100vw,calc(100vh * 9 / 16))!important;height:min(100vh,calc(100vw * 16 / 9))!important;max-width:none!important;max-height:none!important}
</style>
<script>(function(){var A=window.AudioContext||window.webkitAudioContext;if(!A)return;var all=[];
function P(o){var c=o===undefined?new A():new A(o);all.push(c);return c}P.prototype=A.prototype;
window.AudioContext=P;window.webkitAudioContext=P;
window.__gamelabPause=function(){all.forEach(function(c){if(c.state==='running')c.suspend()})};
window.__gamelabResume=function(){all.forEach(function(c){if(c.state==='suspended')c.resume()})};})();</script>
''';

const Map<String, String> _mime = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

String mimeFor(String path) => _mime[p.extension(path).toLowerCase()] ?? 'application/octet-stream';

/// Static file server bound to 127.0.0.1 on a random port, serving one unpacked game pack.
/// Using real http:// (not file://) makes ES modules, fetch and audio behave the same
/// in WKWebView and Android WebView.
class LocalGameServer {
  LocalGameServer._(this._server, this._root);

  final HttpServer _server;
  final String _root;

  int get port => _server.port;
  Uri uriFor(String relPath) => Uri.parse('http://127.0.0.1:$port/${relPath.split('/').map(Uri.encodeComponent).join('/')}');

  static Future<LocalGameServer> start(Directory root) async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0, shared: false);
    final s = LocalGameServer._(server, p.normalize(root.absolute.path));
    server.listen(s._handle, onError: (_) {});
    return s;
  }

  Future<void> _handle(HttpRequest req) async {
    final res = req.response;
    try {
      if (req.method != 'GET' && req.method != 'HEAD') {
        res.statusCode = HttpStatus.methodNotAllowed;
        return;
      }
      var segs = req.uri.pathSegments.where((s) => s.isNotEmpty).toList();
      if (segs.any((s) => s == '..' || s == '.' || s.contains('\\'))) {
        res.statusCode = HttpStatus.forbidden;
        return;
      }
      var path = p.normalize(p.joinAll([_root, ...segs]));
      if (!p.isWithin(_root, path) && path != _root) {
        res.statusCode = HttpStatus.forbidden;
        return;
      }
      if (await Directory(path).exists()) {
        if (!req.uri.path.endsWith('/')) {
          res.statusCode = HttpStatus.movedPermanently;
          res.headers.set(HttpHeaders.locationHeader, '${req.uri.path}/');
          return;
        }
        path = p.join(path, 'index.html');
      }
      final file = File(path);
      if (!await file.exists()) {
        res.statusCode = HttpStatus.notFound;
        return;
      }
      final type = mimeFor(path);
      res.headers.set(HttpHeaders.contentTypeHeader, type);
      res.headers.set(HttpHeaders.cacheControlHeader, 'no-store');
      if (type.startsWith('text/html')) {
        final html = injectHead(await file.readAsString());
        final bytes = utf8.encode(html);
        res.contentLength = bytes.length;
        if (req.method == 'GET') res.add(bytes);
      } else {
        res.contentLength = await file.length();
        if (req.method == 'GET') await res.addStream(file.openRead());
      }
    } catch (_) {
      try {
        res.statusCode = HttpStatus.internalServerError;
      } catch (_) {}
    } finally {
      await res.close().catchError((_) => null);
    }
  }

  Future<void> close() => _server.close(force: true);
}

/// Inserts [kInjectedHead] right after `<head>` (or at the start if there is none).
String injectHead(String html) {
  final m = RegExp(r'<head[^>]*>', caseSensitive: false).firstMatch(html);
  if (m == null) return kInjectedHead + html;
  return html.replaceRange(m.end, m.end, kInjectedHead);
}

