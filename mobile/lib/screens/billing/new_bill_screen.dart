import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../providers/app_state.dart';

class _BillItem {
  final Map<String, dynamic> product;
  double qty;
  _BillItem(this.product, this.qty);

  String get id => product['id'] as String;
  String get name => product['name'] as String;
  double get price => (product['sellingPrice'] as num).toDouble();
  double get lineTotal => price * qty;
}

class NewBillScreen extends StatefulWidget {
  const NewBillScreen({super.key});

  @override
  State<NewBillScreen> createState() => _NewBillScreenState();
}

class _NewBillScreenState extends State<NewBillScreen> {
  List<dynamic> _products = [];
  final List<_BillItem> _cart = [];
  String _method = 'CASH';
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await context.read<AppState>().api.get('/products', {'take': '200'});
    setState(() {
      _products = (res as List);
      _loading = false;
    });
  }

  double get _total => _cart.fold(0, (s, i) => s + i.lineTotal);

  Future<void> _pickProduct() async {
    final selected = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      builder: (_) => SafeArea(
        child: ListView(
          children: _products.map<Widget>((p) {
            return ListTile(
              title: Text(p['name'] ?? ''),
              subtitle: Text('₹${p['sellingPrice']}  •  Stock: ${p['stockQty']}'),
              onTap: () => Navigator.pop(context, p),
            );
          }).toList(),
        ),
      ),
    );
    if (selected == null) return;
    final existing = _cart.where((i) => i.id == selected['id']).toList();
    if (existing.isNotEmpty) {
      setState(() => existing.first.qty += 1);
    } else {
      setState(() => _cart.add(_BillItem(selected, 1)));
    }
  }

  Future<void> _save() async {
    final state = context.read<AppState>();
    if (_cart.isEmpty) return;
    try {
      await state.api.post('/sales', {
        'items': _cart.map((i) => {'productId': i.id, 'quantity': i.qty}).toList(),
        'paymentMethod': _method,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${state.t('newBill')}: ₹$_total ✓')));
      setState(_cart.clear);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    return Scaffold(
      appBar: AppBar(title: Text(state.t('newBill'))),
      floatingActionButton: FloatingActionButton(
        onPressed: _pickProduct,
        child: const Icon(Icons.add_shopping_cart),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SegmentedButton<String>(
                segments: [
                  ButtonSegment(value: 'CASH', label: Text(state.t('payCash'))),
                  ButtonSegment(value: 'UPI', label: Text(state.t('payUpi'))),
                  ButtonSegment(value: 'CARD', label: Text(state.t('payCard'))),
                  ButtonSegment(value: 'CREDIT', label: Text(state.t('payCredit'))),
                ],
                selected: {_method},
                onSelectionChanged: (s) => setState(() => _method = s.first),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Text('${state.t('total')}: ', style: Theme.of(context).textTheme.titleMedium),
                  Text('₹$_total', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
                  const Spacer(),
                  FilledButton.icon(
                    onPressed: _cart.isEmpty ? null : _save,
                    icon: const Icon(Icons.check),
                    label: Text(state.t('save')),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _cart.isEmpty
              ? Center(child: Text(state.t('billing'), style: Theme.of(context).textTheme.bodyLarge))
              : ListView(
                  children: _cart.map((item) => Card(
                        child: ListTile(
                          title: Text(item.name),
                          subtitle: Text('₹${item.price} × ${item.qty} = ₹${item.lineTotal.toStringAsFixed(2)}'),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              IconButton(icon: const Icon(Icons.remove_circle_outline), onPressed: () {
                                setState(() {
                                  item.qty -= 1;
                                  if (item.qty <= 0) _cart.remove(item);
                                });
                              }),
                              IconButton(icon: const Icon(Icons.add_circle_outline), onPressed: () => setState(() => item.qty += 1)),
                            ],
                          ),
                        ),
                      )).toList(),
                ),
    );
  }
}
