class DemoClock {
  const DemoClock({
    required this.today,
    required this.timeZone,
    required this.noRealMoney,
  });

  final String today;
  final String timeZone;
  final bool noRealMoney;

  factory DemoClock.fromJson(Map<String, dynamic> json) {
    return DemoClock(
      today: json['today'] as String,
      timeZone: json['timeZone'] as String,
      noRealMoney: json['noRealMoney'] as bool,
    );
  }
}

class Totals {
  const Totals({
    required this.openFullDueSatang,
    required this.openMinDueSatang,
    required this.openCount,
    required this.dueSoonFullDueSatang,
    required this.dueSoonCount,
    required this.pendingFullDueSatang,
    required this.pendingCount,
    required this.needsReviewCount,
  });

  final int openFullDueSatang;
  final int openMinDueSatang;
  final int openCount;
  final int dueSoonFullDueSatang;
  final int dueSoonCount;
  final int pendingFullDueSatang;
  final int pendingCount;
  final int needsReviewCount;

  factory Totals.fromJson(Map<String, dynamic> json) {
    return Totals(
      openFullDueSatang: _int(json['openFullDueSatang']),
      openMinDueSatang: _int(json['openMinDueSatang']),
      openCount: _int(json['openCount']),
      dueSoonFullDueSatang: _int(json['dueSoonFullDueSatang']),
      dueSoonCount: _int(json['dueSoonCount']),
      pendingFullDueSatang: _int(json['pendingFullDueSatang']),
      pendingCount: _int(json['pendingCount']),
      needsReviewCount: _int(json['needsReviewCount']),
    );
  }
}

class StatementModel {
  const StatementModel({
    required this.id,
    required this.cardId,
    required this.issuer,
    required this.issuerNameEn,
    required this.issuerNameTh,
    required this.network,
    required this.last4,
    required this.periodStart,
    required this.periodEnd,
    required this.statementDate,
    required this.dueDate,
    required this.fullDueSatang,
    required this.minDueSatang,
    required this.reviewState,
    required this.status,
    required this.paidSatang,
    required this.remainingSatang,
    this.payments = const [],
    required this.source,
    required this.dueBucket,
  });

  final String id;
  final String cardId;
  final String issuer;
  final String issuerNameEn;
  final String issuerNameTh;
  final String network;
  final String last4;
  final String periodStart;
  final String periodEnd;
  final String statementDate;
  final String dueDate;
  final int fullDueSatang;
  final int minDueSatang;
  final String reviewState;
  final String status;
  final int paidSatang;
  final int remainingSatang;
  final List<BillPaymentView> payments;
  final String source;
  final String dueBucket;

  bool get canMarkPaid => remainingSatang > 0 && reviewState == 'confirmed';

  String issuerName(String locale) =>
      locale == 'th' ? issuerNameTh : issuerNameEn;

  factory StatementModel.fromJson(Map<String, dynamic> json) {
    return StatementModel(
      id: json['id'] as String,
      cardId: json['cardId'] as String,
      issuer: json['issuer'] as String,
      issuerNameEn: json['issuerNameEn'] as String,
      issuerNameTh: json['issuerNameTh'] as String,
      network: json['network'] as String,
      last4: json['last4'] as String,
      periodStart: json['periodStart'] as String,
      periodEnd: json['periodEnd'] as String,
      statementDate: json['statementDate'] as String,
      dueDate: json['dueDate'] as String,
      fullDueSatang: _int(json['fullDueSatang']),
      minDueSatang: _int(json['minDueSatang']),
      reviewState: json['reviewState'] as String,
      status: json['status'] as String? ?? 'open',
      paidSatang: json['paidSatang'] is int ? json['paidSatang'] as int : 0,
      remainingSatang: json['remainingSatang'] is int
          ? json['remainingSatang'] as int
          : _int(json['fullDueSatang']),
      payments: (json['payments'] as List<dynamic>? ?? const [])
          .map((item) => BillPaymentView.fromJson(item as Map<String, dynamic>))
          .toList(),
      source: json['source'] as String,
      dueBucket: json['dueBucket'] as String,
    );
  }
}

class HomeModel {
  const HomeModel({
    required this.demo,
    required this.totals,
    required this.bills,
  });

  final DemoClock demo;
  final Totals totals;
  final List<StatementModel> bills;

