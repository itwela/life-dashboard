/** Where he goes once he is signed in: the dashboard, or back to the AI he was letting in. Never to another site. */
export function afterSignIn(wanted: unknown): string {
  if (typeof wanted !== "string") return "/dashboard";
  try {
    const { pathname, search } = new URL(wanted, "https://here.invalid");
    return pathname === "/connect" ? `/connect${search}` : "/dashboard";
  } catch {
    return "/dashboard";
  }
}
