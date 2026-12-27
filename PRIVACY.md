# Privacy

What each party can see when someone pays a Jaunt invoice from shielded ZEC. Checked against the code and live services on Dec 27, 2026.

## On public chains

| Who looks | What they see | What they don't |
|---|---|---|
| Anyone on BNB Chain | For an invoice stored on chain, the invoice (amount, merchant address, due date, a hash of the note) and that it was paid. A one-time Jaunt address funded by NEAR Intents, then paying the invoice. A receipt commitment `keccak256(id, receiptKey)`. | The payer's wallet, or any link between this payment and the payer's other payments. Every payment uses a fresh Jaunt address and fresh keys. |
| Anyone on BNB Chain, for an invoice made with no transaction | Nothing until it's paid. Then the amount, merchant address, due date and a hash of the note, as above. The hash includes a secret from the link, so a short note can't be guessed from it. | That the invoice existed before it was paid. |
| Anyone on Zcash | A transaction from the shielded pool to NEAR Intents' deposit address, which is transparent (`t1…`), with the ZEC amount and time. | Which shielded wallet sent it, its balance or history. |
| Anyone with the deposit address, in normal mode | 1Click's public status endpoint returns the swap, including which Jaunt address it paid and the Zcash refund address (checked Dec 26, 2026: the quote request comes back whole, with `"confidentiality":"public"`). So a Zcash deposit can be tied to the invoice it settled. | The payer's wallet or their other payments. The refund address is a one-time shielded address made from the pay code. If the payer enters their own address instead, payments that share it can be linked. |

Timing and amount can also be matched by eye: a ZEC deposit worth about 25 USDT, then 25.02 USDT arriving at a Jaunt address minutes later. Jaunt doesn't hide this.

## Services

| Service | Sees | Doesn't see |
|---|---|---|
| NEAR Intents (1Click) | The swap, the deposit, the Jaunt address, and the one-time refund address. | The payer's own Zcash address, balance or history. |
| Jaunt's app server | Page loads, the quote request (invoice id and the two public key addresses), like any website's logs. For an invoice made with no transaction, the page address holds its amount, merchant address and due date. Not the invoice note: it travels after `#` in the link, which browsers never send. | The pay code. It is made and kept in the browser. |
| Jaunt's executor | The committed action and the public reclaim-key address. Requests reach it through the app, so it doesn't see the payer's IP. | The pay code or anything about the payer. |
| The executor's record of payments | Which transaction paid each invoice, and when, read from BNB Chain, where it's already public. A receipt opened later asks the app for it, by invoice. | Who asked: the request goes through the app. |
| This browser | The pay codes and quotes the payer keeps here, and the merchant addresses they have paid with a kept code, so the pay page can say "Paid before". For receipts, the transaction and time an invoice was paid. Receipts are made here and uploaded nowhere. None of it is sent anywhere. | |
| The merchant | That their invoice was paid, and a valid proof if the payer chooses to give one. | Who paid, unless the payer tells them. |

## Keys

The pay code is 32 random bytes from the browser's secure random source. Three things are derived from it: the reclaim key (signs a redirect of an unexecuted payment), the receipt key (signs proofs of payment) and the one-time Zcash wallet (collects refunds). Only their addresses ever leave the browser. Keeping the code in the browser's storage is optional, and each code is kept separately, so a second one never replaces the first; anyone with access to that device could use a stored code.

## Refunds

- If the swap fails, NEAR Intents refunds the ZEC to the refund address. For a unified address it pays the Orchard receiver, according to SwapKit's integration guide; Jaunt hasn't seen a refund land yet.
- The refund address is public in 1Click's status (see above), so Jaunt makes a new one for every payment. The pay code derives a 24-word phrase; the address is that wallet's first shielded address, with no transparent part. The payer restores the phrase in a Zcash wallet to collect a refund. When they then move the ZEC to their main wallet, that transfer is shielded.
- Payments use 1Click's confidential mode by default since Dec 27, 2026. NEAR Intents settles the swap out of public view, and its public status answers 404 for the deposit address (checked on two real payments). What it doesn't hide: the ZEC deposit on Zcash and the USDT payout on BNB Chain, usually about a minute apart and close in value, so someone can guess that they match. NEAR Intents itself sees the whole swap. That a swap is confidential is NEAR Intents' word: its signature on the quote doesn't cover that field.
- Confidential mode needs Jaunt's partner key. If NEAR Intents doesn't give a confidential quote, the page says so, nothing is sent, and the payer can choose normal mode. In normal mode, and when money is taken back as ZEC, the public status shows the swap as described above.
- If the USDT lands but can't pay the invoice, the pay code takes it back. As ZEC: it goes through NEAR Intents to a shielded address, by default the same one-time wallet, and 1Click's status shows that address. The returned amount is public on Zcash too; the receiver isn't shown there. As USDT: it goes to a BNB Chain address the payer chooses, which becomes linked to this payment, so use a fresh one.
- If the swap back to ZEC fails, the USDT returns to a hold address that only the pay code can move. That address has no deadline.
- The payer has until 90 days after the invoice's due date to take money back from the payment's address. After that, anyone can send it to the merchant. That transfer is public and shows the merchant and the amount, not the payer.