  factory HomeModel.fromJson(Map<String, dynamic> json) {
    final bills = (json['bills'] as List<dynamic>)
        .map((item) => StatementModel.fromJson(item as Map<String, dynamic>))
        .toList();
    return HomeModel(
      demo: DemoClock.fromJson(json['demo'] as Map<String, dynamic>),
      totals: Totals.fromJson(json['totals'] as Map<String, dynamic>),
      bills: bills,
    );
  }
}

class CardModel {
  const CardModel({
    required this.id,
    required this.issuer,
    required this.issuerNameEn,
    required this.issuerNameTh,
    required this.network,
    required this.last4,
    required this.openFullDueSatang,
    required this.openStatementCount,
  });

  final String id;
  final String issuer;
  final String issuerNameEn;
  final String issuerNameTh;
  final String network;
  final String last4;
  final int openFullDueSatang;
  final int openStatementCount;

  String issuerName(String locale) =>
      locale == 'th' ? issuerNameTh : issuerNameEn;

  factory CardModel.fromJson(Map<String, dynamic> json) {
    return CardModel(
      id: json['id'] as String,
      issuer: json['issuer'] as String,
      issuerNameEn: json['issuerNameEn'] as String,
      issuerNameTh: json['issuerNameTh'] as String,
      network: json['network'] as String,
      last4: json['last4'] as String,
      openFullDueSatang: _int(json['openFullDueSatang']),
      openStatementCount: _int(json['openStatementCount']),
    );
  }
}

class SampleModel {
  const SampleModel({
    required this.id,
    required this.issuer,
    required this.last4,
    required this.dueDate,
    required this.fullDueSatang,
    required this.alreadyImported,
  });

  final String id;
  final String issuer;
  final String last4;
  final String dueDate;
  final int fullDueSatang;
  final bool alreadyImported;

  factory SampleModel.fromJson(Map<String, dynamic> json) {
    return SampleModel(
      id: json['id'] as String,
      issuer: json['issuer'] as String,
      last4: json['last4'] as String,
      dueDate: json['dueDate'] as String,
      fullDueSatang: _int(json['fullDueSatang']),
      alreadyImported: json['alreadyImported'] as bool,
    );
  }
}

class SimulatorIssuer {
  const SimulatorIssuer({
    required this.issuer,
    required this.nameEn,
    required this.nameTh,
    required this.outcome,
  });

  final String issuer;
  final String nameEn;
  final String nameTh;
  final String outcome;

  String name(String locale) => locale == 'th' ? nameTh : nameEn;

  factory SimulatorIssuer.fromJson(Map<String, dynamic> json) {
    return SimulatorIssuer(
      issuer: json['issuer'] as String,
      nameEn: json['nameEn'] as String,
      nameTh: json['nameTh'] as String,
      outcome: json['outcome'] as String,
    );
  }
}

class MetaModel {
  const MetaModel({required this.today, required this.issuers});

  final String today;
  final List<SimulatorIssuer> issuers;

  factory MetaModel.fromJson(Map<String, dynamic> json) {
    final issuers = (json['issuers'] as List<dynamic>? ?? const [])
        .map((item) => SimulatorIssuer.fromJson(item as Map<String, dynamic>))
        .toList();
    return MetaModel(today: json['today'] as String, issuers: issuers);
  }
}

class PaymentItemModel {
  const PaymentItemModel({
    required this.statementId,
    required this.issuer,
    required this.last4,
    required this.amountSatang,
    required this.status,
    required this.outcomeMessage,
  });

  final String statementId;
  final String issuer;
  final String last4;
  final int amountSatang;
  final String status;
  final String outcomeMessage;

  factory PaymentItemModel.fromJson(Map<String, dynamic> json) {
    return PaymentItemModel(
      statementId: json['statementId'] as String,
      issuer: json['issuer'] as String,
      last4: json['last4'] as String,
      amountSatang: _int(json['amountSatang']),
      status: json['status'] as String,
      outcomeMessage: json['outcomeMessage'] as String,
    );
  }
}

class PaymentModel {
  const PaymentModel({
    required this.id,
    required this.createdAt,
    required this.batchStatus,
    required this.autoRetry,
    required this.items,
  });

  final String id;
  final String createdAt;
  final String batchStatus;
  final bool autoRetry;
  final List<PaymentItemModel> items;

