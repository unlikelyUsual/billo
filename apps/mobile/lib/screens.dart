import 'package:flutter/material.dart';

import 'app.dart';
import 'controller.dart';
import 'format.dart';
import 'gmail_page.dart';
import 'models.dart';
import 'theme.dart';
import 'widgets.dart';

class HomePage extends StatelessWidget {
  const HomePage({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final home = controller.home;
    return Column(
      children: [
        FolderHeader(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const BilloMark(),
                  const SizedBox(width: 10),
                  const Text(
                    'Billo',
                    style: TextStyle(
                      color: BilloColors.cream,
                      fontSize: 28,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const Spacer(),
                  const LocaleSwitch(),
                  IconButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const AboutPage(),
                      ),
                    ),
                    icon: const Icon(
                      Icons.info_outline,
                      color: BilloColors.cream,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                l10n.household,
                style: const TextStyle(color: BilloColors.cream),
              ),
              if (home != null) ...[
                const SizedBox(height: 14),
                Text(
                  l10n.openBalance,
                  style: const TextStyle(
                    color: BilloColors.cream,
                    letterSpacing: 0.6,
                  ),
                ),
                MoneyText(
                  home.totals.openFullDueSatang,
                  key: const Key('open-balance'),
                  style: const TextStyle(
                    color: BilloColors.cream,
                    fontSize: 36,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  '${l10n.minimum} ${formatSatang(home.totals.openMinDueSatang)} · ${l10n.dueSoon} ${formatSatang(home.totals.dueSoonFullDueSatang)}',
                  style: const TextStyle(color: BilloColors.cream),
                ),
              ],
            ],
          ),
        ),
        Expanded(child: _body(context, controller)),
      ],
    );
  }

  Widget _body(BuildContext context, BilloController controller) {
    final l10n = controller.t;
    if (controller.loading && controller.home == null) {
      return Center(child: Text(l10n.loading));
    }
    if (controller.home == null) {
      return _Message(
        text: controller.errorMessage ?? l10n.apiDown,
        action: l10n.tryAgain,
        onPressed: controller.refresh,
      );
    }
    final home = controller.home!;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        DemoBanner(text: l10n.demoBanner),
        const SizedBox(height: 12),
        Wrap(
          spacing: 4,
          children: [
            TextButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const ImportPage()),
              ),
              child: Text(l10n.import),
            ),
          ],
        ),
        if (home.bills.isEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 24),
            child: Text(l10n.emptyBills),
          )
        else
          for (final bill in home.bills) _BillSlip(bill: bill),
        if (controller.errorMessage != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              controller.errorMessage!,
              style: const TextStyle(color: BilloColors.stamp),
            ),
          ),
      ],
    );
  }
}

class _BillSlip extends StatelessWidget {
  const _BillSlip({required this.bill});

