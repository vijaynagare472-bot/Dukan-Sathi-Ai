'use client';

import { useState } from 'react';

interface Overview {
  totalBusinesses: number;
  activeBusinesses: number;
  inactiveBusinesses: number;
  totalUsers: number;
  activeSubscriptions: number;
  subscriptionsByPlan: Record<string, number>;
  revenueCollected: number;
  aiMessagesToday: number;
}

export default function AdminHome() {
  const [token, setToken] = useState('');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    const res = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setError(res.status === 403 ? 'Super admin access required' : `Error ${res.status}`);
      setData(null);
      return;
    }
    setData(await res.json());
  }

  return (
    <main className="container">
      <h1>Dukan Sathi AI - Super Admin</h1>
      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        <input
          type="password"
          placeholder="Admin JWT token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          style={{ flex: 1 }}
        />
        <button onClick={load}>Load</button>
      </div>

      {error && <p style={{ color: '#f87171' }}>{error}</p>}

      {data && (
        <>
          <div className="grid">
            <div className="card">
              <div className="stat-label">Registered Businesses</div>
              <div className="stat-value">{data.totalBusinesses}</div>
            </div>
            <div className="card">
              <div className="stat-label">Active Businesses</div>
              <div className="stat-value">{data.activeBusinesses}</div>
            </div>
            <div className="card">
              <div className="stat-label">Inactive Businesses</div>
              <div className="stat-value">{data.inactiveBusinesses}</div>
            </div>
            <div className="card">
              <div className="stat-label">Total Users</div>
              <div className="stat-value">{data.totalUsers}</div>
            </div>
            <div className="card">
              <div className="stat-label">Active Subscriptions</div>
              <div className="stat-value">{data.activeSubscriptions}</div>
            </div>
            <div className="card">
              <div className="stat-label">Revenue Collected</div>
              <div className="stat-value">₹{data.revenueCollected}</div>
            </div>
            <div className="card">
              <div className="stat-label">AI Messages Today</div>
              <div className="stat-value">{data.aiMessagesToday}</div>
            </div>
          </div>
          <h2>Subscriptions by plan</h2>
          <table>
            <thead>
              <tr><th>Plan</th><th>Active</th></tr>
            </thead>
            <tbody>
              {Object.entries(data.subscriptionsByPlan).map(([plan, count]) => (
                <tr key={plan}><td>{plan}</td><td>{count}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
