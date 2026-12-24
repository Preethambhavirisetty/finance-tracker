import React, { useState } from 'react';
import { merchantName } from './MerchantIcon';

const pieColors = ['#91e8bf', '#c3a3ff', '#ffbd83', '#79ceef', '#ff9bb3', '#f0de79', '#a5afc2'];

function ExpensePie({ ranking, spent, money, group }) {
  if (!spent) return <p className="finance-empty">No spending in this period.</p>;
  const remainder = ranking.length > pieColors.length ? ranking.slice(6) : [];
  const slices = remainder.length ? [...ranking.slice(0, 6), {
    name: group === 'Categories' ? 'Other categories' : 'Other merchants',
    amount: remainder.reduce((sum, item) => sum + item.amount, 0),
  }] : ranking;
  let end = 0;
  const stops = slices.map(({ amount }, index) => {
    const start = end;
    end += amount / spent * 100;
    return `${pieColors[index]} ${start}% ${end}%`;
  });
  return <figure className="expense-figure" aria-label={`Spending by ${group.toLowerCase()}`}>
    <div className="expense-pie" aria-hidden="true" style={{ background: `conic-gradient(${stops.join(',')})` }}/>
    <figcaption><ul>{slices.map(({ name, amount }, index) =>
      <li key={index}><i aria-hidden="true" style={{ background: pieColors[index] }}/><span>{name}</span>
        <strong>{money(amount / 100)}</strong><small>{(100 * amount / spent).toLocaleString(undefined, {maximumFractionDigits: 1})}%</small></li>)}</ul>
      {remainder.length > 0 && <details><summary>See all {remainder.length} names in “{slices[6].name}”</summary>
        {remainder.map(item => <p key={item.name}>{item.name} · {money(item.amount / 100)}</p>)}</details>}
    </figcaption>
  </figure>;
}

export default function FlowInsights({ rows, period, money }) {
  const [group, setGroup] = useState('Categories');
  const buckets = new Map();
  const expenses = new Map();
  let income = 0;
  let spent = 0;
  const monthly = period.mode === 'month' && period.value;
  if (monthly) {
    const [year, month] = period.value.split('-').map(Number);
    const days = new Date(year, month, 0).getDate();
    for (let day = 1; day <= days; day += 7) buckets.set(`${day}–${Math.min(day + 6, days)}`, 0);
  }
  for (const row of rows) {
    if (['Transfer In', 'Transfer Out'].includes(row.category)) continue;
    const amount = Math.round(Number(row.amount) * 100);
    if (row.type === 'income') {
      income += amount;
      let key = row.date.slice(0, period.mode === 'all' ? 7 : 10);
      if (monthly) key = [...buckets.keys()][Math.floor((Number(row.date.slice(8, 10)) - 1) / 7)];
      buckets.set(key, (buckets.get(key) || 0) + amount);
    } else if (row.type === 'expense') {
      spent += amount;
      const name = group === 'Categories' ? row.category || 'Uncategorized' : merchantName(row);
      const key = name.toLowerCase();
      const entry = expenses.get(key) || { name, amount: 0, row };
      entry.amount += amount;
      expenses.set(key, entry);
    }
  }
  const bars = [...buckets];
  if (!monthly) bars.sort(([a], [b]) => a.localeCompare(b));
  const peak = bars.reduce((max, [, value]) => Math.max(max, value), 1);
  const ranking = [...expenses.values()].sort((a,b) => b.amount - a.amount);
  return <>
    <section className="finance-pane"><div className="finance-section"><h2>Revenue flow</h2><span>Income received</span></div>
      <strong className="flow-total">{money(income / 100)}</strong>
      <div className="flow-bars" aria-label="Income by date">{bars.map(([day, amount]) =>
        <div key={day}><small>{money(amount / 100)}</small><i style={{height: 72 * amount / peak}}/><span>{day}</span></div>
      )}</div>
      {!income && <p className="finance-empty">No income in this period.</p>}
    </section>
    <section className="finance-pane"><div className="finance-section"><h2>Expense breakdown</h2><strong>{money(spent / 100)}</strong></div>
      <div className="flow-tabs">{['Categories','Merchants & apps'].map(label =>
        <button key={label} aria-pressed={group === label} onClick={() => setGroup(label)}>{label}</button>)}</div>
      <ExpensePie ranking={ranking} spent={spent} money={money} group={group}/>
    </section>
  </>;
}
