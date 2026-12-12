import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'webview.dart';

/// Streams a game's trailer (mp4 on GitHub Pages) in a WebView `<video>` element.
class VideoScreen extends StatefulWidget {
  const VideoScreen({super.key, required this.title, required this.url});

  final String title;
  final String url;

  @override
  State<VideoScreen> createState() => _VideoScreenState();
}

class _VideoScreenState extends State<VideoScreen> {
  late final WebViewController _controller;

  @override
  void initState() {
    super.initState();
    final src = const HtmlEscape(HtmlEscapeMode.attribute).convert(widget.url);
    _controller = createGameWebViewController()
      ..setNavigationDelegate(NavigationDelegate(onNavigationRequest: (r) =>
          r.url.startsWith('about:') || r.url.startsWith('data:') ? NavigationDecision.navigate : NavigationDecision.prevent))
      ..loadHtmlString('''<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#05040c;display:flex;align-items:center;justify-content:center}
video{max-width:100vw;max-height:100vh}p{color:#888;font:15px system-ui;text-align:center;padding:24px}</style></head>
<body><video src="$src" autoplay loop playsinline controls onerror="document.body.innerHTML='<p>Video unavailable offline.</p>'"></video></body></html>''');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF05040C),
      appBar: AppBar(title: Text(widget.title), backgroundColor: const Color(0xFF05040C)),
      body: WebViewWidget(controller: _controller),
    );
  }
}
