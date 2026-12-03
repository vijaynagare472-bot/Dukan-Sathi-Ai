import 'package:flutter/material.dart';

class AppTheme {
  static ThemeData light() {
    final base = ThemeData(
      useMaterial3: true,
      colorSchemeSeed: const Color(0xFF2563EB),
      brightness: Brightness.light,
    );
    return base.copyWith(cardTheme: _card(base.colorScheme));
  }

  static ThemeData dark() {
    final base = ThemeData(
      useMaterial3: true,
      colorSchemeSeed: const Color(0xFF60A5FA),
      brightness: Brightness.dark,
    );
    return base.copyWith(cardTheme: _card(base.colorScheme));
  }

  static CardThemeData _card(ColorScheme scheme) => CardThemeData(
        elevation: 0,
        color: scheme.surfaceContainerLow,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      );
}
