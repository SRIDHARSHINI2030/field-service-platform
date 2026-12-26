"use client";

import { useEffect } from "react";
import { leaveTo } from "./leave";

const CHANNEL = "session";

/** Tells the other open windows of this browser that the person has signed out. */
export function tellOthers() {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage("over");
  channel.close();
}

/**
 * Takes the page off the screen when the session is over: after its time, when the person signs out in
 * another window, and when a browser brings the page back from its memory.
 */
export function SessionWatch({ left }: { left: number }) {
  useEffect(() => {
    const end = Date.now() + left * 1000;
    const leave = () => leaveTo("/sign-in");
    const look = () => Date.now() >= end && leave();
    const comeBack = (event: PageTransitionEvent) => event.persisted && window.location.reload();
    const timer = setTimeout(leave, left * 1000);
    const channel = new BroadcastChannel(CHANNEL);
    channel.addEventListener("message", leave);
    // A sleeping computer stops the timer, so the time is looked at again when it wakes up.
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pageshow", comeBack);
    return () => {
      clearTimeout(timer);
      channel.close();
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", comeBack);
    };
  }, [left]);
  return null;
}
