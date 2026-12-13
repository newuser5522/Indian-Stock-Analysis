const PUBLIC_ACCOUNT_API_ROUTES = new Set([
  "/api/account/signup",
  "/api/account/forgot-password",
  "/api/account/reset-password",
]);

const PUBLIC_PAGE_ROUTES = new Set([
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
]);

export function isPublicAccountApiRoute(pathname: string): boolean {
  return pathname.startsWith("/api/auth/") || PUBLIC_ACCOUNT_API_ROUTES.has(pathname);
}

export function isSupportedPublicApiMutationContentType(pathname: string, contentType: string): boolean {
  const mediaType = contentType.split(";", 1)[0]?.trim().toLowerCase();
  return mediaType === "application/json" || (
    pathname.startsWith("/api/auth/") &&
    mediaType === "application/x-www-form-urlencoded"
  );
}

export function isPublicPageRoute(pathname: string): boolean {
  return PUBLIC_PAGE_ROUTES.has(pathname);
}

export function requiresSessionRevocationCheck(pathname: string): boolean {
  return pathname.startsWith("/api/")
    ? !isPublicAccountApiRoute(pathname)
    : !isPublicPageRoute(pathname);
}
