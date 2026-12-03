import 'dart:convert';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiException implements Exception {
  final String message;
  final int? statusCode;
  ApiException(this.message, [this.statusCode]);
  @override
  String toString() => message;
}

class ApiClient {
  static String get defaultBaseUrl =>
      kIsWeb ? 'http://localhost:3000' : 'http://10.0.2.2:3000';
  String baseUrl;
  String? _token;

  ApiClient({String? baseUrl}) : baseUrl = baseUrl ?? defaultBaseUrl;

  Future<void> loadToken() async {
    final prefs = await SharedPreferences.getInstance();
    _token = prefs.getString('jwt');
    final saved = prefs.getString('baseUrl');
    if (saved != null) baseUrl = saved;
  }

  Future<void> saveToken(String? token) async {
    final prefs = await SharedPreferences.getInstance();
    _token = token;
    if (token == null) {
      await prefs.remove('jwt');
    } else {
      await prefs.setString('jwt', token);
    }
  }

  Future<void> saveBaseUrl(String url) async {
    final prefs = await SharedPreferences.getInstance();
    baseUrl = url;
    await prefs.setString('baseUrl', url);
  }

  bool get hasToken => _token != null;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (_token != null) 'Authorization': 'Bearer $_token',
      };

  Future<dynamic> get(String path, [Map<String, String>? query]) async {
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: query);
    return _run(() => http.get(uri, headers: _headers));
  }

  Future<dynamic> post(String path, [Map<String, dynamic>? body]) async {
    return _run(
      () => http.post(Uri.parse('$baseUrl$path'), headers: _headers, body: jsonEncode(body ?? {})),
    );
  }

  Future<dynamic> patch(String path, [Map<String, dynamic>? body]) async {
    return _run(
      () => http.patch(Uri.parse('$baseUrl$path'), headers: _headers, body: jsonEncode(body ?? {})),
    );
  }

  Future<dynamic> _run(Future<http.Response> Function() fn) async {
    http.Response res;
    try {
      res = await fn().timeout(const Duration(seconds: 20));
    } catch (_) {
      throw ApiException('नेटवर्क नहीं मिला - कृपया इंटरनेट कनेक्शन जांचें');
    }
    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (res.body.isEmpty) return null;
      return jsonDecode(res.body);
    }
    String message = 'Error ${res.statusCode}';
    try {
      final body = jsonDecode(res.body);
      message = body['message'] is List ? (body['message'] as List).first : (body['message'] ?? message);
    } catch (_) {}
    throw ApiException(message.toString(), res.statusCode);
  }
}
