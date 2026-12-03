import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_state.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _offline = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final state = context.read<AppState>();
    try {
      final res = await state.api.get('/businesses/dashboard');
      setState(() {
        _data = (res as Map).cast<String, dynamic>();
        _offline = false;
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _offline = true;
        _loading = false;
      });
    }
  }

  String _money(num? v) => '₹${(v ?? 0).toStringAsFixed(v == null || v % 1 == 0 ? 0 : 2)}';

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    final today = _data?['today'] as Map<String, dynamic>?;
    final month = _data?['month'] as Map<String, dynamic>?;
    final pending = _data?['pending'] as Map<String, dynamic>?;
    final lowStock = (_data?['lowStockProducts'] as List?) ?? [];

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Text(state.t('appName'), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
              const Spacer(),
              if (_offline)
                Chip(
                  avatar: Icon(Icons.cloud_off, size: 16, color: Theme.of(context).colorScheme.error),
                  label: Text(state.t('offline'), style: const TextStyle(fontSize: 12)),
                  visualDensity: VisualDensity.compact,
                ),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading)
            const Padding(padding: EdgeInsets.all(48), child: Center(child: CircularProgressIndicator())),
          if (!_loading) ...[
            Text(state.t('todaySales'), style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 8),
            Row(
              children: [
                _StatCard(label: state.t('todaySales'), value: _money(today?['sales'] as num?), icon: Icons.currency_rupee, wide: true),
                const SizedBox(width: 12),
                _StatCard(label: state.t('todayOrders'), value: '${today?['orders'] ?? 0}', icon: Icons.receipt, wide: true),
              ],
            ),
            const SizedBox(height: 12),
            _StatCard(label: state.t('todayProfit'), value: _money(today?['grossProfit'] as num?), icon: Icons.trending_up),
            const SizedBox(height: 16),
            Text(state.t('monthProfit'), style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 8),
            _StatCard(label: state.t('monthSales'), value: _money(month?['sales'] as num?), icon: Icons.calendar_month),
            const SizedBox(height: 8),
            _StatCard(label: state.t('monthExpenses'), value: _money(month?['expenses'] as num?), icon: Icons.money_off),
            const SizedBox(height: 8),
            _StatCard(
              label: state.t('netProfit'),
              value: _money(month?['netOperatingProfit'] as num?),
              icon: Icons.savings,
              highlight: (month?['netOperatingProfit'] as num? ?? 0) >= 0,
            ),
            const SizedBox(height: 16),
            _StatCard(label: state.t('pendingDues'), value: _money((pending?['customerDues'] ?? 0) as num?), icon: Icons.hourglass_bottom),
            const SizedBox(height: 16),
            if (lowStock.isNotEmpty) ...[
              Text('${state.t('lowStock')} (${lowStock.length})', style: Theme.of(context).textTheme.titleSmall),
              const SizedBox(height: 8),
              ...lowStock.take(5).map((p) => Card(
                    child: ListTile(
                      dense: true,
                      leading: const Icon(Icons.warning_amber_rounded, color: Colors.orange),
                      title: Text(p['name'] ?? ''),
                      trailing: Text('Stock: ${p['stockQty']}'),
                    ),
                  )),
            ],
          ],
        ],
      ),
    );
  }
}

class _StatCard extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  final bool wide;
  final bool highlight;

  const _StatCard({required this.label, required this.value, required this.icon, this.wide = false, this.highlight = true});

  @override
  Widget build(BuildContext context) {
    final card = Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Icon(icon, size: 28, color: Theme.of(context).colorScheme.primary),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: Theme.of(context).textTheme.bodySmall),
                  Text(
                    value,
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: highlight ? null : Theme.of(context).colorScheme.error,
                        ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
    return wide ? Expanded(child: card) : card;
  }
}
