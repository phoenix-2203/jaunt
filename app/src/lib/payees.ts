/** The addresses this browser has paid through Jaunt, so the pay page can say "Paid before". Never sent anywhere. */
const key = (chainId: number) => `jaunt:paid:${chainId}`;

function read(chainId: number): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(chainId)) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export const paidBefore = (chainId: number, payee: string) => read(chainId).includes(payee.toLowerCase());

export function rememberPayee(chainId: number, payee: string): void {
  const list = read(chainId);
  if (list.includes(payee.toLowerCase())) return;
  try {
    localStorage.setItem(key(chainId), JSON.stringify([payee.toLowerCase(), ...list].slice(0, 500)));
  } catch {
    /* storage blocked: the tick just won't show */
  }
}
