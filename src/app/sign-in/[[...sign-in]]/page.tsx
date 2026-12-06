import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { isAuthAndBackendConfigured } from "@/components/Providers";

export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 py-12">
      <Link href="/" className="mb-6 text-xl font-bold tracking-tight text-teal-800">
        LendLoop
      </Link>
      {isAuthAndBackendConfigured ? (
        <SignIn forceRedirectUrl="/dashboard" />
      ) : (
        <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Configure <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and{" "}
          <code>NEXT_PUBLIC_CONVEX_URL</code> in <code>.env.local</code> to enable Clerk
          sign-in.
        </div>
      )}
    </main>
  );
}