  int get totalSatang => items.fold(0, (sum, item) => sum + item.amountSatang);

  factory PaymentModel.fromJson(Map<String, dynamic> json) {
    final items = (json['items'] as List<dynamic>)
        .map((item) => PaymentItemModel.fromJson(item as Map<String, dynamic>))
        .toList();
    return PaymentModel(
      id: json['id'] as String,
      createdAt: json['createdAt'] as String,
      batchStatus: json['batchStatus'] as String,
      autoRetry: json['autoRetry'] as bool,
      items: items,
    );
  }
}

class PdfImportResult {
  const PdfImportResult.unavailable(this.message)
    : status = 'unavailable',
      statement = null;
  const PdfImportResult.extracted(this.statement)
    : status = 'extracted',
      message = null;

  final String status;
  final String? message;
  final StatementModel? statement;
}

class GmailAlert {
  const GmailAlert({
    required this.issuer,
    required this.last4,
    required this.cycle,
  });

  final String issuer;
  final String last4;
  final String cycle;

  factory GmailAlert.fromJson(Map<String, dynamic> json) {
    return GmailAlert(
      issuer: json['issuer'] as String,
      last4: json['last4'] as String,
      cycle: json['cycle'] as String,
    );
  }
}

class GmailStatus {
  const GmailStatus({
    required this.configured,
    required this.connected,
    required this.email,
    required this.passwordIssuers,
    required this.alerts,
  });

  final bool configured;
  final bool connected;
  final String? email;
  final List<String> passwordIssuers;
  final List<GmailAlert> alerts;

  static const disconnected = GmailStatus(
    configured: false,
    connected: false,
    email: null,
    passwordIssuers: [],
    alerts: [],
  );

  factory GmailStatus.fromJson(Map<String, dynamic> json) {
    final alerts = (json['alerts'] as List<dynamic>? ?? const [])
        .map((item) => GmailAlert.fromJson(item as Map<String, dynamic>))
        .toList();
    final issuers = (json['passwordIssuers'] as List<dynamic>? ?? const [])
        .map((item) => item as String)
        .toList();
    return GmailStatus(
      configured: json['configured'] as bool? ?? false,
      connected: json['connected'] as bool? ?? false,
      email: json['email'] as String?,
      passwordIssuers: issuers,
      alerts: alerts,
    );
  }
}

class BillPaymentView {
  const BillPaymentView({
    required this.id,
    required this.kind,
    required this.state,
    required this.amountSatang,
    required this.paidOn,
    required this.gmailMessageId,
  });
  final String id;
  final String kind;
  final String state;
  final int amountSatang;
  final String paidOn;
  final String? gmailMessageId;
  factory BillPaymentView.fromJson(Map<String, dynamic> json) =>
      BillPaymentView(
        id: json['id'] as String,
        kind: json['kind'] as String? ?? 'manual',
        state: json['state'] as String? ?? 'applied',
        amountSatang: json['amountSatang'] as int? ?? 0,
        paidOn: json['paidOn'] as String? ?? '',
        gmailMessageId: json['gmailMessageId'] as String?,
      );
}

class PossiblePayment {
  const PossiblePayment({
    required this.id,
    required this.issuer,
    required this.last4,
    required this.amountSatang,
    required this.paidOn,
    required this.candidateStatementIds,
  });

  final String id;
  final String? issuer;
  final String? last4;
  final int? amountSatang;
  final String? paidOn;
  final List<String> candidateStatementIds;

  factory PossiblePayment.fromJson(Map<String, dynamic> json) {
    return PossiblePayment(
      id: json['id'] as String,
      issuer: json['issuer'] as String?,
      last4: json['last4'] as String?,
      amountSatang: json['amountSatang'] is int
          ? json['amountSatang'] as int
          : null,
      paidOn: json['paidOn'] as String?,
      candidateStatementIds:
          (json['candidateStatementIds'] as List<dynamic>? ?? const [])
              .map((item) => item as String)
              .toList(),
    );
  }
}

class Insights {
  const Insights({
    required this.outstandingSatang,
    required this.dueThisMonthSatang,
    required this.paidSatang,
    required this.unpaidSatang,
    required this.onTimeRate,
    required this.months,
    required this.perCard,
    required this.upcoming,
  });

