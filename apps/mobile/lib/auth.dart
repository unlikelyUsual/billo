import 'package:flutter/foundation.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// Supabase session for household identity. Gmail mailbox access is separate
/// ([GmailAuth] + server refresh token).
abstract class BilloAuth extends ChangeNotifier {
  bool get configured;
  bool get signedIn;
  String? get userId;
  String? get email;
  String? get accessToken;
  Future<void> signInWithGoogle();
  Future<void> signOut();
}

class DisabledBilloAuth extends BilloAuth {
  @override
  bool get configured => false;

  @override
  bool get signedIn => false;

  @override
  String? get userId => null;

  @override
  String? get email => null;

  @override
  String? get accessToken => null;

  @override
  Future<void> signInWithGoogle() async {}

  @override
  Future<void> signOut() async {}
}

class SupabaseBilloAuth extends BilloAuth {
  SupabaseBilloAuth({
    required this.iosClientId,
    required this.webClientId,
  });

  final String iosClientId;
  final String webClientId;
  bool _googleReady = false;

  SupabaseClient get _client => Supabase.instance.client;

  @override
  bool get configured => true;

  @override
  bool get signedIn => _client.auth.currentSession != null;

  @override
  String? get userId => _client.auth.currentUser?.id;

  @override
  String? get email => _client.auth.currentUser?.email;

  @override
  String? get accessToken => _client.auth.currentSession?.accessToken;

  void listen() {
    _client.auth.onAuthStateChange.listen((_) => notifyListeners());
  }

  @override
  Future<void> signInWithGoogle() async {
    final signIn = GoogleSignIn.instance;
    if (!_googleReady) {
      await signIn.initialize(
        clientId: iosClientId.isEmpty ? null : iosClientId,
        serverClientId: webClientId.isEmpty ? null : webClientId,
      );
      _googleReady = true;
    }
    if (!signIn.supportsAuthenticate()) {
      throw AuthException('This platform has no interactive Google sign-in.');
    }
    final account = await signIn.authenticate();
    final idToken = account.authentication.idToken;
    if (idToken == null || idToken.isEmpty) {
      throw AuthException('Google did not return an id token.');
    }
    final clientAuth = await account.authorizationClient.authorizationForScopes(
      const [],
    );
    await _client.auth.signInWithIdToken(
      provider: OAuthProvider.google,
      idToken: idToken,
      accessToken: clientAuth?.accessToken,
    );
    notifyListeners();
  }

  @override
  Future<void> signOut() async {
    await _client.auth.signOut();
    notifyListeners();
  }
}

class AuthException implements Exception {
  AuthException(this.message);
  final String message;

  @override
  String toString() => message;
}

Future<BilloAuth> createBilloAuth({
  required String supabaseUrl,
  required String supabaseAnonKey,
  required String iosClientId,
  required String webClientId,
}) async {
  if (supabaseUrl.isEmpty || supabaseAnonKey.isEmpty) {
    return DisabledBilloAuth();
  }
  await Supabase.initialize(url: supabaseUrl, publishableKey: supabaseAnonKey);
  final auth = SupabaseBilloAuth(
    iosClientId: iosClientId,
    webClientId: webClientId,
  );
  auth.listen();
  return auth;
}