  final StatementModel bill;

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final today = controller.home?.demo.today ?? bill.dueDate;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: BilloColors.slip,
        child: InkWell(
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => StatementPage(statement: bill),
            ),
          ),
          child: Container(
            decoration: BoxDecoration(
              border: Border.all(color: BilloColors.line),
            ),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    width: 6,
                    color: edgeFor(bill.dueBucket, bill.status),
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            bill.issuerName(controller.localeCode),
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          Text(
                            '${bill.network} · ${l10n.ending} ${bill.last4}',
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${formatCivilDate(bill.dueDate, locale: controller.localeCode)} · ${l10n.dueLabel(daysFromToday(bill.dueDate, today))}',
                          ),
                          const SizedBox(height: 6),
                          Wrap(
                            spacing: 6,
                            children: [
                              StatusPill(
                                label: l10n.reviewLabel(bill.reviewState),
                                color: BilloColors.inkSoft,
                              ),
                              StatusPill(
                                label: l10n.statusLabel(bill.status),
                                color: edgeFor(bill.dueBucket, bill.status),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.only(right: 4),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        MoneyText(
                          bill.remainingSatang,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class CardsPage extends StatelessWidget {
  const CardsPage({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    return Column(
      children: [
        FolderHeader(
          child: Row(
            children: [
              const BilloMark(size: 22),
              const SizedBox(width: 8),
              Text(
                l10n.yourCards,
                style: const TextStyle(
                  color: BilloColors.cream,
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: controller.cards.isEmpty
              ? Center(
                  child: Text(controller.loading ? l10n.loading : l10n.apiDown),
                )
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    DemoBanner(text: l10n.demoBanner, compact: true),
                    const SizedBox(height: 12),
                    for (final card in controller.cards)
                      Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: BilloColors.slip,
                          border: Border.all(color: BilloColors.line),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    card.issuerName(controller.localeCode),
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  Text('${card.network} · ${card.last4}'),
                                ],
                              ),
                            ),
                            MoneyText(
                              card.openFullDueSatang,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
        ),
      ],
    );
  }
}

class InsightsPage extends StatelessWidget {
  const InsightsPage({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final insights = controller.insights;
    return Column(
      children: [
        FolderHeader(
          child: Row(
            children: [
              const BilloMark(),
              const SizedBox(width: 8),
              Text(
                l10n.insights,
                style: const TextStyle(
                  color: BilloColors.cream,
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: insights == null
              ? Center(
                  child: Text(controller.loading ? l10n.loading : l10n.apiDown),
                )
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    DemoBanner(text: l10n.demoBanner, compact: true),
                    const SizedBox(height: 12),
                    Text(
                      l10n.outstanding,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    MoneyText(
                      insights.outstandingSatang,
                      key: const Key('outstanding'),
                      style: const TextStyle(
                        fontSize: 32,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${l10n.dueThisMonth} ${formatSatang(insights.dueThisMonthSatang)}',
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '${l10n.onTime}: ${insights.onTimeRate == null ? '—' : '${(insights.onTimeRate! * 100).round()}%'}',
                    ),
                    const SizedBox(height: 16),
                    for (final month in insights.months)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(
                          children: [
                            SizedBox(width: 72, child: Text(month.month)),
                            Expanded(
                              child: FractionallySizedBox(
                                alignment: Alignment.centerLeft,
                                widthFactor:
                                    insights.months
                                            .map((item) => item.satang)
                                            .fold<int>(
                                              1,
                                              (max, value) =>
                                                  value > max ? value : max,
                                            ) ==
                                        0
                                    ? 0
                                    : (month.satang /
                                              insights.months
                                                  .map((item) => item.satang)
                                                  .fold<int>(
                                                    1,
                                                    (max, value) => value > max
                                                        ? value
                                                        : max,
                                                  ))
                                          .clamp(0, 1),
                                child: Container(
                                  height: 14,
                                  color: const Color(0xFF1E6B55),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 12),
                    for (final card in insights.perCard)
                      Text(
                        '${card.issuerNameEn} ${card.last4} · ${(card.share * 100).round()}%',
                      ),
                    for (final due in insights.upcoming)
                      Text('${due.last4} · ${due.dueDate} · ${due.status}'),
                  ],
                ),
        ),
      ],
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({
    required this.text,
    required this.action,
    required this.onPressed,
  });

  final String text;
  final String action;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(text, textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton(onPressed: onPressed, child: Text(action)),
          ],
        ),
      ),
    );
  }
}

class StatementPage extends StatelessWidget {
  const StatementPage({super.key, required this.statement});

  final StatementModel statement;

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    final current =
        controller.home?.bills
            .where((bill) => bill.id == statement.id)
            .firstOrNull ??
        statement;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.statement)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DemoBanner(text: l10n.demoBanner, compact: true),
          const SizedBox(height: 16),
          Text(
            current.issuerName(controller.localeCode),
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          Text('${current.network} · ${l10n.ending} ${current.last4}'),
          if (current.source == 'gmail') Text(l10n.fromGmail),
          const SizedBox(height: 12),
          MoneyText(
            current.fullDueSatang,
            style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w700),
          ),
          Text('${l10n.minimum} ${formatSatang(current.minDueSatang)}'),
          const SizedBox(height: 8),
          Text(
            '${l10n.dueDate}: ${formatCivilDate(current.dueDate, locale: controller.localeCode)}',
          ),
          Text(
            '${l10n.statementDate}: ${formatCivilDate(current.statementDate, locale: controller.localeCode)}',
          ),
          const SizedBox(height: 8),
          StatusPill(
            label: l10n.reviewLabel(current.reviewState),
            color: BilloColors.ink,
          ),
          const SizedBox(height: 16),
          if (current.reviewState == 'needs_review')
            FilledButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => ReviewPage(statement: current),
                ),
              ),
              child: Text(l10n.needsReview),
            ),
          if (current.canMarkPaid)
            FilledButton(
              onPressed: controller.busy
                  ? null
                  : () => controller.markPaid(current.id),
              child: Text(l10n.markPaid),
            ),
          if (current.status == 'paid_manual')
            OutlinedButton(
              onPressed: controller.busy
                  ? null
                  : () => controller.undoPaid(current.id),
              child: Text(l10n.undoPaid),
            ),
          for (final payment in current.payments.where(
            (item) => item.state == 'applied' && item.kind == 'detected',
          ))
            ListTile(
              title: Text(l10n.statusLabel('paid_detected')),
              subtitle: Text(payment.gmailMessageId ?? payment.paidOn),
              trailing: TextButton(
                onPressed: controller.busy
                    ? null
                    : () => controller.rejectDetection(payment.id),
                child: Text(l10n.rejectDetection),
              ),
            ),
        ],
      ),
    );
  }
}

class ReviewPage extends StatefulWidget {
  const ReviewPage({super.key, required this.statement});

  final StatementModel statement;

  @override
  State<ReviewPage> createState() => _ReviewPageState();
}

class _ReviewPageState extends State<ReviewPage> {
  late final full = TextEditingController(
    text: formatBahtInput(widget.statement.fullDueSatang),
  );
  late final minimum = TextEditingController(
    text: formatBahtInput(widget.statement.minDueSatang),
  );
  late final due = TextEditingController(text: widget.statement.dueDate);
  String? localError;

  @override
  void dispose() {
    full.dispose();
    minimum.dispose();
    due.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.needsReview)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(l10n.importHelp),
          const SizedBox(height: 12),
          TextField(
            controller: full,
            decoration: InputDecoration(labelText: l10n.fullAmount),
            keyboardType: TextInputType.number,
          ),
          const SizedBox(height: 8),
          TextField(
            controller: minimum,
            decoration: InputDecoration(labelText: l10n.minimum),
            keyboardType: TextInputType.number,
          ),
          const SizedBox(height: 8),
          TextField(
            controller: due,
            decoration: InputDecoration(
              labelText: '${l10n.dueDate} YYYY-MM-DD',
            ),
          ),
          if (localError != null || controller.errorMessage != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                localError ?? controller.errorMessage!,
                style: const TextStyle(color: BilloColors.stamp),
              ),
            ),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: controller.busy
                ? null
                : () async {
                    try {
                      final saved = await controller.saveReview(
                        widget.statement.id,
                        StatementPatch(
                          fullDueSatang: parseBahtToSatang(full.text),
                          minDueSatang: parseBahtToSatang(minimum.text),
                          dueDate: due.text.trim(),
                        ),
                      );
                      if (!context.mounted || saved == null) return;
                      setState(() => localError = null);
                    } on FormatException {
                      setState(() => localError = l10n.fullAmount);
                    }
                  },
            child: Text(l10n.save),
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: controller.busy
                ? null
                : () async {
                    final saved = await controller.confirmStatement(
                      widget.statement.id,
                    );
                    if (!context.mounted || saved == null) return;
                    Navigator.of(context).pop();
                  },
            child: Text(l10n.confirm),
          ),
        ],
      ),
    );
  }
}

class ImportPage extends StatelessWidget {
  const ImportPage({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.import)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DemoBanner(text: l10n.demoBanner, compact: true),
          const SizedBox(height: 12),
          Text(l10n.importHelp),
          const SizedBox(height: 8),
          for (final sample in controller.samples)
            ListTile(
              tileColor: BilloColors.slip,
              title: Text('${sample.issuer} · ${sample.last4}'),
              subtitle: Text(
                sample.alreadyImported
                    ? l10n.duplicate
                    : formatSatang(sample.fullDueSatang),
              ),
              trailing: FilledButton(
                onPressed: controller.busy
                    ? null
                    : () async {
                        final created = await controller.importSample(
                          sample.id,
                        );
                        if (!context.mounted || created == null) return;
                        await Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => ReviewPage(statement: created),
                          ),
                        );
                      },
                child: Text(
                  sample.alreadyImported ? l10n.duplicate : l10n.import,
                ),
              ),
            ),
          if (controller.errorMessage != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                controller.errorMessage!,
                style: const TextStyle(color: BilloColors.stamp),
              ),
            ),
          const SizedBox(height: 20),
          Text(l10n.pdfHelp),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: controller.busy
                ? null
                : () => controller.importPdf('verified-sample'),
            child: Text(l10n.extractSample),
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: controller.busy
                ? null
                : () => controller.importPdf('unsupported-letter'),
            child: Text(l10n.extractOther),
          ),
          if (controller.pdfUnavailable && controller.pdfMessage != null) ...[
            const SizedBox(height: 12),
            PdfResultPanel(
              title: l10n.extractionUnavailable,
              message: controller.pdfMessage!,
              note: l10n.amountsNotGuessed,
            ),
          ],
        ],
      ),
    );
  }
}

