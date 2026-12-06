"use client";

import { SignInButton, SignedIn, SignedOut, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { ArrowRight, ShieldCheck, Wrench } from "lucide-react";
import Link from "next/link";
import { isAuthAndBackendConfigured } from "@/components/Providers";
import { convexApi, type PublicTool } from "@/lib/convexApi";

function ConnectedPublicTools() {
  const tools = useQuery(convexApi.tools.listPublicAvailable, {});

  if (tools === undefined) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((n) => (
          <div
            key={n}
            className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4"
          />
        ))}
      </div>
    );
  }

  return <PublicToolGrid tools={tools} />;
}

function PublicToolGrid({ tools }: { tools: PublicTool[] }) {
  if (tools.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <p className="text-sm font-medium text-slate-700">
          No tools are currently available on the public board.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Sign in to list the first tool in your neighborhood.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <article
          key={tool.id}
          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-teal-200"
        >
          <div>
            <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800">
              {tool.category}
            </span>
            <h3 className="mt-2.5 text-base font-semibold text-slate-900">
              {tool.name}
            </h3>
          </div>
          <p className="mt-3 text-xs text-slate-500">Available to borrow</p>
        </article>
      ))}
    </div>
  );
}

export function PublicBoard() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Wrench className="h-4 w-4" />
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900">
              LendLoop
            </span>
          </Link>

          <div className="flex items-center gap-3">
            {isAuthAndBackendConfigured ? (
              <>
                <SignedOut>
                  <SignInButton mode="redirect" forceRedirectUrl="/dashboard">
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800"
                    >
                      Sign in to lend or borrow
                    </button>
                  </SignInButton>
                </SignedOut>
                <SignedIn>
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800"
                  >
                    Open Dashboard
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <UserButton />
                </SignedIn>
              </>
            ) : (
              <Link
                href="/sign-in"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800"
              >
                Sign in to lend or borrow
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12">
        <section className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Neighborhood Tool-Lending Board
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Browse tools currently available around the neighborhood. Sign in to view
            conditions, request a borrow window, or share your own tools with neighbors.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {isAuthAndBackendConfigured ? (
              <>
                <SignedOut>
                  <SignInButton mode="redirect" forceRedirectUrl="/dashboard">
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800"
                    >
                      Sign in to lend or borrow
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </SignInButton>
                </SignedOut>
                <SignedIn>
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800"
                  >
                    Go to Lending Dashboard
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </SignedIn>
              </>
            ) : (
              <Link
                href="/sign-in"
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800"
              >
                Sign in to lend or borrow
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        </section>

        <section className="mt-12">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-900">
              Available Tools
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              Public view shows name &amp; category only (zero owner details exposed)
            </span>
          </div>

          {isAuthAndBackendConfigured ? (
            <ConnectedPublicTools />
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              <p className="font-semibold">Backend environment not configured yet</p>
              <p className="mt-1 text-xs leading-relaxed">
                Copy <code>.env.example</code> to <code>.env.local</code>, add your Clerk
                keys and run <code>npx convex dev</code> to connect the live public tool
                feed from Convex.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
