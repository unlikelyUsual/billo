import 'package:flutter/material.dart';

import 'api.dart';
import 'auth.dart';
import 'controller.dart';
import 'gmail_auth.dart';
import 'login_page.dart';
import 'screens.dart';
import 'theme.dart';

class BilloScope extends InheritedNotifier<BilloController> {
  const BilloScope({
    super.key,
    required BilloController controller,
    required super.child,
  }) : super(notifier: controller);

  static BilloController of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<BilloScope>();
    assert(scope != null, 'BilloScope missing');
    return scope!.notifier!;
  }
}

class BilloApp extends StatefulWidget {
  const BilloApp({
    super.key,
    required this.api,
    this.gmailAuth = const DisabledGmailAuth(),
    this.auth,
    this.localeCode = 'en',
    this.requireAuth = false,
  });

  final BilloApi api;
  final GmailAuth gmailAuth;
  final BilloAuth? auth;
  final String localeCode;
  final bool requireAuth;

  @override
  State<BilloApp> createState() => _BilloAppState();
}

class _BilloAppState extends State<BilloApp> {
  late final BilloController controller = BilloController(
    widget.api,
    gmailAuth: widget.gmailAuth,
    auth: widget.auth,
    localeCode: widget.localeCode,
    requireAuth: widget.requireAuth,
  );

  @override
  void initState() {
    super.initState();
    if (!controller.needsLogin) {
      controller.refresh();
    } else {
      controller.loading = false;
    }
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return BilloScope(
      controller: controller,
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        title: 'Billo',
        theme: buildBilloTheme(),
        home: ListenableBuilder(
          listenable: controller,
          builder: (context, _) {
            if (controller.needsLogin) return const LoginPage();
            return const RootShell();
          },
        ),
      ),
    );
  }
}

class RootShell extends StatefulWidget {
  const RootShell({super.key});

  @override
  State<RootShell> createState() => _RootShellState();
}

class _RootShellState extends State<RootShell> {
  int index = 0;

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final pages = const [HomePage(), CardsPage(), InsightsPage()];
    return Scaffold(
      body: Column(
        children: [
          Expanded(child: pages[index]),
          NavigationBar(
            selectedIndex: index,
            onDestinationSelected: (value) => setState(() => index = value),
            destinations: [
              NavigationDestination(
                icon: const Icon(Icons.folder_open),
                label: l10n.home,
              ),
              NavigationDestination(
                icon: const Icon(Icons.style_outlined),
                label: l10n.cards,
              ),
              NavigationDestination(
                icon: const Icon(Icons.insights_outlined),
                label: l10n.insights,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class FolderHeader extends StatelessWidget {
  const FolderHeader({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: BilloColors.spine,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 12, 12, 18),
          child: child,
        ),
      ),
    );
  }
}

class LocaleSwitch extends StatelessWidget {
  const LocaleSwitch({super.key});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        _chip(context, 'en', 'EN', const Key('locale-en')),
        _chip(context, 'th', 'TH', const Key('locale-th')),
      ],
    );
  }

  Widget _chip(BuildContext context, String code, String label, Key key) {
    final controller = BilloScope.of(context);
    final selected = controller.localeCode == code;
    return Padding(
      padding: const EdgeInsets.only(left: 6),
      child: TextButton(
        key: key,
        style: TextButton.styleFrom(
          foregroundColor: selected ? BilloColors.spineDark : BilloColors.cream,
          backgroundColor: selected ? BilloColors.cream : BilloColors.spineDark,
          minimumSize: const Size(44, 36),
        ),
        onPressed: () => controller.setLocale(code),
        child: Text(label),
      ),
    );
  }
}
