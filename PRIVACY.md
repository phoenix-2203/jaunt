# Privacy

What each party can see when someone pays a Jaunt invoice from shielded ZEC. Checked against the code and live services on Dec 19, 2026.

## On public chains

| Who looks | What they see | What they don't |
|---|---|---|
| Anyone on BNB Chain | The invoice (amount, merchant address, due date, a hash of the note) and that it was paid. A one-time Jaunt address funded by NEAR Intents, then paying the invoice. A receipt commitment `keccak256(id, receiptKey)`. | The payer's wallet, or any link between this payment and the payer's other payments. Every payment uses a fresh Jaunt address and fresh keys. |
| Anyone on Zcash | A transaction from the shielded pool to NEAR Intents' deposit address, which is transparent (`t1…`), with the ZEC amount and time. | Which shielded wallet sent it, its balance or history. |
| Anyone with the deposit address | 1Click's public status endpoint returns the swap, including which Jaunt address it paid. So a Zcash deposit can be tied to the invoice it settled. | Still not the sender: the link is to a transaction out of the shielded pool, not to a wallet. |

Timing and amount can also be matched by eye: a ZEC deposit worth about 25 USDT, then 25.02 USDT arriving at a Jaunt address minutes later. Jaunt doesn't hide this.

## Services

| Service | Sees | Doesn't see |
|---|---|---|
| NEAR Intents (1Click) | The swap, the deposit, the Jaunt address, and the payer's refund address (with Noir, the payer's own shielded unified address). | The payer's balance or history. |
| Jaunt's app server | Page loads, the quote request (invoice id and the two public key addresses), like any website's logs. Not the invoice note: it travels after `#` in the link, which browsers never send. | The pay code. It is made and kept in the browser. |
| Jaunt's executor | The committed action and the public reclaim-key address. Requests reach it through the app, so it doesn't see the payer's IP. | The pay code or anything about the payer. |
| The merchant | That their invoice was paid, and a valid proof if the payer chooses to give one. | Who paid, unless the payer tells them. |

## Keys

The pay code is 32 random bytes from the browser's secure random source. Two keys are derived from it: the reclaim key (signs a redirect of an unexecuted payment) and the receipt key (signs proofs of payment). Only their addresses ever leave the browser. Keeping the code in the browser's storage is optional; anyone with access to that device could use a stored code.

## Refunds

- If the swap fails, NEAR Intents refunds the ZEC to the refund address. Which receiver of a unified address it uses hasn't been confirmed yet; it is on the list for the first mainnet run.
- If the USDT lands but can't pay the invoice, the pay code sends it to a BNB Chain address the payer chooses. That address becomes linked to this payment, so use a fresh one.
