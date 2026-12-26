import { NextResponse, type NextRequest } from "next/server";
import { readMessage, takeMessage } from "@/server/cards";

/**
 * Messages from the card company. They come without a sign-in, so the signature is all that counts. If
 * something goes wrong here, the answer 500 makes the card company send the message again later.
 */
export const POST = async (request: NextRequest) => {
  const message = readMessage(await request.text(), request.headers.get("stripe-signature"));
  if (!message) return NextResponse.json({ message: "The signature is not right." }, { status: 400 });
  try {
    return NextResponse.json({ result: await takeMessage(message) });
  } catch (error) {
    console.error("Message from the card company", message.id, error);
    return NextResponse.json({ message: "Not taken in. Please send it again." }, { status: 500 });
  }
};
