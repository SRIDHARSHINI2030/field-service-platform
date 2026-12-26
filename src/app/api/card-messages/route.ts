import { NextResponse, type NextRequest } from "next/server";
import { readText } from "@/server/body";
import { readMessage, takeMessage } from "@/server/cards";

const LONGEST = 500_000;

/**
 * Messages from the card company. They come without a sign-in, so the signature is all that counts. If
 * something goes wrong here, the answer 500 makes the card company send the message again later.
 */
export const POST = async (request: NextRequest) => {
  // Anyone can send something here, so it is cut off before it is looked at.
  const text = await readText(request, LONGEST);
  if (text === null) return NextResponse.json({ message: "This is too long." }, { status: 413 });
  const message = readMessage(text, request.headers.get("stripe-signature"));
  if (!message) return NextResponse.json({ message: "The signature is not right." }, { status: 400 });
  try {
    return NextResponse.json({ result: await takeMessage(message) });
  } catch (error) {
    console.error("Message from the card company", message.id, error);
    return NextResponse.json({ message: "Not taken in. Please send it again." }, { status: 500 });
  }
};
