import 'package:flutter/material.dart';

/// Game Lab brand colors (channels/facebook-gamedemo/brand).
abstract final class Brand {
  static const bg = Color(0xFF05040C);
  static const card = Color(0xFF15122A);
  static const yellow = Color(0xFFFFD23F);
  static const purple = Color(0xFFB48CFF);
  static const green = Color(0xFF7CF29A);

  static ThemeData theme() {
    final scheme = ColorScheme.fromSeed(
      seedColor: purple,
      brightness: Brightness.dark,
      surface: bg,
      primary: yellow,
      onPrimary: bg,
      secondary: green,
    );
    return ThemeData(
      colorScheme: scheme,
      scaffoldBackgroundColor: bg,
      useMaterial3: true,
      dialogTheme: const DialogThemeData(backgroundColor: card),
      snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
      pageTransitionsTheme: const PageTransitionsTheme(builders: {
        TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
      }),
    );
  }
}
