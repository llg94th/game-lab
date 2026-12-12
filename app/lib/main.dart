import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import 'src/home_screen.dart';
import 'src/library.dart';
import 'src/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    systemNavigationBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
  ));
  // Keep decoded GIF frames around so scrolling back up does not re-decode.
  PaintingBinding.instance.imageCache.maximumSizeBytes = 160 << 20;

  final dataDir = await getApplicationDocumentsDirectory();
  final library = GameLibrary(dataDir: dataDir);
  runApp(GameLabApp(library: library));
  library.init();
}

class GameLabApp extends StatelessWidget {
  const GameLabApp({super.key, required this.library});

  final GameLibrary library;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Game Lab',
      debugShowCheckedModeBanner: false,
      theme: Brand.theme(),
      home: HomeScreen(library: library),
    );
  }
}
