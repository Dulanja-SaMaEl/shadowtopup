import 'package:flutter/material.dart';
import '../services/gateway_api.dart';

class SetupWizardScreen extends StatelessWidget {
  final Map<String, dynamic> status;
  final Future<void> Function() onRefresh;

  const SetupWizardScreen({
    super.key,
    required this.status,
    required this.onRefresh,
  });

  @override
  Widget build(BuildContext context) {
    final smsOk = status['smsPermission'] == true;
    final notifOk = status['notificationAccess'] == true;
    final battOk = status['batteryOptimizationIgnored'] == true;

    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            '24/7 Reliability Setup Wizard',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: Colors.white),
          ),
          const SizedBox(height: 6),
          const Text(
            'Complete all 4 steps so Xiaomi / Samsung / Vivo / Oppo Android phones never kill ShadowPay LK in the background.',
            style: TextStyle(fontSize: 12, color: Colors.white60, height: 1.4),
          ),
          const SizedBox(height: 18),
          _stepCard(
            step: '1',
            title: 'Allow SMS Read & Receive',
            subtitle: 'Required to capture Dialog eZ Cash and official bank SMS credits instantly (personal phone numbers are automatically ignored).',
            done: smsOk,
            buttonText: smsOk ? 'Granted' : 'Grant SMS Permission',
            onPressed: () async {
              await GatewayBridge.requestSmsPermission();
              await Future.delayed(const Duration(milliseconds: 600));
              await onRefresh();
            },
          ),
          const SizedBox(height: 12),
          _stepCard(
            step: '2',
            title: 'Enable Bank Notification Access',
            subtitle: 'Recommended for BOC SmartPay, ComBank Digital, Sampath Vishwa, HNB Solo, FriMi & Genie push alerts.',
            done: notifOk,
            buttonText: notifOk ? 'Enabled' : 'Open Notification Access',
            onPressed: () async {
              await GatewayBridge.openNotificationListenerSettings();
            },
          ),
          const SizedBox(height: 12),
          _stepCard(
            step: '3',
            title: 'Ignore Battery Optimization',
            subtitle: 'Prevents Android Doze mode from sleeping ShadowPay LK when screen is off overnight.',
            done: battOk,
            buttonText: battOk ? 'Unrestricted' : 'Disable Battery Limits',
            onPressed: () async {
              await GatewayBridge.requestIgnoreBatteryOptimizations();
              await Future.delayed(const Duration(milliseconds: 600));
              await onRefresh();
            },
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFF141229),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: Colors.white12),
            ),
            child: const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '4. Lock App in Recents + Enable Autostart',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Colors.white),
                ),
                SizedBox(height: 6),
                Text(
                  '• Open Android Recent Apps, tap the ShadowPay LK icon, and select "Lock".\n'
                  '• On Xiaomi / Vivo / Oppo / Huawei: Open App Info → Battery → "No Restrictions" & enable "Autostart".',
                  style: TextStyle(fontSize: 12, color: Colors.white60, height: 1.5),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _stepCard({
    required String step,
    required String title,
    required String subtitle,
    required bool done,
    required String buttonText,
    required VoidCallback onPressed,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFF141229),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: done ? const Color(0xFF10B981).withOpacity(0.5) : Colors.white12,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CircleAvatar(
                radius: 14,
                backgroundColor: done ? const Color(0xFF10B981) : const Color(0xFF8B5CF6),
                child: done
                    ? const Icon(Icons.check, size: 16, color: Colors.white)
                    : Text(step, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 12, color: Colors.white)),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Colors.white)),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(subtitle, style: const TextStyle(fontSize: 12, color: Colors.white60, height: 1.4)),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              onPressed: onPressed,
              style: ElevatedButton.styleFrom(
                backgroundColor: done ? Colors.white10 : const Color(0xFF8B5CF6),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: Text(buttonText, style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
          ),
        ],
      ),
    );
  }
}
