"use client";
import { useEffect, useState } from "react";
import { payKeysFromCode, type PayKeys } from "@jaunt/sdk";

const storeKey = (chainId: number, id: string) => `jaunt:pay:${chainId}:${id}`;

/** The payer's keys for one invoice: from this browser if kept, otherwise typed in. */
export function usePayCode(chainId: number, invoiceId: string) {
  const [keys, setKeys] = useState<PayKeys>();
  const [error, setError] = useState("");
  useEffect(() => {
    try {
      const kept = localStorage.getItem(storeKey(chainId, invoiceId)) ?? sessionStorage.getItem(storeKey(chainId, invoiceId));
      if (kept) setKeys(payKeysFromCode(kept));
    } catch {
      /* storage blocked */
    }
  }, [chainId, invoiceId]);
  function enterCode(code: string) {
    try {
      setKeys(payKeysFromCode(code));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function forget() {
    try {
      localStorage.removeItem(storeKey(chainId, invoiceId));
      sessionStorage.removeItem(storeKey(chainId, invoiceId));
    } catch {
      /* ignore */
    }
    setKeys(undefined);
  }
  return { keys, error, enterCode, forget };
}
