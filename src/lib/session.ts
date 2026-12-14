import { useEffect, useState } from 'react';
import { userRepo } from '../repository';
import type { AppUser } from '../types';
import { can, type Permission } from './permissions';

/**
 * Pilotné prihlásenie: používateľ si na zariadení vyberie svoje meno zo zoznamu
 * spravovaného administrátorom. Oprávnenia sa kontrolujú v aplikácii. V produkcii
 * (firemný server) nahradí tento modul firemné prihlásenie a kontrolu urobí server.
 */
const CACHE_KEY = 'evy_user_cache';
let current: AppUser | null | undefined;
const listeners = new Set<(u: AppUser | null | undefined) => void>();

function publish(u: AppUser | null) {
  current = u;
  listeners.forEach((l) => l(u));
}

function readCache(): AppUser | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as AppUser) : null;
  } catch {
    return null;
  }
}

function writeCache(u: AppUser | null) {
  try {
    if (u) localStorage.setItem(CACHE_KEY, JSON.stringify(u));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    /* bez úložiska platí prihlásenie do obnovenia stránky */
  }
}

/** Obnoví prihlásenie pri štarte. Offline použije uloženú kópiu používateľa. */
export async function restoreSession() {
  const cached = readCache();
  publish(cached);
  if (!cached) return;
  try {
    const fresh = await userRepo.get(cached.id);
    if (!fresh || !fresh.active) {
      writeCache(null);
      publish(null);
    } else {
      writeCache(fresh);
      publish(fresh);
    }
  } catch {
    /* offline – zostáva uložená kópia */
  }
}

export function signIn(user: AppUser) {
  writeCache(user);
  publish(user);
}

export function signOut() {
  writeCache(null);
  publish(null);
  // Ďalší prihlásený začína vždy na úvodnej stránke (Súpravy), nie tam, kde skončil predchodca.
  if (typeof window !== 'undefined') window.location.hash = '#/';
}

export function currentUser(): AppUser | null {
  return current ?? null;
}

export function requireUser(): AppUser {
  if (!current) throw new Error('Nie ste prihlásený. Obnovte stránku a prihláste sa.');
  return current;
}

/** Vyhodí chybu, ak prihlásený používateľ nemá oprávnenie. */
export function requirePermission(permission: Permission): AppUser {
  const user = requireUser();
  if (!can(user, permission)) throw new Error('Na túto akciu nemáte oprávnenie.');
  return user;
}

/** undefined = ešte sa načítava, null = nikto nie je prihlásený */
export function useSession(): AppUser | null | undefined {
  const [user, setUser] = useState<AppUser | null | undefined>(current);
  useEffect(() => {
    const listener = (u: AppUser | null | undefined) => setUser(u);
    listeners.add(listener);
    setUser(current);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return user;
}

export function useCan(): (permission: Permission) => boolean {
  const user = useSession();
  return (permission) => can(user, permission);
}

export async function hashPin(userId: string, pin: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`evy:${userId}:${pin.trim()}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
