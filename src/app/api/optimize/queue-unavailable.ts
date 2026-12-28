import { NextResponse } from "next/server";

export function queueUnavailable(operation: "submit" | "status" | "cancel") {
  console.warn("optimization_queue_unavailable", { operation });
  return NextResponse.json(
    { error: "The optimization queue is temporarily unavailable. Please try again later." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
