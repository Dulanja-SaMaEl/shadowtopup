import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../services/gateway_api.dart';

class FeedScreen extends StatefulWidget {
  const FeedScreen({super.key});

  @override
  State<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends State<FeedScreen> {
  List<SyncLogItem> _logs = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final items = await GatewayBridge.getSyncLogs(limit: 120);
    if (mounted) {
      setState(() {
        _logs = items;
        _loading = false;
      });
    }
  }

  Future<void> _clear() async {
    await GatewayBridge.clearLogs();
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)));
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Recent Captured Alerts (${_logs.length})',
                style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w700, fontSize: 13),
              ),
              TextButton.icon(
                onPressed: _logs.isEmpty ? null : _clear,
                icon: const Icon(Icons.delete_outline, size: 16),
                label: const Text('Clear'),
              ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: _logs.isEmpty
                ? ListView(
                    children: const [
                      SizedBox(height: 120),
                      Icon(Icons.inbox_outlined, size: 48, color: Colors.white24),
                      SizedBox(height: 12),
                      Center(
                        child: Text(
                          'No SMS or bank alerts captured yet.\nIncoming payments will appear here in real time.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.white54, fontSize: 13),
                        ),
                      ),
                    ],
                  )
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: _logs.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (_, i) {
                      final item = _logs[i];
                      final dt = DateTime.fromMillisecondsSinceEpoch(item.createdAtMs);
                      final timeStr = DateFormat('dd MMM · hh:mm a').format(dt);
                      final color = item.status == 'synced'
                          ? const Color(0xFF34D399)
                          : item.status == 'duplicate'
                              ? const Color(0xFF38BDF8)
                              : item.status == 'pending'
                                  ? Colors.amber
                                  : Colors.white38;

                      return Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFF141229),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: Colors.white12),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  item.bankName?.isNotEmpty == true ? item.bankName! : item.sender,
                                  style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: color.withOpacity(0.15),
                                    borderRadius: BorderRadius.circular(20),
                                    border: Border.all(color: color.withOpacity(0.5)),
                                  ),
                                  child: Text(
                                    item.status.toUpperCase(),
                                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: color),
                                  ),
                                ),
                              ],
                            ),
                            if (item.amount != null && item.amount! > 0) ...[
                              const SizedBox(height: 6),
                              Text(
                                'LKR ${item.amount!.toStringAsFixed(2)}${item.reference != null ? '  ·  ${item.reference}' : ''}',
                                style: const TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w900,
                                  color: Color(0xFF34D399),
                                ),
                              ),
                            ],
                            const SizedBox(height: 6),
                            Text(
                              item.message,
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 11, color: Colors.white60),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '$timeStr · via ${item.sourceChannel.toUpperCase()}',
                              style: const TextStyle(fontSize: 10, color: Colors.white38),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ),
      ],
    );
  }
}
