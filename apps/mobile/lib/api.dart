import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);

  final int status;
  final String code;
  final String message;

  @override
  String toString() => message;
}

abstract class BilloApi {
  Future<MetaModel> meta();
  Future<HomeModel> home();
  Future<List<CardModel>> cards();
  Future<StatementModel> statement(String id);
  Future<List<SampleModel>> samples();
  Future<StatementModel> importSample(String id);
  Future<PdfImportResult> importPdfFixture(String fixture);
  Future<StatementModel> patchStatement(String id, StatementPatch patch);
  Future<StatementModel> confirmStatement(String id);
  Future<void> reset();
  Future<StatementModel> markPaid(
    String id, {
    int? amountSatang,
    String? paidOn,
  });
  Future<StatementModel> undoPaid(String id);
  Future<Insights> insights();
  Future<List<PossiblePayment>> possiblePayments();
  Future<void> confirmPossible(String id, String statementId);
  Future<void> rejectPossible(String id);
  Future<void> rejectDetection(String id);
  Future<GmailStatus> gmailStatus();
  Future<void> connectGmail(String serverAuthCode);
  Future<void> disconnectGmail();
  Future<void> saveIssuerPassword(String issuer, String pdfPassword);
  Future<SyncReport> syncGmail();
}

typedef AccessTokenProvider = Future<String?> Function();

class HttpBilloApi implements BilloApi {
  HttpBilloApi(
    String baseUrl, {
    http.Client? client,
    this.userId = 'demo',
    this.accessTokenProvider,
  }) : baseUrl = baseUrl.endsWith('/')
           ? baseUrl.substring(0, baseUrl.length - 1)
           : baseUrl,
       client = client ?? http.Client();

  String userId;
  final AccessTokenProvider? accessTokenProvider;

  final String baseUrl;
  final http.Client client;

  @override
  Future<MetaModel> meta() async =>
      MetaModel.fromJson(await _json('GET', '/v1/meta'));

  @override
  Future<HomeModel> home() async =>
      HomeModel.fromJson(await _json('GET', '/v1/home'));

