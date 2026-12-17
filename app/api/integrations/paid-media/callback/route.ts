import { NextRequest } from "next/server";
import { handlePaidCallback } from "@/lib/paid-media/oauth";

export function GET(req: NextRequest) {
  return handlePaidCallback(req, "tiktok");
}
