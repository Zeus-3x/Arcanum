"use server";

import { deleteUser, endAllSessions, endSession } from "@arcanum/db";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isSingleUser, PROVIDER_IDS, safePath } from "./auth/config.ts";
import { clearSessionToken, saveFlow, sessionToken } from "./auth/cookies.ts";
import { startSignIn } from "./auth/providers.ts";
import { getDb } from "./db.ts";
import { currentUserId } from "./user.ts";

// Next.js refuses these requests when they come from another website. That matters most for connecting an account:
// otherwise a page could connect its owner's account to a visitor's decks.

const providerIn = (form: FormData) =>
  z.enum(PROVIDER_IDS).parse(form.get("provider"));

async function begin(form: FormData, next: string, connectTo?: string) {
  const provider = providerIn(form);
  let address: string;
  try {
    const { url, checks } = await startSignIn(provider);
    await saveFlow({
      provider,
      ...checks,
      next,
      ...(connectTo && { connectTo }),
    });
    address = url.href;
  } catch (error) {
    console.error("Sign-in could not start", error);
    address = `${connectTo ? "/account" : "/sign-in"}?problem=unavailable`;
  }
  redirect(address);
}

export async function signIn(form: FormData): Promise<void> {
  await begin(form, safePath(String(form.get("next") ?? "")));
}

/** Adds another way to sign in to the account that is signed in now. */
export async function connect(form: FormData): Promise<void> {
  await begin(form, "/account", await currentUserId("/account"));
}

export async function signOut(): Promise<void> {
  const token = await sessionToken();
  if (token) await endSession(getDb(), token);
  await clearSessionToken();
  redirect("/sign-in");
}

export async function signOutEverywhere(): Promise<void> {
  await endAllSessions(getDb(), await currentUserId("/account"));
  await clearSessionToken();
  redirect("/sign-in");
}

/** Deletes the account and everything in it. The page asks twice before this. */
export async function deleteAccount(): Promise<void> {
  if (isSingleUser()) throw new Error("There are no accounts to delete");
  await deleteUser(getDb(), await currentUserId("/account"));
  await clearSessionToken();
  redirect("/sign-in?problem=deleted");
}
