import 'package:bakabase_mobile/playback/external_players.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('iOS player schemes (ported from playerSchemes.ts)', () {
    const url = 'http://192.168.1.5:34567/file/raw?fullname=%2Fa%2Fb.mkv';

    test('VLC uses the x-callback stream API', () {
      expect(
        ExternalPlayer.iosSchemeUrl('vlc', url),
        'vlc-x-callback://x-callback-url/stream?url=${Uri.encodeComponent(url)}',
      );
    });

    test('Infuse uses the x-callback play API', () {
      expect(
        ExternalPlayer.iosSchemeUrl('infuse', url),
        'infuse://x-callback-url/play?url=${Uri.encodeComponent(url)}',
      );
    });

    test('nPlayer rewrites the scheme instead of taking a parameter', () {
      expect(
        ExternalPlayer.iosSchemeUrl('nplayer', url),
        'nplayer-http://192.168.1.5:34567/file/raw?fullname=%2Fa%2Fb.mkv',
      );
      expect(
        ExternalPlayer.iosSchemeUrl('nplayer', 'https://nas/video.mkv'),
        'nplayer-https://nas/video.mkv',
      );
    });

    test('SenPlayer uses its x-callback play API', () {
      expect(
        ExternalPlayer.iosSchemeUrl('senplayer', url),
        'SenPlayer://x-callback-url/play?url=${Uri.encodeComponent(url)}',
      );
    });
  });

  group('Android external player MIME types', () {
    test('uses video/* for video and audio/* for audio', () {
      expect(ExternalPlayer.androidMimeType(isAudio: false), 'video/*');
      expect(ExternalPlayer.androidMimeType(isAudio: true), 'audio/*');
    });
  });
}
