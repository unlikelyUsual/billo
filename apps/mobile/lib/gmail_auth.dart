import 'package:google_sign_in/google_sign_in.dart';

const gmailReadonlyScope = 'https://www.googleapis.com/auth/gmail.readonly';

class GmailAuthException implements Exception {
  GmailAuthException(this.code, this.message);

  final String code;
  final String message;
}

/// Obtains a Google server auth code for gmail.readonly. Tests use a fake.
abstract class GmailAuth {
  Future<String?> requestReadonlyCode();
}

class DisabledGmailAuth implements GmailAuth {
  const DisabledGmailAuth();

  @override
  Future<String?> requestReadonlyCode() async => null;
}

class GoogleGmailAuth implements GmailAuth {
  GoogleGmailAuth({required this.iosClientId, required this.serverClientId});

  final String iosClientId;
  final String serverClientId;
  bool _ready = false;

  @override
  Future<String?> requestReadonlyCode() async {
    if (serverClientId.isEmpty) {
      throw GmailAuthException(
        'not_configured',
        'Set GOOGLE_SERVER_CLIENT_ID and the iOS client id before connecting Gmail.',
      );
    }
    final signIn = GoogleSignIn.instance;
    if (!_ready) {
      await signIn.initialize(
        clientId: iosClientId.isEmpty ? null : iosClientId,
        serverClientId: serverClientId,
      );
      _ready = true;
    }
    if (!signIn.supportsAuthenticate()) {
      throw GmailAuthException(
        'unsupported',
        'This platform has no interactive Google sign-in.',
      );
    }
    final account = await signIn.authenticate(
      scopeHint: const [gmailReadonlyScope],
    );
    final granted = await account.authorizationClient.authorizeServer(const [
      gmailReadonlyScope,
    ]);
    final code = granted?.serverAuthCode;
    if (code == null || code.isEmpty) {
      throw GmailAuthException(
        'no_server_code',
        'Google did not return a server auth code. Check the server client id.',
      );
    }
    return code;
  }
}
