import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_state.dart';

const _categories = [
  ('SHOP_RENT', 'दुकान का किराया'),
  ('ELECTRICITY', 'बिजली बिल'),
  ('STAFF_SALARY', 'सैलरी'),
  ('TRANSPORT', 'ढुलाई'),
  ('MAINTENANCE', 'मरम्मत'),
  ('RAW_MATERIAL', 'कच्चा माल'),
  ('FOOD', 'खाना'),
  ('MARKETING', 'मार्केटिंग'),
  ('INTERNET', 'इंटरनेट'),
  ('OTHER', 'अन्य'),
];

class ExpensesScreen extends StatefulWidget {
  const ExpensesScreen({super.key});

  @override
  State<ExpensesScreen> createState() => _ExpensesScreenState();
}

class _ExpensesScreenState extends State<ExpensesScreen> {
  List<dynamic> _expenses = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await context.read<AppState>().api.get('/expenses');
    setState(() {
      _expenses = res as List;
      _loading = false;
    });
  }

  Future<void> _add() async {
    final state = context.read<AppState>();
    final amount = TextEditingController();
    final desc = TextEditingController();
    var category = 'OTHER';
    var method = 'CASH';
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => StatefulBuilder(
        builder: (context, setSheet) => Padding(
          padding: EdgeInsets.only(
            left: 16, right: 16, top: 16,
            bottom: MediaQuery.of(context).viewInsets.bottom + 16,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(state.t('addExpense'), style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 12),
              TextField(controller: amount, decoration: InputDecoration(labelText: state.t('amount')), keyboardType: TextInputType.number),
              const SizedBox(height: 8),
              TextField(controller: desc, decoration: InputDecoration(labelText: 'विवरण')),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: category,
                items: _categories.map((c) => DropdownMenuItem(value: c.$1, child: Text(c.$2))).toList(),
                onChanged: (v) => setSheet(() => category = v!),
                decoration: const InputDecoration(labelText: 'श्रेणी'),
              ),
              const SizedBox(height: 8),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'CASH', label: Text('नकद')),
                  ButtonSegment(value: 'UPI', label: Text('UPI')),
                  ButtonSegment(value: 'CARD', label: Text('कार्ड')),
                ],
                selected: {method},
                onSelectionChanged: (s) => setSheet(() => method = s.first),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: Text(state.t('save')),
              ),
            ],
          ),
        ),
      ),
    );
    if (ok != true || double.tryParse(amount.text) == null) return;
    if (!mounted) return;
    try {
      final now = DateTime.now();
      await context.read<AppState>().api.post('/expenses', {
        'category': category,
        'amount': double.parse(amount.text),
        'description': desc.text.isEmpty ? null : desc.text,
        'paidVia': method,
        'expenseDate': now.toIso8601String().substring(0, 10),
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
      appBar: AppBar(title: Text(state.t('expenses'))),
      floatingActionButton: FloatingActionButton(onPressed: _add, child: const Icon(Icons.add)),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.builder(
                itemCount: _expenses.length,
                itemBuilder: (_, i) {
                  final e = _expenses[i];
                  final cat = _categories.firstWhere((c) => c.$1 == e['category'], orElse: () => ('OTHER', e['category'] as String));
                  return Card(
                    child: ListTile(
                      leading: const Icon(Icons.arrow_outward, color: Colors.red),
                      title: Text(cat.$2),
                      subtitle: Text(e['description'] ?? ''),
                      trailing: Text('₹${e['amount']}', style: const TextStyle(fontWeight: FontWeight.bold)),
                    ),
                  );
                },
              ),
            ),
    );
  }
}
