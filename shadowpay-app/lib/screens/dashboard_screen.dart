import 'dart:async';
import 'package:flutter/material.dart';
import '../services/gateway_api.dart';
import 'feed_screen.dart';
import 'setup_wizard_screen.dart';

class DashboardScreen extends StatefulWidget {
  final ShadowPaySession session;
  final ValueChanged<ShadowPaySession> onSessionUpdated;
  final VoidCallback onLoggedOut;

  const DashboardScreen({
    super.key,
    required this.session,
    required this.onSessionUpdated,
    required this.onLoggedOut,
  });

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  int _tabIndex = 0;
  Map<String, dynamic> _status = {};
  bool _busy = false;
  bool _syncingPlan = false;
  bool _subscriptionActive = true;
  Timer? _pollTimer;
  Timer? _planTimer;

  @override
  void initState() {
    super.initState();
    _refreshStatus();
    _syncPlanFromWeb(silent: true);
    _pollTimer = Timer.periodic(const Duration(seconds: 5), (_) => _refreshStatus());
    _planTimer = Timer.periodic(const Duration(seconds: 20), (_) => _syncPlanFromWeb(silent: true));
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _planTimer?.cancel();
    super.dispose();
  }

  Future<void> _syncPlanFromWeb({bool silent = false}) async {
    if (_syncingPlan) return;
    if (!silent && mounted) setState(() => _syncingPlan = true);
    final res = await GatewayBridge.refreshPlanFromServer(widget.session);
    if (!mounted) return;
    if (!silent) setState(() => _syncingPlan = false);
    if (res == null) return;

    if (res['revokedOrDeleted'] == true) {
      final msg = (res['message'] ?? 'Device removed by Admin.').toString();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
      await GatewayBridge.clearSession();
      widget.onLoggedOut();
      return;
    }

    if (res['session'] is ShadowPaySession) {
      final updated = res['session'] as ShadowPaySession;
      setState(() => _subscriptionActive = res['isActive'] != false);
      widget.onSessionUpdated(updated);
      if (!silent) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Plan synced: ${updated.serviceDisplayName}')),
        );
      }
    }
  }

  Future<void> _refreshStatus() async {
    final s = await GatewayBridge.getEngineStatus();
    if (mounted) setState(() => _status = s);
  }

  Future<void> _toggleService() async {
    setState(() => _busy = true);
    final running = _status['serviceRunning'] == true;
    if (running) {
      await GatewayBridge.stopForegroundService();
    } else {
      await GatewayBridge.syncNativeConfig(widget.session);
      await GatewayBridge.startForegroundService();
    }
    await Future.delayed(const Duration(milliseconds: 500));
    await _refreshStatus();
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _updateToggle({bool? ezcash, bool? bank}) async {
    final next = ShadowPaySession(
      serverUrl: widget.session.serverUrl,
      email: widget.session.email,
      deviceId: widget.session.deviceId,
      deviceToken: widget.session.deviceToken,
      deviceSecret: widget.session.deviceSecret,
      merchantId: widget.session.merchantId,
      merchantName: widget.session.merchantName,
      planChannels: widget.session.planChannels,
      sourceMode: widget.session.sourceMode,
      ezcashNumber: widget.session.ezcashNumber,
      allowedEzcash: widget.session.allowedEzcash,
      allowedBank: widget.session.allowedBank,
      enabledEzcash: widget.session.allowsEzCash ? (ezcash ?? widget.session.enabledEzcash) : false,
      enabledBank: widget.session.allowsBank ? (bank ?? widget.session.enabledBank) : false,
    );
    await GatewayBridge.saveSession(next, syncToggles: true);
    widget.onSessionUpdated(next);
  }

  Future<void> _syncNow() async {
    setState(() => _busy = true);
    final msg = await GatewayBridge.triggerSyncNow();
    await _refreshStatus();
    if (mounted) {
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    }
  }

  Future<void> _scanInbox() async {
    setState(() => _busy = true);
    final msg = await GatewayBridge.scanRecentSmsInbox();
    await _refreshStatus();
    if (mounted) {
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    }
  }

  Future<void> _logout() async {
    await GatewayBridge.clearSession();
    widget.onLoggedOut();
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      _buildHomeTab(),
      const FeedScreen(),
      SetupWizardScreen(status: _status, onRefresh: _refreshStatus),
    ];

    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF141229),
        elevation: 0,
        title: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: Image.asset('assets/logo-icon.png', width: 34, height: 34, fit: BoxFit.cover),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('ShadowPay LK', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
                  Text(
                    widget.session.merchantName,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11, color: Color(0xFF34D399)),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Sync Plan from Web',
            icon: _syncingPlan
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF38BDF8)),
                  )
                : const Icon(Icons.cloud_sync_outlined, color: Color(0xFF38BDF8)),
            onPressed: () => _syncPlanFromWeb(silent: false),
          ),
          IconButton(
            tooltip: 'Sign Out',
            icon: const Icon(Icons.logout_rounded, color: Colors.white70),
            onPressed: _logout,
          ),
        ],
      ),
      body: pages[_tabIndex],
      bottomNavigationBar: NavigationBar(
        backgroundColor: const Color(0xFF141229),
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) {
          setState(() => _tabIndex = i);
          _refreshStatus();
        },
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_rounded), label: 'Monitor'),
          NavigationDestination(icon: Icon(Icons.receipt_long_rounded), label: 'Live Feed'),
          NavigationDestination(icon: Icon(Icons.verified_user_rounded), label: '24/7 Setup'),
        ],
      ),
    );
  }

  Widget _buildHomeTab() {
    final running = _status['serviceRunning'] == true;
    final smsOk = _status['smsPermission'] == true;
    final notifOk = _status['notificationAccess'] == true;
    final battOk = _status['batteryOptimizationIgnored'] == true;
    final synced = (_status['syncedCount'] ?? 0).toString();
    final pending = (_status['pendingCount'] ?? 0).toString();
    final failed = (_status['failedCount'] ?? 0).toString();
    final battery = _status['batteryPercent'] ?? 0;

    return RefreshIndicator(
      onRefresh: () async {
        await _syncPlanFromWeb(silent: true);
        await _refreshStatus();
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Active Service Plan Card (Live-synced from Web!)
          Container(
            padding: const EdgeInsets.all(16),
            margin: const EdgeInsets.only(bottom: 14),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                colors: [
                  const Color(0xFF8B5CF6).withOpacity(0.22),
                  const Color(0xFF141229),
                ],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFF8B5CF6).withOpacity(0.45)),
            ),
            child: Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    color: const Color(0xFF0B0A14),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: Colors.white12),
                  ),
                  child: Icon(
                    widget.session.allowsBank && widget.session.allowsEzCash
                        ? Icons.layers_rounded
                        : widget.session.allowsBank
                            ? Icons.account_balance_rounded
                            : Icons.phone_android_rounded,
                    color: const Color(0xFF38BDF8),
                    size: 22,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Text(
                            'ACTIVE SERVICE',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: Colors.white54,
                              letterSpacing: 0.8,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: (_subscriptionActive ? const Color(0xFF10B981) : Colors.redAccent).withOpacity(0.2),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              _subscriptionActive ? 'LIVE' : 'PAUSED',
                              style: TextStyle(
                                fontSize: 9,
                                fontWeight: FontWeight.w900,
                                color: _subscriptionActive ? const Color(0xFF34D399) : Colors.redAccent,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 3),
                      Text(
                        widget.session.serviceDisplayName,
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: Colors.white),
                      ),
                      if (widget.session.ezcashNumber != null && widget.session.ezcashNumber!.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(
                          'eZ Cash: ${widget.session.ezcashNumber} (${widget.session.sourceMode == 'shared_site_feed' ? 'Shadow Store Shared' : 'Own SIM'})',
                          style: const TextStyle(fontSize: 11, color: Colors.white60),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),

          // Hero Status Card
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: const Color(0xFF141229),
              borderRadius: BorderRadius.circular(22),
              border: Border.all(
                color: running ? const Color(0xFF10B981).withOpacity(0.55) : Colors.amber.withOpacity(0.45),
              ),
            ),
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 12,
                          height: 12,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: running ? const Color(0xFF10B981) : Colors.amber,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          running ? '24/7 MONITORING ACTIVE' : 'MONITORING PAUSED',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w900,
                            color: running ? const Color(0xFF34D399) : Colors.amberAccent,
                            letterSpacing: 0.8,
                          ),
                        ),
                      ],
                    ),
                    Text('🔋 $battery%', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                  ],
                ),
                const SizedBox(height: 18),
                Row(
                  children: [
                    _metricBox('SYNCED', synced, const Color(0xFF34D399)),
                    const SizedBox(width: 10),
                    _metricBox('QUEUED', pending, const Color(0xFF38BDF8)),
                    const SizedBox(width: 10),
                    _metricBox('FAILED', failed, const Color(0xFFF43F5E)),
                  ],
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton.icon(
                    onPressed: _busy ? null : _toggleService,
                    icon: Icon(running ? Icons.pause_circle_outline : Icons.play_circle_outline),
                    label: Text(
                      running ? 'PAUSE 24/7 SYNC SERVICE' : 'START 24/7 SYNC SERVICE',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: running ? Colors.amber.shade700 : const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 16),

          if (!smsOk || !battOk || (widget.session.allowsBank && !notifOk))
            InkWell(
              onTap: () => setState(() => _tabIndex = 2),
              borderRadius: BorderRadius.circular(16),
              child: Container(
                padding: const EdgeInsets.all(14),
                margin: const EdgeInsets.only(bottom: 16),
                decoration: BoxDecoration(
                  color: Colors.amber.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: Colors.amber.withOpacity(0.45)),
                ),
                child: const Row(
                  children: [
                    Icon(Icons.warning_amber_rounded, color: Colors.amber),
                    SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'Finish 24/7 Setup permissions (SMS, Bank Notifications & Battery) so Android never misses a payment!',
                        style: TextStyle(color: Colors.amberAccent, fontSize: 12),
                      ),
                    ),
                    Icon(Icons.chevron_right, color: Colors.amber),
                  ],
                ),
              ),
            ),

          // Active Channels (Strictly Gated by Plan + eZ Cash Source Mode!)
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: const Color(0xFF141229),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: Colors.white12),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'DEVICE SYNC CHANNELS (${widget.session.allowsEzCash && widget.session.allowsBank ? 'EZ CASH + BANK' : widget.session.allowsBank ? 'BANK TRANSFER ONLY' : widget.session.allowsEzCash ? 'EZ CASH ONLY' : 'SHARED CLOUD FEED'})',
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: Colors.white54),
                ),
                const SizedBox(height: 8),
                if (widget.session.allowsEzCash) ...[
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Dialog eZ Cash SMS', style: TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: const Text(
                      'Captures incoming eZ Cash RN alerts on this SIM permanently',
                      style: TextStyle(fontSize: 11, color: Colors.white54),
                    ),
                    value: widget.session.enabledEzcash,
                    activeColor: const Color(0xFF10B981),
                    onChanged: (v) => _updateToggle(ezcash: v),
                  ),
                ],
                if (widget.session.allowsEzCash && widget.session.allowsBank)
                  const Divider(color: Colors.white10),
                if (widget.session.allowsBank) ...[
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('All Sri Lankan Banks', style: TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: const Text(
                      'BOC, ComBank, Sampath, HNB, People\'s, NDB, FriMi & 12 more',
                      style: TextStyle(fontSize: 11, color: Colors.white54),
                    ),
                    value: widget.session.enabledBank,
                    activeColor: const Color(0xFF38BDF8),
                    onChanged: (v) => _updateToggle(bank: v),
                  ),
                ],
                if (widget.session.isSharedEzCashWithBank) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFF38BDF8).withOpacity(0.12),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF38BDF8).withOpacity(0.35)),
                    ),
                    child: const Text(
                      'eZ Cash is already connected via Shadow Store\'s shared gateway. This phone only syncs your Bank Transfers.',
                      style: TextStyle(fontSize: 11, color: Color(0xFF7DD3FC), height: 1.35),
                    ),
                  ),
                ],
                if (!widget.session.allowsEzCash && !widget.session.allowsBank) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFF10B981).withOpacity(0.12),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF10B981).withOpacity(0.35)),
                    ),
                    child: const Text(
                      'Your eZ Cash plan uses Shadow Store\'s shared gateway directly — no phone syncing is required! Manage & verify payments in your Web Partner Portal.',
                      style: TextStyle(fontSize: 12, color: Color(0xFF6EE7B7), height: 1.4),
                    ),
                  ),
                ],
              ],
            ),
          ),

          const SizedBox(height: 16),

          // Quick Actions
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _busy ? null : _syncNow,
                  icon: const Icon(Icons.sync_rounded, size: 18),
                  label: const Text('Sync Queue Now'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF38BDF8),
                    side: const BorderSide(color: Color(0xFF38BDF8)),
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _busy ? null : _scanInbox,
                  icon: const Icon(Icons.mark_email_read_outlined, size: 18),
                  label: const Text('Scan Missed SMS'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF34D399),
                    side: const BorderSide(color: Color(0xFF34D399)),
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _metricBox(String label, String value, Color accent) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: BoxDecoration(
          color: const Color(0xFF0B0A14),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Colors.white10),
        ),
        child: Column(
          children: [
            Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: accent)),
            const SizedBox(height: 4),
            Text(label, style: const TextStyle(fontSize: 10, color: Colors.white54, fontWeight: FontWeight.w700)),
          ],
        ),
      ),
    );
  }
}
