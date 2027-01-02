import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ShadowPaySession {
  final String serverUrl;
  final String email;
  final String deviceId;
  final String deviceToken;
  final String deviceSecret;
  final String merchantId;
  final String merchantName;
  final String planChannels; // 'ezcash_only' | 'bank_only' | 'both'
  final String sourceMode; // 'shared_site_feed' | 'sms_forwarder'
  final String? ezcashNumber;
  final bool allowedEzcash;
  final bool allowedBank;
  final bool enabledEzcash;
  final bool enabledBank;

  ShadowPaySession({
    required this.serverUrl,
    required this.email,
    required this.deviceId,
    required this.deviceToken,
    required this.deviceSecret,
    required this.merchantId,
    required this.merchantName,
    required this.planChannels,
    required this.sourceMode,
    this.ezcashNumber,
    required this.allowedEzcash,
    required this.allowedBank,
    required this.enabledEzcash,
    required this.enabledBank,
  });

  bool get allowsEzCash => allowedEzcash;
  bool get allowsBank => allowedBank;
  bool get isSharedEzCashWithBank => planChannels == 'both' && sourceMode == 'shared_site_feed';

  String get serviceDisplayName {
    if (planChannels == 'bank_only') return 'Online Bank Transfers Only';
    if (planChannels == 'ezcash_only') {
      return sourceMode == 'shared_site_feed'
          ? 'Dialog eZ Cash (Shared Gateway)'
          : 'Dialog eZ Cash Only (Own SIM)';
    }
    return isSharedEzCashWithBank
        ? 'Shared eZ Cash + Online Bank Transfers'
        : 'Dialog eZ Cash + Online Bank Transfers';
  }

  Map<String, dynamic> toJson() => {
        'serverUrl': serverUrl,
        'email': email,
        'deviceId': deviceId,
        'deviceToken': deviceToken,
        'deviceSecret': deviceSecret,
        'merchantId': merchantId,
        'merchantName': merchantName,
        'planChannels': planChannels,
        'sourceMode': sourceMode,
        'ezcashNumber': ezcashNumber,
        'allowedEzcash': allowedEzcash,
        'allowedBank': allowedBank,
        'enabledEzcash': enabledEzcash,
        'enabledBank': enabledBank,
      };

  factory ShadowPaySession.fromJson(Map<String, dynamic> json) {
    final plan = (json['planChannels'] ?? 'both').toString();
    final mode = (json['sourceMode'] ?? 'sms_forwarder').toString();
    final mid = (json['merchantId'] ?? '').toString();
    final isMaster = mid == '00000000-0000-0000-0000-000000000001';
    final fallbackAllowedEz = isMaster || (plan != 'bank_only' && mode != 'shared_site_feed');
    final fallbackAllowedBank = isMaster || plan != 'ezcash_only';
    return ShadowPaySession(
      serverUrl: (json['serverUrl'] ?? 'https://www.shadowstorelk.com').toString(),
      email: (json['email'] ?? '').toString(),
      deviceId: (json['deviceId'] ?? '').toString(),
      deviceToken: (json['deviceToken'] ?? '').toString(),
      deviceSecret: (json['deviceSecret'] ?? '').toString(),
      merchantId: mid,
      merchantName: (json['merchantName'] ?? 'ShadowPay Client').toString(),
      planChannels: plan,
      sourceMode: mode,
      ezcashNumber: json['ezcashNumber']?.toString(),
      allowedEzcash: json['allowedEzcash'] is bool ? json['allowedEzcash'] as bool : fallbackAllowedEz,
      allowedBank: json['allowedBank'] is bool ? json['allowedBank'] as bool : fallbackAllowedBank,
      enabledEzcash: json['enabledEzcash'] != false,
      enabledBank: json['enabledBank'] != false,
    );
  }
}

class SyncLogItem {
  final int id;
  final String sender;
  final String message;
  final String sourceChannel;
  final String status; // 'pending' | 'synced' | 'duplicate' | 'ignored' | 'failed'
  final String? kind;
  final String? bankName;
  final double? amount;
  final String? reference;
  final int createdAtMs;

  SyncLogItem({
    required this.id,
    required this.sender,
    required this.message,
    required this.sourceChannel,
    required this.status,
    this.kind,
    this.bankName,
    this.amount,
    this.reference,
    required this.createdAtMs,
  });

