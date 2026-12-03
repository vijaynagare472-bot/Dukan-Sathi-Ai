import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_state.dart';

class CustomersScreen extends StatefulWidget {
  const CustomersScreen({super.key});

  @override
  State<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends State<CustomersScreen> {
  List<dynamic> _customers = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await context.read<AppState>().api.get('/customers');
    setState(() {
      _customers = res as List;
      _loading = false;
    });
  }

  Future<void> _add() async {
    final state = context.read<AppState>();
    final name = TextEditingController();
    final mobile = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(state.t('addCustomer')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: name, decoration: InputDecoration(labelText: state.t('name'))),
            TextField(controller: mobile, decoration: InputDecoration(labelText: 'मोबाइल'), keyboardType: TextInputType.phone),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(state.t('cancel'))),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(state.t('save'))),
        ],
      ),
    );
    if (ok != true || name.text.isEmpty) return;
    if (!mounted) return;
    try {
      await context.read<AppState>().api.post('/customers', {
        'name': name.text.trim(),
        'mobile': mobile.text.trim().isEmpty ? null : mobile.text.trim(),
      });
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    return Scaffold(
      appBar: AppBar(title: Text(state.t('customers'))),
      floatingActionButton: FloatingActionButton(onPressed: _add, child: const Icon(Icons.add)),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.builder(
                itemCount: _customers.length,
                itemBuilder: (_, i) {
                  final c = _customers[i];
                  final dues = (c['creditBalance'] as num?) ?? 0;
                  return Card(
                    child: ListTile(
                      leading: CircleAvatar(child: Text((c['name'] ?? '?')[0].toUpperCase())),
                      title: Text(c['name'] ?? ''),
                      subtitle: Text(c['mobile'] ?? ''),
                      trailing: dues > 0
                          ? Text('₹$dues', style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.bold))
                          : const Icon(Icons.check_circle, color: Colors.green),
                    ),
                  );
                },
              ),
            ),
    );
  }
}