  @override
  Future<List<CardModel>> cards() async {
    final body = await _json('GET', '/v1/cards');
    return (body['cards'] as List<dynamic>)
        .map((item) => CardModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<StatementModel> statement(String id) async {
    final body = await _json('GET', '/v1/statements/$id');
    return StatementModel.fromJson(body['statement'] as Map<String, dynamic>);
  }

  @override
  Future<List<SampleModel>> samples() async {
    final body = await _json('GET', '/v1/samples');
    return (body['samples'] as List<dynamic>)
        .map((item) => SampleModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<StatementModel> importSample(String id) async {
    final body = await _json('POST', '/v1/imports/sample', {
      'sampleId': id,
    }, true);
    return StatementModel.fromJson(body['statement'] as Map<String, dynamic>);
  }

  @override
  Future<PdfImportResult> importPdfFixture(String fixture) async {
    final response = await _send('POST', '/v1/imports/pdf', {
      'fixture': fixture,
    });
    final body = _decode(response.body);
    if (response.statusCode == 422 && body['status'] == 'unavailable') {
      final error = body['error'] as Map<String, dynamic>;
      return PdfImportResult.unavailable(error['message'] as String);
    }
    if (response.statusCode == 201) {
      return PdfImportResult.extracted(
        StatementModel.fromJson(body['statement'] as Map<String, dynamic>),
      );
    }
    throw _error(response.statusCode, body);
  }

  @override
  Future<StatementModel> patchStatement(String id, StatementPatch patch) async {
    final body = await _json('PATCH', '/v1/statements/$id', patch.toJson());
    return StatementModel.fromJson(body['statement'] as Map<String, dynamic>);
  }

  @override
  Future<StatementModel> confirmStatement(String id) async {
    final body = await _json('POST', '/v1/statements/$id/confirm', {});
    return StatementModel.fromJson(body['statement'] as Map<String, dynamic>);
  }

  @override
  Future<StatementModel> markPaid(
    String id, {
    int? amountSatang,
    String? paidOn,
  }) async {
    final body = await _json('POST', '/v1/statements/$id/mark-paid', {
      'amountSatang': ?amountSatang,
      'paidOn': ?paidOn,
    });
    return StatementModel.fromJson(body['statement'] as Map<String, dynamic>);
  }

  @override
  Future<StatementModel> undoPaid(String id) async {
    final body = await _json('POST', '/v1/statements/$id/undo-paid', {});
    return StatementModel.fromJson(body['statement'] as Map<String, dynamic>);
  }

  @override
  Future<Insights> insights() async =>
      Insights.fromJson(await _json('GET', '/v1/insights'));

  @override
  Future<List<PossiblePayment>> possiblePayments() async {
    final body = await _json('GET', '/v1/possible-payments');
    return (body['possible'] as List<dynamic>? ?? const [])
        .map((item) => PossiblePayment.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<void> confirmPossible(String id, String statementId) async {
    await _json('POST', '/v1/possible-payments/$id/confirm', {
      'statementId': statementId,
    });
  }

  @override
  Future<void> rejectPossible(String id) async {
    await _json('POST', '/v1/possible-payments/$id/reject', {});
  }

  @override
  Future<void> rejectDetection(String id) async {
    await _json('POST', '/v1/bill-payments/$id/reject', {});
  }

  @override
  Future<void> reset() async {
    await _json('POST', '/v1/demo/reset', {});
  }

  @override
  Future<GmailStatus> gmailStatus() async =>
      GmailStatus.fromJson(await _json('GET', '/v1/gmail/status'));

  @override
  Future<void> connectGmail(String serverAuthCode) async {
    await _json('POST', '/v1/gmail/connect', {
      'serverAuthCode': serverAuthCode,
    });
  }

  @override
  Future<void> disconnectGmail() async {
    await _json('POST', '/v1/gmail/disconnect', {});
  }

  @override
  Future<void> saveIssuerPassword(String issuer, String pdfPassword) async {
    await _json('PUT', '/v1/gmail/issuer-passwords', {
      'issuer': issuer,
      'pdfPassword': pdfPassword,
    });
  }

  @override
  Future<SyncReport> syncGmail() async {
    final body = await _json('POST', '/v1/gmail/sync', {});
    return SyncReport.fromJson(body);
  }

  Future<Map<String, dynamic>> _json(
    String method,
    String path, [
    Map<String, Object?>? payload,
    bool created = false,
  ]) async {
    final response = await _send(method, path, payload);
    final body = response.body.isEmpty
        ? <String, dynamic>{}
        : _decode(response.body);
    final ok =
        response.statusCode == 200 || (created && response.statusCode == 201);
    if (!ok) {
      throw _error(response.statusCode, body);
    }
    return body;
  }

  Future<http.Response> _send(
    String method,
    String path,
    Map<String, Object?>? payload, {
    Map<String, String>? headers,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    final token = await accessTokenProvider?.call();
    final requestHeaders = {
      'accept': 'application/json',
      'x-billo-user': userId,
      if (token != null && token.isNotEmpty) 'authorization': 'Bearer $token',
      ...?headers,
    };
    try {
      final Future<http.Response> call;
      if (method == 'GET') {
        call = client.get(uri, headers: requestHeaders);
      } else if (method == 'PUT') {
        call = client.put(
          uri,
          headers: {...requestHeaders, 'content-type': 'application/json'},
          body: jsonEncode(payload),
        );
      } else if (method == 'PATCH') {
        call = client.patch(
          uri,
          headers: {...requestHeaders, 'content-type': 'application/json'},
          body: jsonEncode(payload),
        );
      } else {
        call = client.post(
          uri,
          headers: {...requestHeaders, 'content-type': 'application/json'},
          body: jsonEncode(payload ?? {}),
        );
      }
      return await call.timeout(const Duration(seconds: 12));
    } on ApiException {
      rethrow;
    } catch (_) {
      throw ApiException(0, 'api_unreachable', 'api_unreachable');
    }
  }

  Map<String, dynamic> _decode(String body) {
    final decoded = jsonDecode(body);
    return decoded as Map<String, dynamic>;
  }

  ApiException _error(int status, Map<String, dynamic> body) {
    final error = body['error'];
    if (error is Map<String, dynamic>) {
      return ApiException(
        status,
        error['code'] as String? ?? 'error',
        error['message'] as String? ?? 'Request failed',
      );
    }
    return ApiException(status, 'error', 'Request failed');
  }
}
