import 'package:flutter/foundation.dart';

import 'api.dart';
import 'auth.dart';
import 'gmail_auth.dart';
import 'l10n.dart';
import 'models.dart';

class BilloController extends ChangeNotifier {
  BilloController(
    this.api, {
    this.gmailAuth = const DisabledGmailAuth(),
    BilloAuth? auth,
    this.localeCode = 'en',
    this.requireAuth = false,
  }) : auth = auth ?? DisabledBilloAuth();

  final BilloApi api;
  final GmailAuth gmailAuth;
  final BilloAuth auth;
  /// When true and Supabase is configured, show login until signed in.
  final bool requireAuth;
  String localeCode;
  L10n get t => L10n(localeCode);

  bool demoBypass = false;
  bool loading = true;
  bool busy = false;
  String? errorMessage;
  HomeModel? home;
  MetaModel? meta;
  List<CardModel> cards = const [];
  List<SampleModel> samples = const [];
  Insights? insights;
  List<PossiblePayment> possibles = const [];
  GmailStatus gmail = GmailStatus.disconnected;
  final Set<String> selected = {};
  String? pdfMessage;
  bool pdfUnavailable = false;
  bool _disposed = false;

  bool get needsLogin =>
      requireAuth && auth.configured && !auth.signedIn && !demoBypass;

  void continueAsDemo() {
    demoBypass = true;
    _notify();
  }

  Future<void> onSignedIn() async {
    if (api is HttpBilloApi && auth.userId != null) {
      (api as HttpBilloApi).userId = auth.userId!;
    }
    demoBypass = false;
    await refresh();
  }

  Future<void> signOut() async {
    await auth.signOut();
    demoBypass = false;
    home = null;
    cards = const [];
    gmail = GmailStatus.disconnected;
    _notify();
  }

  Future<void> refresh() async {
    try {
      final results = await Future.wait([
        api.meta(),
        api.home(),
        api.cards(),
        api.samples(),
        api.insights(),
        api.possiblePayments(),
      ]);
      meta = results[0] as MetaModel;
      home = results[1] as HomeModel;
      cards = results[2] as List<CardModel>;
      samples = results[3] as List<SampleModel>;
      insights = results[4] as Insights;
      possibles = results[5] as List<PossiblePayment>;
      selected.clear();
      errorMessage = null;
      try {
        gmail = await api.gmailStatus();
      } catch (_) {
        gmail = GmailStatus.disconnected;
      }
    } on ApiException catch (error) {
      errorMessage = error.code == 'api_unreachable'
          ? t.apiDown
          : error.message;
    } catch (_) {
      errorMessage = t.apiDown;
    } finally {
      loading = false;
      _notify();
    }
  }

  void setLocale(String code) {
    localeCode = code;
    if (errorMessage != null && home == null) {
      errorMessage = t.apiDown;
    }
    _notify();
  }

  void toggle(String id) {
    if (!selected.add(id)) {
      selected.remove(id);
    }
    _notify();
  }

  Future<StatementModel?> markPaid(String id) => _guard(() => api.markPaid(id));

  Future<StatementModel?> undoPaid(String id) => _guard(() => api.undoPaid(id));

  Future<void> rejectDetection(String id) async {
    await _guard(() async {
      await api.rejectDetection(id);
      return true;
    });
  }

  Future<StatementModel?> importSample(String id) =>
      _guard(() => api.importSample(id));

  Future<PdfImportResult?> importPdf(String fixture) async {
    busy = true;
    _notify();
    try {
      final result = await api.importPdfFixture(fixture);
      pdfUnavailable = result.status == 'unavailable';
      pdfMessage = result.message ?? result.statement?.issuerNameEn;
      errorMessage = null;
      if (result.statement != null) {
        await refresh();
      }
      return result;
    } on ApiException catch (error) {
      errorMessage = error.message;
      return null;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<StatementModel?> saveReview(String id, StatementPatch patch) =>
      _guard(() => api.patchStatement(id, patch));

  Future<StatementModel?> confirmStatement(String id) =>
      _guard(() => api.confirmStatement(id));

  Future<bool> connectGmail(GmailAuth auth) async {
    busy = true;
    _notify();
    try {
      final code = await auth.requestReadonlyCode();
      if (code == null || code.isEmpty) {
        errorMessage = t.gmailCancelled;
        return false;
      }
      await api.connectGmail(code);
      errorMessage = null;
      await refresh();
      return true;
    } on GmailAuthException catch (error) {
      errorMessage = error.code == 'not_configured'
          ? t.gmailNotConfigured
          : error.message;
      return false;
    } on ApiException catch (error) {
      errorMessage = error.code == 'api_unreachable'
          ? t.apiDown
          : error.message;
      return false;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> disconnectGmail() async {
    await _guard(() async {
      await api.disconnectGmail();
      return true;
    });
  }

  Future<void> saveIssuerPassword(String issuer, String pdfPassword) async {
    await _guard(() async {
      await api.saveIssuerPassword(issuer, pdfPassword);
      return true;
    });
  }

  Future<SyncReport?> syncGmail() => _guard(() => api.syncGmail());

  Future<void> reset() async {
    await _guard(() async {
      await api.reset();
      pdfMessage = null;
      pdfUnavailable = false;
      selected.clear();
      return home?.bills.first;
    });
    await refresh();
  }

  Future<T?> _guard<T>(Future<T> Function() action) async {
    busy = true;
    _notify();
    try {
      final value = await action();
      errorMessage = null;
      await refresh();
      return value;
    } on ApiException catch (error) {
      errorMessage = error.code == 'api_unreachable'
          ? t.apiDown
          : error.message;
      return null;
    } finally {
      busy = false;
      _notify();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
