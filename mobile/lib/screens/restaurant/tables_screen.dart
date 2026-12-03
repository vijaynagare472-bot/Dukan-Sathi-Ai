import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../providers/app_state.dart';

class TablesScreen extends StatefulWidget {
  const TablesScreen({super.key});

  @override
  State<TablesScreen> createState() => _TablesScreenState();
}

class _TablesScreenState extends State<TablesScreen> {
  List<dynamic> _tables = [];
  List<dynamic> _openKots = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = context.read<AppState>().api;
    final tables = await api.get('/restaurant/tables');
    final kots = await api.get('/restaurant/kots/open');
    setState(() {
      _tables = tables as List;
      _openKots = kots as List;
      _loading = false;
    });
  }

  Future<void> _addTable() async {
    final state = context.read<AppState>();
    final name = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('नई टेबल'),
        content: TextField(controller: name, decoration: const InputDecoration(labelText: 'टेबल का नाम')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(state.t('cancel'))),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(state.t('save'))),
        ],
      ),
    );
    if (ok != true || name.text.isEmpty) return;
    if (!mounted) return;
    await context.read<AppState>().api.post('/restaurant/tables', {'name': name.text.trim()});
    await _load();
  }

  void _openKotDetail(Map<String, dynamic> kot) {
    showModalBottomSheet(
      context: context,
      builder: (_) => SafeArea(
        child: ListView(
          children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text('${kot['kotNumber'] ?? ''} • ₹${kot['total']}', style: Theme.of(context).textTheme.titleMedium),
            ),
            ...((kot['items'] as List?) ?? []).map((it) => ListTile(
                  title: Text(it['productName'] ?? ''),
                  trailing: Text('× ${it['quantity']}'),
                )),
            Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton.icon(
                icon: const Icon(Icons.check),
                label: Text(context.read<AppState>().t('closeBill')),
                onPressed: () async {
                  final api = context.read<AppState>().api;
                  Navigator.pop(context);
                  try {
                    await api.post('/restaurant/kots/${kot['id']}/close', {'method': 'CASH'});
                    await _load();
                  } catch (e) {
                    if (!mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: Text(state.t('restaurant')),
          bottom: const TabBar(tabs: [Tab(text: 'टेबल्स'), Tab(text: 'KOT')]),
        ),
        floatingActionButton: FloatingActionButton(onPressed: _addTable, child: const Icon(Icons.add)),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : TabBarView(
                children: [
                  RefreshIndicator(
                    onRefresh: _load,
                    child: GridView.builder(
                      padding: const EdgeInsets.all(16),
                      gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                        maxCrossAxisExtent: 160, childAspectRatio: 1.4, crossAxisSpacing: 12, mainAxisSpacing: 12,
                      ),
                      itemCount: _tables.length,
                      itemBuilder: (_, i) {
                        final t = _tables[i];
                        final kotsHere = _openKots.where((k) => k['tableId'] == t['id']).toList();
                        final busy = kotsHere.isNotEmpty;
                        return Card(
                          color: busy ? Colors.orange.shade100 : null,
                          child: InkWell(
                            borderRadius: BorderRadius.circular(14),
                            onTap: busy ? () => _openKotDetail((kotsHere.first as Map).cast<String, dynamic>()) : null,
                            child: Center(
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(busy ? Icons.event_seat : Icons.table_restaurant, size: 30),
                                  const SizedBox(height: 6),
                                  Text(t['name'] ?? '', style: const TextStyle(fontWeight: FontWeight.bold)),
                                  if (busy) Text('${kotsHere.length} KOT', style: const TextStyle(fontSize: 12)),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  RefreshIndicator(
                    onRefresh: _load,
                    child: _openKots.isEmpty
                        ? ListView(children: const [Padding(padding: EdgeInsets.all(32), child: Center(child: Text('कोई खुला KOT नहीं')))])
                        : ListView.builder(
                            itemCount: _openKots.length,
                            itemBuilder: (_, i) {
                              final k = (_openKots[i] as Map).cast<String, dynamic>();
                              return Card(
                                child: ListTile(
                                  title: Text(k['kotNumber'] ?? ''),
                                  subtitle: Text('₹${k['total']} • ${(k['orderType'] ?? '').toLowerCase()}'),
                                  trailing: const Icon(Icons.chevron_right),
                                  onTap: () => _openKotDetail(k),
                                ),
                              );
                            },
                          ),
                  ),
                ],
              ),
      ),
    );
  }
}
