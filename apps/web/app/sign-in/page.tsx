import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safePath } from "../../src/auth/config.ts";
import { Welcome } from "../../src/components/welcome.tsx";
import { findUserId } from "../../src/user.ts";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; problem?: string }>;
}) {
  const { next, problem } = await searchParams;
  const after = safePath(typeof next === "string" ? next : undefined);
  if (await findUserId()) redirect(after);
  return <Welcome next={after} {...(problem && { problem })} />;
}
