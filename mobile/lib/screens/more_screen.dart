import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/app_state.dart';
import 'expenses_screen.dart';
import 'customers_screen.dart';
import 'restaurant/tables_screen.dart';

class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(state.t('settings'), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
        const SizedBox(height: 16),
        SwitchListTile(
          secondary: const Icon(Icons.dark_mode),
          title: Text(state.t('darkMode')),
          value: state.darkMode,
          onChanged: (v) => state.setDarkMode(v),
        ),
        Card(
          child: ListTile(
            leading: const Icon(Icons.language),
            title: Text(state.t('language')),
            trailing: SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'hi', label: Text('हिं')),
                ButtonSegment(value: 'en', label: Text('EN')),
              ],
              selected: {state.lang},
              onSelectionChanged: (s) => state.setLang(s.first),
            ),
          ),
        ),
        const Divider(height: 32),
        Card(
          child: ListTile(
            leading: const Icon(Icons.money_off),
            title: Text(state.t('expenses')),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ExpensesScreen())),
          ),
        ),
        Card(
          child: ListTile(
            leading: const Icon(Icons.people),
            title: Text(state.t('customers')),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomersScreen())),
          ),
        ),
        Card(
          child: ListTile(
            leading: const Icon(Icons.restaurant),
            title: Text(state.t('restaurant')),
            subtitle: Text('Tables • KOT • Daily Closing'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const TablesScreen())),
          ),
        ),
        const Divider(height: 32),
        Card(
          child: ListTile(
            leading: Icon(Icons.logout, color: Theme.of(context).colorScheme.error),
            title: Text(state.t('logout')),
            onTap: () => state.logout(),
          ),
        ),
      ],
    );
  }
}
