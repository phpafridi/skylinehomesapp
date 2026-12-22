'use client';
import { createContext, useContext } from 'react';

/** Set when a document is opened by a customer through a WhatsApp link (no sign-in, no app menus). */
export type SharedDoc = { project: string; title: string; filename: string; expires: string };
const Ctx = createContext<SharedDoc | null>(null);

export function SharedDocProvider({ value, children }: { value: SharedDoc; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useSharedDoc = () => useContext(Ctx);
