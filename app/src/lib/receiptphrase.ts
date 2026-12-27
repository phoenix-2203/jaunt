import { invoiceName } from "./invoice";

/** What a downloaded receipt signs, so the page its code opens can tell it from a proof made for somebody's check phrase. */
export const receiptPhrase = (id: string) => `Receipt for ${invoiceName(id)}`;
