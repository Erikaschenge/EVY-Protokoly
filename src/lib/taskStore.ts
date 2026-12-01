import { useEffect, useState } from 'react';
import { findingRepo, trainsetRepo } from '../repository';
import type { Finding, Trainset } from '../types';
import { useSession } from './session';
import { tasksFor, type Task } from './tasks';

/** Krátkodobá vyrovnávacia pamäť údajov pre počítadlo úloh v hlavičke (nenačítava pri každom kliknutí). */
const TTL_MS = 60_000;
let cache: { at: number; sets: Trainset[]; findings: Finding[] } | undefined;
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();

async function load(force = false) {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return;
  if (!pending)
    pending = Promise.all([trainsetRepo.list(), findingRepo.list()])
      .then(([sets, findings]) => {
        cache = { at: Date.now(), sets, findings };
        listeners.forEach((l) => l());
      })
      .finally(() => {
        pending = undefined;
      });
  return pending;
}

/** Vynúti obnovenie úloh (po zmene stavu chyby alebo protokolu). */
export function refreshTasks() {
  void load(true).catch(() => undefined);
}

export function useTasks(): { tasks: Task[]; loading: boolean; error?: string; reload: () => void } {
  const user = useSession();
  const [, setTick] = useState(0);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const listener = () => setTick((x) => x + 1);
    listeners.add(listener);
    load().catch((e: Error) => setError(e.message));
    const onFocus = () => void load().catch(() => undefined);
    window.addEventListener('focus', onFocus);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  return {
    tasks: cache ? tasksFor(user, cache.sets, cache.findings) : [],
    loading: !cache,
    error,
    reload: refreshTasks,
  };
}
