import 'package:flutter/material.dart';
import 'services/gateway_api.dart';
import 'screens/login_screen.dart';
import 'screens/dashboard_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ShadowPayApp());
}

class ShadowPayApp extends StatelessWidget {
  const ShadowPayApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'ShadowPay LK',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF0B0A14),
        primaryColor: const Color(0xFF8B5CF6),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF8B5CF6),
          secondary: Color(0xFF10B981),
          surface: Color(0xFF141229),
          error: Color(0xFFF43F5E),
        ),
        useMaterial3: true,
        fontFamily: 'Roboto',
      ),
      home: const _BootstrapGate(),
    );
  }
}

class _BootstrapGate extends StatefulWidget {
  const _BootstrapGate();

  @override
  State<_BootstrapGate> createState() => _BootstrapGateState();
}

class _BootstrapGateState extends State<_BootstrapGate> {
  ShadowPaySession? _session;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final s = await GatewayBridge.loadSession();
    if (s != null) {
      await GatewayBridge.syncNativeConfig(s);
    }
    if (mounted) {
      setState(() {
        _session = s;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(color: Color(0xFF10B981)),
              SizedBox(height: 16),
              Text(
                'Loading ShadowPay LK...',
                style: TextStyle(color: Colors.white70, fontSize: 13),
              ),
            ],
          ),
        ),
      );
    }

    if (_session == null) {
      return LoginScreen(
        onLoggedIn: (session) {
          setState(() => _session = session);
        },
      );
    }

    return DashboardScreen(
      session: _session!,
      onSessionUpdated: (updated) => setState(() => _session = updated),
      onLoggedOut: () => setState(() => _session = null),
    );
  }
}