  final int outstandingSatang;
  final int dueThisMonthSatang;
  final int paidSatang;
  final int unpaidSatang;
  final double? onTimeRate;
  final List<MonthTotal> months;
  final List<CardShare> perCard;
  final List<UpcomingDue> upcoming;

  factory Insights.fromJson(Map<String, dynamic> json) {
    final cycle = json['cycle'] as Map<String, dynamic>? ?? const {};
    return Insights(
      outstandingSatang: json['outstandingSatang'] as int? ?? 0,
      dueThisMonthSatang: json['dueThisMonthSatang'] as int? ?? 0,
      paidSatang: cycle['paidSatang'] as int? ?? 0,
      unpaidSatang: cycle['unpaidSatang'] as int? ?? 0,
      onTimeRate: json['onTimeRate'] == null
          ? null
          : (json['onTimeRate'] as num).toDouble(),
      months: (json['months'] as List<dynamic>? ?? const [])
          .map((item) => MonthTotal.fromJson(item as Map<String, dynamic>))
          .toList(),
      perCard: (json['perCard'] as List<dynamic>? ?? const [])
          .map((item) => CardShare.fromJson(item as Map<String, dynamic>))
          .toList(),
      upcoming: (json['upcoming'] as List<dynamic>? ?? const [])
          .map((item) => UpcomingDue.fromJson(item as Map<String, dynamic>))
          .toList(),
    );
  }
}

class MonthTotal {
  const MonthTotal({required this.month, required this.satang});
  final String month;
  final int satang;
  factory MonthTotal.fromJson(Map<String, dynamic> json) => MonthTotal(
    month: json['month'] as String,
    satang: json['satang'] as int? ?? 0,
  );
}

class CardShare {
  const CardShare({
    required this.last4,
    required this.issuerNameEn,
    required this.outstandingSatang,
    required this.share,
  });
  final String last4;
  final String issuerNameEn;
  final int outstandingSatang;
  final double share;
  factory CardShare.fromJson(Map<String, dynamic> json) => CardShare(
    last4: json['last4'] as String? ?? '',
    issuerNameEn: json['issuerNameEn'] as String? ?? '',
    outstandingSatang: json['outstandingSatang'] as int? ?? 0,
    share: (json['share'] as num?)?.toDouble() ?? 0,
  );
}

class UpcomingDue {
  const UpcomingDue({
    required this.dueDate,
    required this.remainingSatang,
    required this.last4,
    required this.status,
  });
  final String dueDate;
  final int remainingSatang;
  final String last4;
  final String status;
  factory UpcomingDue.fromJson(Map<String, dynamic> json) => UpcomingDue(
    dueDate: json['dueDate'] as String,
    remainingSatang: json['remainingSatang'] as int? ?? 0,
    last4: json['last4'] as String? ?? '',
    status: json['status'] as String? ?? 'open',
  );
}

class SyncReport {
  const SyncReport({
    required this.created,
    required this.duplicates,
    required this.unparsed,
    required this.needsPassword,
    required this.badPassword,
    required this.alerts,
  });

  final int created;
  final int duplicates;
  final int unparsed;
  final List<String> needsPassword;
  final List<String> badPassword;
  final int alerts;

  factory SyncReport.fromJson(Map<String, dynamic> json) {
    List<String> strings(String key) =>
        (json[key] as List<dynamic>? ?? const [])
            .map((item) => item as String)
            .toList();
    return SyncReport(
      created: json['created'] as int? ?? 0,
      duplicates: json['duplicates'] as int? ?? 0,
      unparsed: json['unparsed'] as int? ?? 0,
      needsPassword: strings('needsPassword'),
      badPassword: strings('badPassword'),
      alerts: json['alerts'] as int? ?? 0,
    );
  }
}

class StatementPatch {
  const StatementPatch({this.fullDueSatang, this.minDueSatang, this.dueDate});

  final int? fullDueSatang;
  final int? minDueSatang;
  final String? dueDate;

  Map<String, Object?> toJson() => {
    if (fullDueSatang != null) 'fullDueSatang': fullDueSatang,
    if (minDueSatang != null) 'minDueSatang': minDueSatang,
    if (dueDate != null) 'dueDate': dueDate,
  };
}

int _int(Object? value) {
  if (value is int) return value;
  throw FormatException('Expected an integer satang amount, got $value');
}
