import { NextResponse } from "next/server";
import { isOwner } from "@/lib/auth";

export async function GET(req: Request) {
  return NextResponse.json({ owner: await isOwner(req) });
}
