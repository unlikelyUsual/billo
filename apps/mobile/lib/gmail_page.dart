import 'package:flutter/material.dart';

import 'app.dart';
import 'gmail_auth.dart';
import 'theme.dart';
import 'widgets.dart';

class GmailPage extends StatefulWidget {
  const GmailPage({super.key, required this.auth});

  final GmailAuth auth;

  @override
  State<GmailPage> createState() => _GmailPageState();
}

class _GmailPageState extends State<GmailPage> {
  static const issuers = [
    'kbank',
    'scb',
    'bbl',
    'krungsri',
    'ktc',
    'ttb',
    'uob',
    'citi',
  ];
  final passwords = <String, TextEditingController>{
    for (final issuer in issuers) issuer: TextEditingController(),
  };

  @override
  void dispose() {
    for (final controller in passwords.values) {
      controller.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final gmail = controller.gmail;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.connectGmail)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DemoBanner(text: l10n.demoBanner, compact: true),
          const SizedBox(height: 8),
          Text(l10n.gmailBody),
          const SizedBox(height: 12),
          if (!gmail.configured) Text(l10n.gmailNotConfigured),
          if (gmail.connected)
            Text('${l10n.connectedAs} ${gmail.email ?? ''}')
          else
            Text(l10n.gmailDisconnected),
          const SizedBox(height: 12),
          if (!gmail.connected)
            FilledButton(
              onPressed: controller.busy
                  ? null
                  : () => controller.connectGmail(widget.auth),
              child: Text(l10n.connectGmail),
            )
          else ...[
            FilledButton(
              onPressed: controller.busy ? null : controller.syncGmail,
              child: Text(l10n.syncNow),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: controller.busy ? null : controller.disconnectGmail,
              child: Text(l10n.disconnectGmail),
            ),
          ],
          const SizedBox(height: 20),
          Text(
            l10n.pdfPasswordTitle,
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
          Text(l10n.pdfPasswordHelp),
          for (final issuer in issuers) ...[
            const SizedBox(height: 8),
            TextField(
              controller: passwords[issuer],
              obscureText: true,
              decoration: InputDecoration(
                labelText: issuer,
                helperText: gmail.passwordIssuers.contains(issuer)
                    ? l10n.passwordSaved
                    : null,
              ),
            ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: controller.busy
                    ? null
                    : () => controller.saveIssuerPassword(
                        issuer,
                        passwords[issuer]?.text.trim() ?? '',
                      ),
                child: Text(l10n.save),
              ),
            ),
          ],
          if (gmail.alerts.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              l10n.statementMissing,
              style: const TextStyle(
                fontWeight: FontWeight.w800,
                color: BilloColors.stamp,
              ),
            ),
            for (final alert in gmail.alerts)
              Text('${alert.issuer} · ${alert.last4} · ${alert.cycle}'),
          ],
          if (controller.errorMessage != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                controller.errorMessage!,
                style: const TextStyle(color: BilloColors.stamp),
              ),
            ),
        ],
      ),
    );
  }
}
