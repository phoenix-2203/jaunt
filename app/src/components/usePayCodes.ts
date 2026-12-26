"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { payKeysFromCode } from "@jaunt/sdk";
import { browserStores, dropCode, keptCodes, tabCode, setTabCode, type KeptCode } from "@/lib/codestore";

/**
 * Every pay code this browser keeps for one invoice, plus one typed in by hand. `current` is the one the
 * payer picked; until they do, each page decides which fits: the code that paid, or the one holding money.
 */
export function usePayCodes(chainId: number, invoiceId: string) {
  const [kept, setKept] = useState<KeptCode[]>([]);
  const [typed, setTyped] = useState<KeptCode>();
  const [picked, setPicked] = useState<string>();
  const [tab, setTab] = useState<string>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = () => setKept(keptCodes(chainId, invoiceId, browserStores()));
    load();
    setTab(tabCode(chainId, invoiceId, browserStores()));
    setReady(true);
    // Another window may save a code while this one is open.
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, [chainId, invoiceId]);

  const codes = useMemo(() => (typed && !kept.some((k) => k.id === typed.id) ? [typed, ...kept] : kept), [typed, kept]);

  const enterCode = useCallback((code: string) => {
    try {
      const keys = payKeysFromCode(code);
      const id = keys.reclaimKey.toLowerCase();
      setTyped({ code: keys.code, savedAt: 0, id, keys });
      setPicked(id);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const pick = useCallback(
    (id: string) => {
      setTabCode(chainId, invoiceId, browserStores(), id);
      setPicked(id);
    },
    [chainId, invoiceId],
  );

  const forget = useCallback(
    (id: string) => {
      dropCode(chainId, invoiceId, browserStores(), id);
      setKept((k) => k.filter((c) => c.id !== id));
      setTyped((t) => (t?.id === id ? undefined : t));
      setPicked(undefined);
    },
    [chainId, invoiceId],
  );

  return { codes, tab, ready, current: codes.find((c) => c.id === picked), enterCode, pick, forget, error };
}
