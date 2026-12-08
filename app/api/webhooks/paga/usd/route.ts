import { NextResponse } from "next/server";

// Acknowledge callbacks for historical requests. Paga's authenticated status API does not
// establish the settled NGN amount, so this endpoint cannot authorise a wallet credit.
export async function POST() {
  return NextResponse.json({ status: "SUCCESS" });
}
