import { getBoard } from "@/lib/board";
import { json } from "@/lib/server";

export type { BoardRow } from "@/lib/board";

/** The departure board's data. Cached 30 s. */
export async function GET() {
  return json(await getBoard(), { maxAge: 30 });
}
