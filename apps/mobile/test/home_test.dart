import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:billo/app.dart';
import 'package:billo/widgets.dart';

import 'scripted_api.dart';

void main() {
  testWidgets('home shows the demo banner, balance, and selection', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(BilloApp(api: ScriptedApi()));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('demo-banner')), findsOneWidget);
    expect(find.text('DEMO · No real money moves'), findsOneWidget);
    expect(find.text('฿97,523.50'), findsOneWidget);
    expect(find.text('Mark as paid'), findsNothing);
    expect(find.byType(BilloMark), findsWidgets);

    await tester.tap(find.byKey(const Key('locale-th')));
    await tester.pump();
    expect(find.text('เดโม · ไม่มีการเคลื่อนเงินจริง'), findsWidgets);
  });

  testWidgets('unavailable PDF panel does not show an amount', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: PdfResultPanel(
          title: 'Extraction unavailable',
          message: 'This PDF has no verified layout.',
          note: 'Amounts were not guessed.',
        ),
      ),
    );
    expect(find.byKey(const Key('pdf-unavailable')), findsOneWidget);
    expect(find.text('Amounts were not guessed.'), findsOneWidget);
    expect(find.textContaining('฿'), findsNothing);
  });
}
