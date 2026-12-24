import 'dart:io';

/// Returns true when a hostname/device name is a meaningless OS loopback
/// placeholder (notably Android's `Platform.localHostname == 'localhost'`).
bool isPlaceholderDeviceName(String? raw) {
  final normalized = raw?.trim().toLowerCase() ?? '';
  return normalized.isEmpty ||
      normalized == 'localhost' ||
      normalized == 'localhost.localdomain' ||
      normalized == '127.0.0.1' ||
      normalized == '::1' ||
      normalized == 'unknown';
}

/// Resolves a user-friendly default device name, avoiding Android's raw
/// `localhost` hostname by falling back to a localized label.
String resolveFriendlyDefaultDeviceName({required String fallback}) {
  try {
    final host = Platform.localHostname.trim();
    if (!isPlaceholderDeviceName(host)) {
      return host;
    }
  } on Object {
    // Fall through to localized fallback.
  }
  return fallback;
}
