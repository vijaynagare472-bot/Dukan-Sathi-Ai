import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_state.dart';

class ProductsScreen extends StatefulWidget {
  const ProductsScreen({super.key});

  @override
  State<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends State<ProductsScreen> {
  List<dynamic> _products = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await context.read<AppState>().api.get('/products', {'take': '200'});
    setState(() {
      _products = res as List;
      _loading = false;
    });
  }

  Future<void> _addProduct() async {
    final state = context.read<AppState>();
    final name = TextEditingController();
    final price = TextEditingController();
    final cost = TextEditingController();
    final stock = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(state.t('addItem')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: name, decoration: InputDecoration(labelText: state.t('name'))),
            TextField(controller: cost, decoration: InputDecoration(labelText: 'Purchase ${state.t('price')}'), keyboardType: TextInputType.number),
            TextField(controller: price, decoration: InputDecoration(labelText: 'Selling ${state.t('price')}'), keyboardType: TextInputType.number),
            TextField(controller: stock, decoration: InputDecoration(labelText: 'Stock ${state.t('qty')}'), keyboardType: TextInputType.number),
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
      await context.read<AppState>().api.post('/products', {
        'name': name.text.trim(),
        'purchasePrice': double.tryParse(cost.text) ?? 0,
        'sellingPrice': double.tryParse(price.text) ?? 0,
        'openingStock': double.tryParse(stock.text) ?? 0,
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
      appBar: AppBar(title: Text(state.t('products'))),
      floatingActionButton: FloatingActionButton(
        onPressed: _addProduct,
        child: const Icon(Icons.add),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.builder(
                itemCount: _products.length,
                itemBuilder: (_, i) {
                  final p = _products[i];
                  final qty = (p['stockQty'] as num?) ?? 0;
                  final minQty = (p['minStockLevel'] as num?) ?? 0;
                  final low = qty <= 0 || (minQty > 0 && qty <= minQty);
                  return Card(
                    child: ListTile(
                      title: Text(p['name'] ?? ''),
                      subtitle: Text('₹${p['sellingPrice']} • ${state.t('qty')}: $qty'),
                      trailing: low
                          ? Chip(label: Text(state.t('lowStock'), style: const TextStyle(fontSize: 11)), backgroundColor: Colors.orange.shade100, visualDensity: VisualDensity.compact)
                          : null,
                    ),
                  );
                },
              ),
            ),
    );
  }
}
