import React from 'react';

export const allDates = { mode: 'all', value: '', end: '' };

function calendarDate(date) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function currentMonth() {
  return { mode: 'month', value: calendarDate(new Date()).slice(0, 7), end: '' };
}

export function filterByPeriod(transactions, { mode, value, end }) {
  if (mode === 'all') return transactions;
  let first = value;
  let last = value;
  if (mode === 'week' && value) {
    const monday = new Date(value + 'T12:00:00');
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    first = calendarDate(monday);
    monday.setDate(monday.getDate() + 6);
    last = calendarDate(monday);
  }
  if (mode === 'range') last = end;
  return transactions.filter(transaction => {
    const day = transaction.date.slice(0, 10);
    if (mode === 'month') return day.startsWith(value);
    return (!first || day >= first) && (!last || day <= last);
  });
}

export default function PeriodFilter({ period, onChange }) {
  const style = 'block mt-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm';
  function changeMode(mode) {
    const today = calendarDate(new Date());
    let value = today;
    if (mode === 'month') value = today.slice(0, 7);
    if (mode === 'all' || mode === 'range') value = '';
    onChange({ mode, value, end: '' });
  }
  return (
    <div className="flex flex-wrap items-end gap-3 text-sm text-gray-700">
      <label>Period
        <select className={style} value={period.mode} onChange={e => changeMode(e.target.value)}>
          <option value="all">All time</option>
          <option value="month">Month</option>
          <option value="week">Week</option>
          <option value="date">Specific date</option>
          <option value="range">Custom range</option>
        </select>
      </label>
      {period.mode !== 'all' && <label>
        {{ week: 'Any day in the week (Mon–Sun)', month: 'Month', date: 'Date', range: 'Start date' }[period.mode]}
        <input className={style} type={period.mode === 'month' ? 'month' : 'date'} value={period.value}
          max={period.mode === 'range' && period.end ? period.end : undefined}
          onChange={e => onChange({ ...period, value: e.target.value })} />
      </label>}
      {period.mode === 'range' && <label>End date
        <input className={style} type="date" value={period.end} min={period.value || undefined}
          onChange={e => onChange({ ...period, end: e.target.value })} />
      </label>}
    </div>
  );
}