  factory SyncLogItem.fromMap(Map<dynamic, dynamic> map) => SyncLogItem(
        id: (map['id'] as num?)?.toInt() ?? 0,
        sender: (map['sender'] ?? '').toString(),
        message: (map['message'] ?? '').toString(),
        sourceChannel: (map['source_channel'] ?? 'sms').toString(),
        status: (map['status'] ?? 'pending').toString(),
        kind: map['kind']?.toString(),
        bankName: map['bank_name']?.toString(),
        amount: (map['amount'] as num?)?.toDouble(),
        reference: map['reference']?.toString(),
        createdAtMs: (map['created_at_ms'] as num?)?.toInt() ?? DateTime.now().millisecondsSinceEpoch,
      );
}

class GatewayBridge {
  static const _channel = MethodChannel('com.shadowstorelk.shadowpay/engine');
  static const _sessionKey = 'shadowpay_session_v1';

  static Future<ShadowPaySession?> loadSession() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_sessionKey);
    if (raw == null || raw.isEmpty) return null;
    try {
      return ShadowPaySession.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  static Future<void> saveSession(ShadowPaySession session, {bool syncToggles = false}) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_sessionKey, jsonEncode(session.toJson()));
    await syncNativeConfig(session, syncToggles: syncToggles);
  }

  static Future<void> clearSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_sessionKey);
    try {
      await _channel.invokeMethod('stopService');
      await _channel.invokeMethod('clearConfig');
    } catch (_) {}
  }

  static Future<Map<String, dynamic>> login({
    required String serverUrl,
    required String email,
    required String password,
    String? merchantId,
  }) async {
    final cleanBase = serverUrl.trim().replaceAll(RegExp(r'/$'), '');
    Map<String, dynamic> deviceMeta = {};
    try {
      final rawMeta = await _channel.invokeMethod('getDeviceInfo');
      if (rawMeta is Map) {
        deviceMeta = Map<String, dynamic>.from(rawMeta);
      }
    } catch (_) {}

    final res = await http
        .post(
          Uri.parse('$cleanBase/api/v1/gateway/auth/login'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'email': email.trim(),
            'password': password,
            if (merchantId != null && merchantId.isNotEmpty) 'merchant_id': merchantId,
            'device_name': deviceMeta['device_name'] ?? 'Android Phone',
            'device_model': deviceMeta['device_model'] ?? 'Android',
            'android_version': deviceMeta['android_version'] ?? '',
            'app_version': '1.0.2',
          }),
        )
        .timeout(const Duration(seconds: 20));

    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200 || body['success'] != true) {
      throw Exception(body['message'] ?? 'Login failed (${res.statusCode})');
    }

    final dev = body['device'] as Map<String, dynamic>;
    final merch = body['merchant'] as Map<String, dynamic>;
    final allowedEz = dev['allowed_ezcash'] is bool
        ? dev['allowed_ezcash'] as bool
        : (dev['enabled_ezcash'] != false);
    final allowedBk = dev['allowed_bank'] is bool
        ? dev['allowed_bank'] as bool
        : (dev['enabled_bank'] != false);

    final session = ShadowPaySession(
      serverUrl: cleanBase,
      email: email.trim().toLowerCase(),
      deviceId: dev['id'].toString(),
      deviceToken: dev['device_token'].toString(),
      deviceSecret: dev['device_secret'].toString(),
      merchantId: merch['id'].toString(),
      merchantName: merch['name'].toString(),
      planChannels: (merch['plan_channels'] ?? 'both').toString(),
      sourceMode: (merch['source_mode'] ?? 'sms_forwarder').toString(),
      ezcashNumber: merch['ezcash_number']?.toString(),
      allowedEzcash: allowedEz,
      allowedBank: allowedBk,
      enabledEzcash: allowedEz && dev['enabled_ezcash'] != false,
      enabledBank: allowedBk && dev['enabled_bank'] != false,
    );

    await saveSession(session);
    return {'session': session, 'raw': body};
  }

  static Future<void> syncNativeConfig(ShadowPaySession session, {bool syncToggles = false}) async {
    try {
      await _channel.invokeMethod('saveConfig', {
        'serverUrl': session.serverUrl,
        'deviceToken': session.deviceToken,
        'deviceSecret': session.deviceSecret,
        'merchantName': session.merchantName,
        'planChannels': session.planChannels,
        'sourceMode': session.sourceMode,
        'allowedEzcash': session.allowedEzcash,
        'allowedBank': session.allowedBank,
        'enabledEzcash': session.enabledEzcash && session.allowsEzCash,
        'enabledBank': session.enabledBank && session.allowsBank,
        'syncToggles': syncToggles,
      });
    } catch (_) {}
  }

  /// Pulls the latest plan_channels, source_mode, allowed channels, and revoke/delete status from Web!
  static Future<Map<String, dynamic>?> refreshPlanFromServer(ShadowPaySession current) async {
    try {
      final raw = await _channel.invokeMethod('refreshFromServer');
      if (raw is! Map) return null;
      final data = Map<String, dynamic>.from(raw);

      if (data['deleted'] == true || data['is_revoked'] == true) {
        return {
          'revokedOrDeleted': true,
          'message': (data['message'] ?? 'Device access was removed by Admin.').toString(),
        };
      }

      if (data['success'] == true) {
        final updated = ShadowPaySession(
          serverUrl: current.serverUrl,
          email: current.email,
          deviceId: current.deviceId,
          deviceToken: current.deviceToken,
          deviceSecret: current.deviceSecret,
          merchantId: current.merchantId,
          merchantName: (data['merchantName'] ?? current.merchantName).toString(),
          planChannels: (data['planChannels'] ?? current.planChannels).toString(),
          sourceMode: (data['sourceMode'] ?? current.sourceMode).toString(),
          ezcashNumber: data['ezcashNumber']?.toString().isNotEmpty == true
              ? data['ezcashNumber'].toString()
              : current.ezcashNumber,
          allowedEzcash: data['allowedEzcash'] is bool ? data['allowedEzcash'] as bool : current.allowedEzcash,
          allowedBank: data['allowedBank'] is bool ? data['allowedBank'] as bool : current.allowedBank,
          enabledEzcash: data['enabledEzcash'] is bool ? data['enabledEzcash'] as bool : current.enabledEzcash,
          enabledBank: data['enabledBank'] is bool ? data['enabledBank'] as bool : current.enabledBank,
        );
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString(_sessionKey, jsonEncode(updated.toJson()));
        return {
          'revokedOrDeleted': false,
          'isActive': data['isActive'] != false,
          'session': updated,
        };
      }
    } catch (_) {}
    return null;
  }

  static Future<bool> startForegroundService() async {
    try {
      final res = await _channel.invokeMethod('startService');
      return res == true;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> stopForegroundService() async {
    try {
      final res = await _channel.invokeMethod('stopService');
      return res == true;
    } catch (_) {
      return false;
    }
  }

  static Future<Map<String, dynamic>> getEngineStatus() async {
    try {
      final raw = await _channel.invokeMethod('getStatus');
      if (raw is Map) return Map<String, dynamic>.from(raw);
    } catch (_) {}
    return {
      'serviceRunning': false,
      'smsPermission': false,
      'notificationAccess': false,
      'batteryOptimizationIgnored': false,
      'pendingCount': 0,
      'syncedCount': 0,
      'failedCount': 0,
      'batteryPercent': 0,
      'isCharging': false,
    };
  }

  static Future<List<SyncLogItem>> getSyncLogs({int limit = 100}) async {
    try {
      final raw = await _channel.invokeMethod('getLogs', {'limit': limit});
      if (raw is List) {
        return raw.whereType<Map>().map((m) => SyncLogItem.fromMap(m)).toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<String> triggerSyncNow() async {
    try {
      final res = await _channel.invokeMethod('syncNow');
      return (res ?? 'Sync triggered').toString();
    } catch (e) {
      return 'Sync error: $e';
    }
  }

  static Future<String> scanRecentSmsInbox() async {
    try {
      final res = await _channel.invokeMethod('scanInbox');
      return (res ?? 'Inbox scanned').toString();
    } catch (e) {
      return 'Scan error: $e';
    }
  }

  static Future<void> requestSmsPermission() async {
    try {
      await _channel.invokeMethod('requestSmsPermission');
    } catch (_) {}
  }

  static Future<void> openNotificationListenerSettings() async {
    try {
      await _channel.invokeMethod('openNotificationSettings');
    } catch (_) {}
  }

  static Future<void> requestIgnoreBatteryOptimizations() async {
    try {
      await _channel.invokeMethod('requestBatteryOptimization');
    } catch (_) {}
  }

  static Future<void> clearLogs() async {
    try {
      await _channel.invokeMethod('clearLogs');
    } catch (_) {}
  }
}
