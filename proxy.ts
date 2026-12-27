import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { OWNER_CLERK_USER_ID } from "./convex/lib/ownerId";

// Everything except these needs the owner's account, not just any signed-in one.
// This gates the pages and the file route. The data is gated again, separately, by
// Convex (convex/lib/owner.ts): that is the check that matters, since Convex can be
// reached without going through this site.
const isPublicRoute = createRouteMatcher(["/sign-in(.*)", "/not-you"]);

export default clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) return;
  const { userId } = await auth.protect();
  if (userId !== OWNER_CLERK_USER_ID) return NextResponse.redirect(new URL("/not-you", req.url));
});

export const config = {
  matcher: [
    // Run on everything except Next internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpg|jpeg|gif|png|svg|ico|webp|avif|woff2?|ttf|eot|glb)).*)",
    "/(api|trpc)(.*)",
  ],
};