class AboutPage extends StatelessWidget {
  const AboutPage({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = BilloScope.of(context);
    final l10n = controller.t;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.about)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DemoBanner(text: l10n.demoBanner),
          const SizedBox(height: 16),
          Text(
            l10n.language,
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
          const LocaleSwitch(),
          const SizedBox(height: 16),
          if (controller.auth.signedIn) ...[
            Text(
              '${l10n.signedInAs} ${controller.auth.email ?? controller.auth.userId}',
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: controller.busy ? null : controller.signOut,
              child: Text(l10n.signOut),
            ),
            const SizedBox(height: 16),
          ],
          Text(
            l10n.gmailTitle,
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
          Text(l10n.gmailBody),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => GmailPage(auth: controller.gmailAuth),
              ),
            ),
            child: Text(l10n.connectGmail),
          ),
          const SizedBox(height: 12),
          Text(
            l10n.billTitle,
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
          Text(l10n.billBody),
          const SizedBox(height: 12),
          Text(l10n.pdfHelp),
          const SizedBox(height: 12),
          Text(
            l10n.privacyTitle,
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
          Text(l10n.privacyBody),
          const SizedBox(height: 16),
          OutlinedButton(
            onPressed: controller.busy ? null : controller.reset,
            child: Text(l10n.reset),
          ),
        ],
      ),
    );
  }
}
