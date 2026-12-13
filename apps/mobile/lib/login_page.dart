import 'package:flutter/material.dart';

import 'app.dart';
import 'auth.dart';
import 'theme.dart';
import 'widgets.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  bool busy = false;
  String? error;

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final auth = controller.auth;
    return Scaffold(
      body: ColoredBox(
        color: BilloColors.cream,
        child: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Spacer(),
                Text(
                  'Billo',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.displaySmall?.copyWith(
                        color: BilloColors.spineDark,
                        fontWeight: FontWeight.w800,
                      ),
                ),
                const SizedBox(height: 8),
                Text(
                  l10n.signInSubtitle,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 24),
                if (!auth.configured) ...[
                  DemoBanner(text: l10n.authNotConfigured),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: () => controller.continueAsDemo(),
                    child: Text(l10n.continueDemo),
                  ),
                ] else ...[
                  FilledButton(
                    onPressed: busy
                        ? null
                        : () async {
                            setState(() {
                              busy = true;
                              error = null;
                            });
                            try {
                              await auth.signInWithGoogle();
                              await controller.onSignedIn();
                            } on AuthException catch (e) {
                              setState(() => error = e.message);
                            } catch (_) {
                              setState(() => error = l10n.signInFailed);
                            } finally {
                              if (mounted) setState(() => busy = false);
                            }
                          },
                    child: Text(l10n.signInWithGoogle),
                  ),
                  if (error != null) ...[
                    const SizedBox(height: 12),
                    Text(error!, style: const TextStyle(color: Colors.red)),
                  ],
                ],
                const Spacer(),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
