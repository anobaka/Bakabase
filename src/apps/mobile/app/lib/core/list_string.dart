/// The server's StandardValue ListString wire format: items joined by `,`,
/// with `\` escaping both the separator and itself. Mirrors
/// `StandardValueExtensions.SerializeAsStandardValue` on the C# side — the
/// search filter DSL takes its `dbValue` in exactly this encoding.
String serializeListString(List<String> items) {
  return items
      .map((item) => item.replaceAll(r'\', r'\\').replaceAll(',', r'\,'))
      .join(',');
}

/// Inverse of [serializeListString]. Unescapes `\,` and `\\` back into items.
List<String> deserializeListString(String raw) {
  if (raw.isEmpty) return const [];
  final out = <String>[];
  final buf = StringBuffer();
  var escaped = false;
  for (var i = 0; i < raw.length; i++) {
    final ch = raw[i];
    if (escaped) {
      buf.write(ch);
      escaped = false;
    } else if (ch == r'\') {
      escaped = true;
    } else if (ch == ',') {
      out.add(buf.toString());
      buf.clear();
    } else {
      buf.write(ch);
    }
  }
  if (escaped) buf.write(r'\');
  out.add(buf.toString());
  return out.where((s) => s.isNotEmpty).toList();
}
