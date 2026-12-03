import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/api_client.dart';
import '../core/strings.dart';

class AppState extends ChangeNotifier {
  final ApiClient api = ApiClient();
  bool ready = false;
  bool darkMode = false;
  String lang = 'hi';

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    await api.loadToken();
    darkMode = prefs.getBool('darkMode') ?? false;
    lang = prefs.getString('lang') ?? 'hi';
    ready = true;
    notifyListeners();
  }

  bool get loggedIn => api.hasToken;
  String t(String key) => S.of(lang, key);

  void setDarkMode(bool value) async {
    darkMode = value;
    (await SharedPreferences.getInstance()).setBool('darkMode', value);
    notifyListeners();
  }

  void setLang(String value) async {
    lang = value;
    (await SharedPreferences.getInstance()).setString('lang', value);
    notifyListeners();
  }

  Future<void> login(String identifier, String password) async {
    final res = await api.post('/auth/login', {'identifier': identifier, 'password': password});
    await api.saveToken(res['accessToken'] as String);
    notifyListeners();
  }

  Future<void> logout() async {
    await api.saveToken(null);
    notifyListeners();
  }
}
