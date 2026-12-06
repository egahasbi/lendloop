"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useMemo, type ReactNode } from "react";

const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";

export const isAuthAndBackendConfigured =
  Boolean(clerkKey && !clerkKey.includes("replace_me")) &&
  Boolean(convexUrl && !convexUrl.includes("your-deployment"));

function ConvexClerkBridge({ children }: { children: ReactNode }) {
  const client = useMemo(() => new ConvexReactClient(convexUrl), []);
  return (
    <ConvexProviderWithClerk client={client} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  if (!isAuthAndBackendConfigured) {
    return <>{children}</>;
  }

  return (
    <ClerkProvider publishableKey={clerkKey}>
      <ConvexClerkBridge>{children}</ConvexClerkBridge>
    </ClerkProvider>
  );
}
