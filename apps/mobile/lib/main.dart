import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'app.dart';
import 'auth.dart';
import 'gmail_auth.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  const base = String.fromEnvironment(
    'API_BASE',
    defaultValue: 'http://127.0.0.1:4317',
  );
  const definedUser = String.fromEnvironment('BILLO_USER_ID');
  const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  const supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  const iosClientId = String.fromEnvironment('GOOGLE_IOS_CLIENT_ID');
  const serverClientId = String.fromEnvironment('GOOGLE_SERVER_CLIENT_ID');
  const requireAuth = bool.fromEnvironment('REQUIRE_AUTH', defaultValue: false);

  final prefs = await SharedPreferences.getInstance();
  var userId = definedUser.isNotEmpty
      ? definedUser
      : prefs.getString('billo_user_id');
  if (userId == null || userId.isEmpty) {
    userId = 'user-${DateTime.now().microsecondsSinceEpoch}';
    await prefs.setString('billo_user_id', userId);
  }

  final auth = await createBilloAuth(
    supabaseUrl: supabaseUrl,
    supabaseAnonKey: supabaseAnonKey,
    iosClientId: iosClientId,
    webClientId: serverClientId,
  );
  if (auth.userId != null && auth.userId!.isNotEmpty) {
    userId = auth.userId!;
  }

  final api = HttpBilloApi(
    base,
    userId: userId,
    accessTokenProvider: () async => auth.accessToken,
  );

  runApp(
    BilloApp(
      api: api,
      auth: auth,
      gmailAuth: GoogleGmailAuth(
        iosClientId: iosClientId,
        serverClientId: serverClientId,
      ),
      requireAuth: requireAuth || auth.configured,
    ),
  );
}
