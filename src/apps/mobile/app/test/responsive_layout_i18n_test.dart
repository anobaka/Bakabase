import 'package:bakabase_mobile/core/active_node.dart';
import 'package:bakabase_mobile/core/device_name.dart';
import 'package:bakabase_mobile/design/baka_tokens.dart';
import 'package:bakabase_mobile/design/baka_widgets.dart';
import 'package:bakabase_mobile/features/local/local_library_manager_page.dart';
import 'package:bakabase_mobile/features/local/peer_sharing_page.dart';
import 'package:bakabase_mobile/features/onboarding/onboarding_page.dart';
import 'package:bakabase_mobile/features/shell/main_shell_page.dart';
import 'package:bakabase_mobile/l10n/app_localizations.dart';
import 'package:bakabase_mobile/local/local_library_db.dart';
import 'package:bakabase_mobile/local/local_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('Device name sanitization', () {
    test('treats Android localhost loopback placeholders as non-names', () {
      expect(isPlaceholderDeviceName(null), isTrue);
      expect(isPlaceholderDeviceName(''), isTrue);
      expect(isPlaceholderDeviceName('localhost'), isTrue);
      expect(isPlaceholderDeviceName('LOCALHOST'), isTrue);
      expect(isPlaceholderDeviceName('localhost.localdomain'), isTrue);
      expect(isPlaceholderDeviceName('127.0.0.1'), isTrue);
      expect(isPlaceholderDeviceName('::1'), isTrue);
      expect(isPlaceholderDeviceName('Pixel 9 Pro'), isFalse);
      expect(isPlaceholderDeviceName('我的手机'), isFalse);
    });
  });

  group('Adaptive layout primitives (360dp narrow & 1.25x text)', () {
    Widget wrapNarrow(
      Widget child, {
      Locale locale = const Locale('zh'),
      double textScale = 1.25,
    }) {
      return MaterialApp(
        locale: locale,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        theme: BakaTheme.dark(),
        builder: (context, w) => MediaQuery(
          data: MediaQuery.of(context).copyWith(
            textScaler: TextScaler.linear(textScale),
          ),
          child: w ?? const SizedBox.shrink(),
        ),
        home: Scaffold(
          body: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: child,
            ),
          ),
        ),
      );
    }

    testWidgets('BakaActionGroup stays side-by-side for short labels and stacks for long labels', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        wrapNarrow(
          Column(
            children: [
              BakaActionGroup(
                buttons: [
                  BakaButton(label: '导入文件', onPressed: () {}),
                  BakaButton(
                    label: '添加路径',
                    intent: BakaButtonIntent.secondary,
                    onPressed: () {},
                  ),
                ],
              ),
              const SizedBox(height: 16),
              BakaActionGroup(
                buttons: [
                  BakaButton(
                    label: 'Import local media files and comic archives',
                    onPressed: () {},
                  ),
                  BakaButton(
                    label: 'Configure watched folder PathMark rule',
                    intent: BakaButtonIntent.secondary,
                    onPressed: () {},
                  ),
                ],
              ),
            ],
          ),
          textScale: 1.0,
        ),
      );
      await tester.pumpAndSettle();

      // Short pair sits on the same horizontal row.
      final shortA = tester.getTopLeft(find.text('导入文件'));
      final shortB = tester.getTopLeft(find.text('添加路径'));
      expect((shortA.dy - shortB.dy).abs(), lessThan(4));

      // Long pair automatically stacks vertically instead of truncating.
      final longA = tester.getTopLeft(
        find.text('Import local media files and comic archives'),
      );
      final longB = tester.getTopLeft(
        find.text('Configure watched folder PathMark rule'),
      );
      expect(longB.dy, greaterThan(longA.dy + 30));
      expect(tester.takeException(), isNull);
    });

    testWidgets('BakaSegmentedControl falls back to scroll instead of ellipsis when labels are long', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      String current = 'a';
      await tester.pumpWidget(
        wrapNarrow(
          StatefulBuilder(
            builder: (context, setState) => BakaSegmentedControl<String>(
              value: current,
              onChanged: (v) => setState(() => current = v),
              segments: const [
                ('a', 'Very long first segment option'),
                ('b', 'Very long second segment option'),
                ('c', 'Very long third segment option'),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(SingleChildScrollView), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('BakaRadioOptionList renders full title & subtitle without truncation', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      var selected = LocalPathMarkLayer.children;
      await tester.pumpWidget(
        wrapNarrow(
          StatefulBuilder(
            builder: (context, setState) {
              final l10n = AppLocalizations.of(context)!;
              return BakaRadioOptionList<LocalPathMarkLayer>(
                value: selected,
                onChanged: (v) => setState(() => selected = v),
                options: [
                  BakaRadioOption(
                    value: LocalPathMarkLayer.children,
                    title: l10n.localLayerChildren,
                    subtitle: l10n.localLayerChildrenDesc,
                  ),
                  BakaRadioOption(
                    value: LocalPathMarkLayer.files,
                    title: l10n.localLayerFiles,
                    subtitle: l10n.localLayerFilesDesc,
                  ),
                  BakaRadioOption(
                    value: LocalPathMarkLayer.self,
                    title: l10n.localLayerSelf,
                    subtitle: l10n.localLayerSelfDesc,
                  ),
                ],
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('按子项收录'), findsOneWidget);
      expect(find.text('按媒体文件收录'), findsOneWidget);
      expect(find.text('整目录作为 1 项'), findsOneWidget);

      await tester.tap(find.text('按媒体文件收录'));
      await tester.pumpAndSettle();
      expect(selected, LocalPathMarkLayer.files);
      expect(tester.takeException(), isNull);
    });
  });

  group('Multi-locale narrow-screen (360x780 @ 1.25x) full page audit', () {
    for (final locale in const [Locale('zh'), Locale('en')]) {
      testWidgets(
        'renders key screens cleanly in ${locale.languageCode} with zero overflow',
        (tester) async {
          tester.view.physicalSize = const Size(360, 780);
          tester.view.devicePixelRatio = 1.0;
          addTearDown(tester.view.reset);

          SharedPreferences.setMockInitialValues({});
          final db = await LocalLibraryDatabase.openWithFactory(
            databaseFactoryFfiNoIsolate,
            inMemoryDatabasePath,
          );
          await db.createMediaLibrary('Anime', color: '#BC9BFF');
          await db.addPathMark(
            path: '/storage/emulated/0/Download',
            layer: LocalPathMarkLayer.children,
          );
          addTearDown(() async => db.close());

          Widget appWith(Widget home) {
            return ProviderScope(
              overrides: [
                localDatabaseProvider.overrideWith((ref) async => db),
                activeNodeTargetProvider.overrideWith(
                  (ref) => ActiveNodeTarget.local,
                ),
              ],
              child: MaterialApp(
                locale: locale,
                localizationsDelegates: AppLocalizations.localizationsDelegates,
                supportedLocales: AppLocalizations.supportedLocales,
                theme: BakaTheme.dark(),
                builder: (context, child) => MediaQuery(
                  data: MediaQuery.of(context).copyWith(
                    textScaler: const TextScaler.linear(1.25),
                  ),
                  child: child ?? const SizedBox.shrink(),
                ),
                home: home,
              ),
            );
          }

          // 1. OnboardingPage
          await tester.pumpWidget(
            appWith(
              OnboardingPage(
                onConnect: () {},
                onManageLocal: () {},
                onSkip: () {},
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: 'OnboardingPage overflow');

          // 2. MainShellPage across all 4 tabs
          await tester.pumpWidget(appWith(const MainShellPage()));
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: 'OverviewPage overflow');

          final tabLabels = locale.languageCode == 'zh'
              ? ['资源', '片单', '设备']
              : ['Resources', 'Collections', 'Devices'];
          for (final label in tabLabels) {
            await tester.tap(find.text(label).last);
            await tester.pumpAndSettle();
            expect(tester.takeException(), isNull, reason: 'Tab $label overflow');
          }

          // 3. LocalLibraryManagerPage (exact screen from device screenshot)
          await tester.pumpWidget(appWith(const LocalLibraryManagerPage()));
          await tester.pumpAndSettle();
          expect(
            tester.takeException(),
            isNull,
            reason: 'LocalLibraryManagerPage overflow',
          );

          if (locale.languageCode == 'zh') {
            expect(find.text('导入文件'), findsOneWidget);
            expect(find.text('添加路径标记'), findsOneWidget);
            expect(find.text('按子项收录'), findsOneWidget);
            // Raw wire string & English jargon must not leak into zh UI.
            expect(find.text('children'), findsNothing);
            expect(find.textContaining('PathMark'), findsNothing);
            expect(find.textContaining('CBZ'), findsNothing);
            expect(find.text('localhost'), findsNothing);
          }

          // 4. PeerSharingPage
          await tester.pumpWidget(appWith(const PeerSharingPage()));
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: 'PeerSharingPage overflow');
        },
      );
    }
  });
}
