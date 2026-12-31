'use client';

import { useState } from 'react';

export default function SplitBillMiniApp() {
  const [total, setTotal] = useState('1200');
  const [people, setPeople] = useState('4');
  const [tipPct, setTipPct] = useState('10');

  const base = Math.max(0, Number(total) || 0);
  const count = Math.max(1, Math.floor(Number(people) || 1));
  const tip = (base * Math.max(0, Number(tipPct) || 0)) / 100;
  const perPerson = (base + tip) / count;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 bg-neutral-950 p-5 text-neutral-100">
      <div>
        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          Sandboxed Mini App
        </span>
        <h1 className="mt-2 text-xl font-semibold">Bill Split</h1>
        <p className="text-xs text-neutral-400">
          Runs isolated with zero access to allgood? cookies, messages, or tokens.
        </p>
      </div>
      <div className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900 p-4 text-sm">
        <label className="block space-y-1">
          <span className="text-xs text-neutral-400">Total amount (₹)</span>
          <input
            type="number"
            min="0"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            className="h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs text-neutral-400">People</span>
            <input
              type="number"
              min="1"
              value={people}
              onChange={(e) => setPeople(e.target.value)}
              className="h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-neutral-400">Tip (%)</span>
            <input
              type="number"
              min="0"
              value={tipPct}
              onChange={(e) => setTipPct(e.target.value)}
              className="h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3"
            />
          </label>
        </div>
        <div className="rounded-lg bg-emerald-500/15 p-3 text-center">
          <p className="text-xs text-emerald-300">Each person pays</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums">₹{perPerson.toFixed(2)}</p>
        </div>
      </div>
    </main>
  );
}
