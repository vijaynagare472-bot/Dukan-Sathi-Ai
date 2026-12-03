import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_state.dart';
import 'dashboard_screen.dart';
import 'billing/new_bill_screen.dart';
import 'ai_chat_screen.dart';
import 'products_screen.dart';
import 'more_screen.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    final screens = [
      const DashboardScreen(),
      const NewBillScreen(),
      const ProductsScreen(),
      const AiChatScreen(),
      const MoreScreen(),
    ];
    return Scaffold(
      body: screens[_index],
      floatingActionButton: _index == 4
          ? null
          : FloatingActionButton.extended(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const AiChatScreen()),
              ),
              icon: const Icon(Icons.auto_awesome),
              label: Text(state.t('ai')),
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.dashboard_outlined), selectedIcon: const Icon(Icons.dashboard), label: state.t('dashboard')),
          NavigationDestination(icon: const Icon(Icons.receipt_long_outlined), selectedIcon: const Icon(Icons.receipt_long), label: state.t('billing')),
          NavigationDestination(icon: const Icon(Icons.inventory_2_outlined), selectedIcon: const Icon(Icons.inventory_2), label: state.t('products')),
          NavigationDestination(icon: const Icon(Icons.smart_toy_outlined), selectedIcon: const Icon(Icons.smart_toy), label: 'AI'),
          NavigationDestination(icon: const Icon(Icons.menu), label: state.t('settings')),
        ],
      ),
    );
  }
}
